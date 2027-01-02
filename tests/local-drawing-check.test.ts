// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { CallTurn } from '../src/tasks/device/call-turn.ts'
import { localDrawingCheck } from '../src/tasks/device/local-drawing-check.ts'
import type { CompanionAsr, SpeechRequest, SpeechResult } from '#core/voice-contract.ts'

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

function fixture(mode: CompanionAsr = 'auto', ready: SpeechResult = { ok: true, asr: 'sensevoice' }) {
  const state = { mode, live: true }
  const lifetime = new AbortController()
  const requests: SpeechRequest[] = []
  const signals: AbortSignal[] = []
  const captions: string[] = [],
    heard: string[] = []
  const decode = Promise.withResolvers<SpeechResult>()
  const local = localDrawingCheck(
    {
      readSettings: () => ({ localAsr: state.mode }),
      speech: async (request, signal) => {
        requests.push(request)
        if (request.op === 'companion-info') return ready
        signals.push(signal!)
        return decode.promise
      },
    },
    lifetime.signal,
    () => state.live,
  )
  const turn = new CallTurn({
    live: () => state.live && !lifetime.signal.aborted,
    waitForDecision: true,
    caption(text) {
      captions.push(text)
    },
    async heard(text) {
      heard.push(text)
      return undefined
    },
    report: () => 'blocked',
    async reply() {},
    interrupted() {},
    ...local,
  })
  const clip = Int16Array.of(7, 1, 3)
  const resolve = (text = '画一只小熊') => decode.resolve({ ok: true, asr: 'sensevoice', text })
  return { turn, local, requests, signals, captions, heard, resolve, decode, state, clip, lifetime }
}

test('本机复核与 135 毫秒字幕等待重叠，准备完成不会抢发，稳定后只提交一次', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const mode of ['auto', 'sensevoice'] as const) {
    const { turn, local, requests, clip, resolve, heard, captions } = fixture(mode)
    await flush()
    assert.equal(local.localReady(), true)
    if (mode === 'auto') turn.caption('小熊')
    turn.evidence(clip)
    turn.finish()
    turn.caption('小熊')
    turn.caption('小熊。')
    assert.deepEqual(requests, [
      { op: 'companion-info', asr: 'sensevoice' },
      { op: 'transcribe', asr: 'sensevoice', data: 'BwABAAMA' },
    ])
    t.mock.timers.tick(100)
    resolve()
    await flush()
    assert.deepEqual(Array.from(clip), [0, 0, 0])
    t.mock.timers.tick(34)
    await flush()
    assert.deepEqual(captions, ['小熊'])
    assert.deepEqual(heard, [])
    t.mock.timers.tick(1)
    await flush()
    assert.deepEqual(heard, ['画一只小熊'])
    await turn.drain()
    assert.equal(requests.length, 2)
    assert.equal(heard.length, 1)
    turn.close()
  }
})

test('未选择、本机未就绪或返回其他引擎时不提前识别', async () => {
  for (const f of [
    fixture('windows'),
    fixture('auto', { ok: false }),
    fixture('sensevoice', { ok: true, asr: 'windows' }),
  ]) {
    await flush()
    assert.equal(f.local.localReady(), false)
    f.turn.evidence(f.clip)
    f.turn.caption('小熊')
    f.turn.finish()
    f.resolve()
    await f.turn.drain()
    assert.deepEqual(
      f.requests.map((r) => r.op),
      f.state.mode === 'windows' ? [] : ['companion-info'],
    )
    assert.deepEqual(f.heard, ['小熊'])
    f.turn.close()
    assert.deepEqual(Array.from(f.clip), [0, 0, 0])
  }
})

test('本机结果在字幕稳定后才返回，复用同一个候选，不重复解码', async () => {
  const { turn, signals, resolve, clip, heard } = fixture()
  await flush()
  turn.evidence(clip)
  turn.caption('小熊')
  turn.finish()
  assert.equal(signals.length, 1)
  const done = turn.drain()
  await flush()
  assert.deepEqual(heard, [])
  resolve()
  await done
  assert.deepEqual(heard, ['画一只小熊'])
  assert.equal(signals.length, 1)
  turn.close()
})

test('没有官方字幕、只有 MCP 或完整电脑操作和绘画命令时不重复识别', async () => {
  for (const raw of ['', '打开小红书搜索小熊', '画一只小熊', '获取 DSH 任务状态', '把当前任务关掉']) {
    const { turn, requests, clip, heard } = fixture()
    await flush()
    turn.evidence(clip)
    turn.tool(1, { name: 'dsh_chat', value: '画一只小猫' })
    if (raw) turn.caption(raw)
    turn.finish()
    await turn.drain()
    assert.deepEqual(requests, [{ op: 'companion-info', asr: 'sensevoice' }])
    assert.deepEqual(heard, raw ? [raw] : [])
    turn.close()
    assert.deepEqual(Array.from(clip), [0, 0, 0])
  }
})

test('官方补全、改口、撤回、疑问优先，过时的本机候选不能覆盖新字幕', async () => {
  for (const raw of ['帮我画一只小熊', '小猫', '算了', '小熊？', '？']) {
    const { turn, signals, clip, resolve, heard, captions } = fixture()
    await flush()
    turn.evidence(clip)
    turn.caption('小熊')
    turn.finish()
    turn.caption(raw)
    assert.ok(signals[0].aborted, raw)
    assert.deepEqual(Array.from(clip), [0, 0, 0])
    resolve()
    await turn.drain()
    assert.deepEqual(heard, raw === '帮我画一只小熊' ? [raw] : [], raw)
    assert.equal(signals.length, 1)
    assert.ok(!captions.includes('画一只小熊'))
    turn.close()
  }
})

test('识别失败或主体冲突时保留官方字幕，不重试也不使用本机猜测', async () => {
  for (const raw of ['画一只小猫', '小熊', '取消任务', '打开百度', '']) {
    const { turn, signals, clip, resolve, heard, decode } = fixture()
    await flush()
    turn.evidence(clip)
    turn.caption('小熊')
    turn.finish()
    if (raw) resolve(raw)
    else decode.reject(Error('offline'))
    await turn.drain()
    assert.deepEqual(heard, ['小熊'])
    assert.equal(signals.length, 1)
    turn.close()
  }
})

test('等待迟到结果时插话、挂断、失效、切换识别引擎或撤回不会提交本机候选', async () => {
  for (const what of ['interrupt', 'close', 'stale', 'switch', 'withdraw']) {
    const { turn, lifetime, clip, resolve, state, heard, signals } = fixture()
    await flush()
    turn.evidence(clip)
    turn.caption('小熊')
    turn.finish()
    const done = turn.drain()
    await flush()
    if (what === 'interrupt') turn.close()
    if (what === 'close') lifetime.abort()
    if (what === 'stale') state.live = false
    if (what === 'switch') state.mode = 'windows'
    if (what === 'withdraw') turn.caption('算了')
    if (!['switch', 'stale'].includes(what)) assert.ok(signals[0].aborted, what)
    resolve()
    await done
    assert.deepEqual(heard, what === 'switch' ? ['小熊'] : [], what)
    assert.deepEqual(Array.from(clip), [0, 0, 0])
    turn.close()
  }
})
