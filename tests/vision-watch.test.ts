// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import { syncBuiltinESMExports } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import type { EventEntry } from '../src/dsh/api.ts'
import { VisionFlow, type Services } from '../src/dsh/vision-host.ts'
import { requestId, visionSummary } from '../src/dsh/vision-context.ts'
import { locateRequest } from '../src/dsh/vision-watch.ts'
import { sightRequest } from '../src/tasks/dsh/sight.ts'

const question = '持续观察 Chrome 窗口里的下一页按钮是否出现'
const target = { kind: 'window', app: 'Chrome', edit: false } as const
const items = [{ label: '下一页', role: 'button' }]

test('只有用户明确持续观察才可指定 1–10 整秒，不改变窗口或按钮名', () => {
  for (const [text, seconds] of [
    [question + '，最多 5 秒。', 5],
    ['请持续观察 Chrome 窗口两秒，看看下一页按钮是否出现', 2],
    [question + '十秒', 10],
    [question + '，１秒钟', 1],
  ] as const) {
    assert.deepEqual(sightRequest(text), target)
    assert.deepEqual(locateRequest(text, target), { items, watch: true, watchMs: seconds * 1000 })
    assert.match(requestId(text), /^xz-look-controls-/u)
  }
  assert.deepEqual(locateRequest(question, target), { items, watch: true, watchMs: undefined })
  for (const text of [
    question.replace('持续观察', '等一等') + '，5秒',
    question + '，0秒',
    question + '，11秒',
    question + '，1.5秒',
    question + '，1分钟',
    question + '，两秒，三秒',
    '持续观察 Chrome 窗口 5秒倒计时按钮是否出现',
    question + '，3秒然后点击下一页',
  ])
    assert.equal(locateRequest(text, target), 'watchLimit', text)
  assert.equal(locateRequest(question.replace('持续观察', '看看') + '，5秒', target), undefined)
  assert.equal(locateRequest(question + '，3秒', { ...target, app: 'Safari' }), undefined)
})

function fixture() {
  const flow = new VisionFlow()
  const agent = {
    id: 'one',
    session: { id: 'one' },
    model: { current: () => ({ provider: 'local', model: 'one' }) },
  }
  const abort = new AbortController()
  const state = {
    found: 4,
    deny: false,
    change: false,
    stall: false,
    reads: 0,
    shots: 0,
    providers: 0,
    signals: [] as AbortSignal[],
    budgets: [] as number[],
  }
  const cua = {
    getCapabilities: () => ({
      sessionLocked: false,
      methods: ['listApps', 'getState', 'screenshot'],
      permissions: { accessibility: !state.deny, screenRecording: true },
    }),
    listApps: () => [{ id: 'chrome.exe', isRunning: true }],
    getApp: () => ({
      getWindows: () => [
        {
          title: state.change ? 'new' : 'same',
          windowId: '1',
          isOnScreen: true,
          bounds: { x: 0, y: 0, width: 300, height: 300 },
        },
      ],
      getWindow: () => ({
        getAccessibilityTree: () =>
          ++state.reads === state.found ? '- [1] Button "下一页" bounds=[10,10,40,40]' : '',
        getScreenshot: () => {
          state.shots++
        },
      }),
    }),
  }
  const ctx: Services = {
    agents: { get: () => agent },
    llm: new Proxy({} as Services['llm'], {
      get() {
        state.providers++
        throw Error('Unexpected model access')
      },
    }),
    tools: {
      async execute({ calls, signal }) {
        const { code, timeoutMs } = JSON.parse(calls[0].arguments)
        state.signals.push(signal)
        state.budgets.push(timeoutMs)
        if (state.stall) return new Promise<never>(() => {})
        const content: unknown[] = []
        await runInNewContext('(async()=>{' + code + '})()', {
          cua,
          inspect: (text: string) => content.push({ type: 'text', text }),
        })
        return { results: [{ callId: calls[0].id, result: { isError: false, content } }] }
      },
    },
  }
  const ask = async (text: string) => {
    const message = {
      id: crypto.randomUUID(),
      source: { kind: 'user', rpcId: requestId(text) },
      content: [{ type: 'text', text }],
    }
    const reply = await flow.accept(
      ctx,
      { agent, turn: 1, step: 1, messages: [message], signal: abort.signal },
      abort.signal,
    )
    const event = (data: unknown) =>
      ({ type: 'event', event: { type: 'user/message', data } }) as EventEntry
    return {
      phase: reply?.source?.phase,
      summary: reply && visionSummary([event(message), event(reply)], 'ignored', true),
    }
  }
  return { state, ask, stop: () => flow.stop(agent, 1) }
}

test('在同一窗口第四次找到控件立即收尾，只返回位置，不截图也不发模型', async () => {
  const { ask, state } = fixture()
  const result = await ask(question + '，最多五秒')
  assert.match(result.summary ?? '', /左上方/u)
  assert.deepEqual([state.reads, state.signals.length, state.shots, state.providers], [4, 4, 0, 0])
  assert.ok(state.budgets.every((b, i) => b > 0 && b <= 5000 && (!i || b < state.budgets[i - 1])))
})

test('限时观察同样在变窗、权限撤销时停止，拒绝超限时不启动工具', async () => {
  await Promise.all(
    (['change', 'deny', 'invalid'] as const).map(async (reason) => {
      const { state, ask } = fixture()
      const response = ask(question + (reason === 'invalid' ? '，30秒' : '，最多10秒'))
      await new Promise<void>((resolve) => setImmediate(resolve))
      if (reason !== 'invalid') state[reason] = true
      const result = await response
      assert.equal(
        result.phase,
        reason === 'change' ? 'changed' : reason === 'deny' ? 'denied' : 'watchLimit',
      )
      assert.deepEqual([state.reads, state.shots, state.providers], [reason === 'invalid' ? 0 : 1, 0, 0])
      assert.equal(state.signals.length, reason === 'invalid' ? 0 : 2)
    }),
  )
})

test('十秒最多检查二十次，此后不在后台继续观察', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  // Node patches timers/promises on its module object. The release bundle
  // uses a named ESM import, so refresh it both when mocking and restoring.
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.timers.reset()
    syncBuiltinESMExports()
  })
  const { state, ask } = fixture()
  state.found = 99
  const result = ask(question + '，十秒')
  for (let i = 0; i < 20; i++) {
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.equal(state.reads, i + 1)
    t.mock.timers.tick(500)
  }
  assert.equal((await result).phase, 'inspection')
  t.mock.timers.tick(12000)
  assert.deepEqual([state.signals.length, state.shots, state.providers], [20, 0, 0])
})

test('工具阻塞时仍可立即取消或到期，底层收到中止信号', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  for (const cancel of [true, false]) {
    const { state, ask, stop } = fixture()
    state.stall = true
    const response = ask(question + '，最多十秒')
    assert.equal(state.signals[0].aborted, false)
    if (cancel) stop()
    else {
      t.mock.timers.tick(9999)
      assert.equal(state.signals[0].aborted, false)
      t.mock.timers.tick(1)
    }
    assert.equal(state.signals[0].aborted, true)
    assert.equal((await response).phase, cancel ? undefined : 'watchExpired')
    assert.deepEqual([state.signals.length, state.shots, state.providers], [1, 0, 0])
  }
})
