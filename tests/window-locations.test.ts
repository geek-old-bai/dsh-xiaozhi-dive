// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { sightRequest } from '../src/tasks/dsh/sight.ts'
import { locationQuery } from '../src/dsh/control-request.ts'
import { inspectLocations } from '../src/dsh/window-locations.ts'
import type { Services } from '../src/dsh/vision-host.ts'

const target = { kind: 'window', app: 'Chrome', edit: false } as const
const items = [
  { label: '保存', role: 'button' },
  { label: '下一页', role: 'button' },
] as const

test('定位保留真实按钮名，口语中的“分别”不等于否定', () => {
  for (const text of [
    '看看 Chrome 窗口里的「保存」和「下一页」分别在哪里',
    '定位 Chrome 窗口里的保存按钮和下一页按钮',
  ]) {
    assert.deepEqual(sightRequest(text), target)
    assert.deepEqual(
      locationQuery(text, target)?.map((x) => x.label),
      ['保存', '下一页'],
    )
  }
  assert.deepEqual(locationQuery('定位记事本窗口里的查找按钮', { ...target, app: '记事本' }), [
    { label: '查找', role: 'button' },
  ])
  for (const text of [
    '请别定位 Chrome 窗口里的保存按钮',
    '定位 Chrome 窗口里的密码',
    '定位 Chrome 窗口里的保存按钮和保存按钮',
    '定位 Chrome 窗口里的保存和取消和搜索和预览',
    '定位 Chrome 窗口里的查找按钮然后点击下一页',
    '定位 Safari 窗口里的保存按钮',
  ]) {
    assert.equal(locationQuery(text, target), undefined)
  }
})
function fixture() {
  const s = {
    locked: false,
    title: 'Private',
    tree: '',
    calls: 0,
    shots: 0,
    reads: 0,
    ocr: 0,
    hash: 'a',
    valid: true,
    denied: false,
    bytes: 56,
    found: false,
    after: () => {},
  }
  const agent = { id: 'one', session: { id: 'one' }, model: { current: () => undefined } }
  const abort = new AbortController()
  const cua = {
    getCapabilities: async () => ({
      sessionLocked: s.locked,
      methods: ['getState', 'listApps', 'screenshot'],
      permissions: { accessibility: !s.denied, screenRecording: true },
    }),
    listApps: async () => [{ id: 'chrome.exe', isRunning: true }],
    getApp: async () => ({
      getWindows: async () => [
        {
          title: s.title,
          windowId: '1',
          isOnScreen: true,
          bounds: { x: 0, y: 0, width: 600, height: 300 },
        },
      ],
      getWindow: async () => ({
        windowId: '1',
        getAccessibilityTree: async () => s.tree,
        getScreenshot: async () => {
          s.shots++
          return {
            type: 'image',
            attachment: {
              attachmentId: 'sha256:' + s.hash.repeat(64),
              mediaType: 'image/png',
              bytes: s.bytes,
              width: 600,
              height: 300,
            },
          }
        },
      }),
    }),
  }
  const ctx: Services = {
    agents: { get: () => agent },
    llm: {} as Services['llm'],
    get: () => ({
      readImage: async () => {
        s.reads++
        return { data: new Uint8Array(56) }
      },
    }),
    tools: {
      execute: async ({ calls }) => {
        const [call] = calls
        const out: unknown[] = []
        s.calls++
        const inspect = (v: unknown) => out.push(typeof v === 'string' ? { type: 'text', text: v } : v)
        const code = JSON.parse(call.arguments).code
        await runInNewContext('(async()=>{' + code + '})()', { cua, inspect })
        s.after()
        return { results: [{ callId: call.id, result: { isError: false, content: out } }] }
      },
    },
  }
  const read = (allowPhoto = true, watch = true) =>
    inspectLocations(
      {
        ctx,
        agent,
        items,
        target,
        signal: abort.signal,
        watch,
        allowPhoto,
        current: () => s.valid && !abort.signal.aborted,
      },
      async (_, labels) => {
        s.ocr++
        return labels.map(() =>
          s.found
            ? { x: 500, y: 230, width: 20, height: 20, imageWidth: 600, imageHeight: 300 }
            : 'missing',
        )
      },
    )
  return { s, read, abort }
}
test('控件命中、未获截图许可、目标有歧义均不会启动文字识别', async () => {
  const { s, read } = fixture()
  s.tree = '- [2] Button "保存" bounds=[0,0,40,40]\n- [3] Button "下一页" bounds=[400,100,30,30]'
  assert.deepEqual(await read(), { ok: true, value: 'tl,mr' })
  s.tree += '\n- [4] Button "下一页" bounds=[430,110,40,40]'
  assert.deepEqual(await read(), { ok: true, value: 'tl,ambiguous' })
  s.tree = ''
  assert.deepEqual(await read(false, false), { ok: true, value: 'missing,missing' })
  assert.deepEqual([s.shots, s.reads, s.ocr], [0, 0, 0])
})
test('授权画面经 DSH 复核相同才复用，两标签同一遍识别，新请求不复用', async () => {
  const { s, read } = fixture()
  assert.deepEqual(await read(), { ok: true, value: 'missing,missing' })
  assert.deepEqual([s.calls, s.shots, s.reads, s.ocr], [3, 3, 1, 1])
  s.found = true
  assert.deepEqual(await read(true, false), { ok: true, value: 'ocr-br,ocr-br' })
  assert.deepEqual([s.calls, s.reads, s.ocr], [4, 2, 2])
})
test('同窗口换帧重新识别，优先保留已确认的系统控件位置', async () => {
  const { s, read } = fixture()
  s.tree = '- [2] Button "保存" bounds=[0,0,50,40]'
  s.after = () => {
    if (s.calls === 1) s.hash = 'b'
    else s.found = true
  }
  assert.deepEqual(await read(), { ok: true, value: 'tl,ocr-br' })
  assert.deepEqual([s.calls, s.shots, s.reads, s.ocr], [2, 2, 2, 2])
})
test('等待操作时变窗、拒绝授权、锁屏和取消均不可复用或继续观察', async () => {
  await Promise.all(
    ['changed', 'locked', 'denied', 'stop'].map(async (mode) => {
      const { s, read, abort } = fixture()
      s.after = () => {
        if (mode === 'changed') s.title = 'Other'
        if (mode === 'locked') s.locked = true
        if (mode === 'denied') s.denied = true
        if (mode === 'stop') abort.abort()
      }
      assert.deepEqual(await read(), { ok: false, error: mode === 'stop' ? 'changed' : mode })
      assert.equal(s.shots, 1)
      assert.equal(s.ocr, mode === 'stop' ? 0 : 1)
    }),
  )
})
test('错误或超大附件不能启动 OCR 或转交模型', async () => {
  for (const bytes of [60, 13 * 1024 * 1024]) {
    const { s, read } = fixture()
    s.bytes = bytes
    assert.deepEqual(await read(), { ok: true, value: 'unavailable,unavailable' })
    assert.equal(s.calls, 1)
    assert.equal(s.ocr, 0)
  }
})
