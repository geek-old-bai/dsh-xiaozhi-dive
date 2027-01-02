// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { desktopProgram, type DesktopMove } from '../src/dsh/desktop-program.ts'
import { DesktopFlow, type DesktopHost } from '../src/dsh/desktop-host.ts'
import type { Agent } from '../src/dsh/vision-host.ts'

const pin = { appId: 'MSEdge', windowId: '330' }
const tree = (shift: number) =>
  [
    '- [42/1] Window "private" bounds=[0,0,900,800]',
    '  - [42/-2] Document "private" patterns=["Scroll"] bounds=[0,80,900,720]',
    '    - [42/3] Text "A" bounds=[10,' + (200 + shift) + ',30,15]',
    '    - [42/4] Text "B" bounds=[30,' + (300 + shift) + ',60,15]',
  ].join('\n')

function fixture() {
  const app = { id: pin.appId, isRunning: true, displayName: 'Microsoft Edge' }
  const row = {
    windowId: pin.windowId,
    title: 'secret page',
    isOnScreen: true,
    bounds: { x: 0, y: 0, width: 900, height: 800 },
  }
  const state = {
    app,
    row,
    windows: [row],
    locked: false as boolean | null,
    platform: 'windows',
    denied: false,
    reads: 0,
    writes: [] as unknown[],
    before: tree(0),
    after: tree(-80),
    names: ['Scroll.ScrollVertical', 'Scroll.SetScrollPercent'],
    onList: () => {},
    onMove: () => {},
    dispatched: true,
  }
  const win = {
    windowId: row.windowId,
    getAccessibilityTree() {
      return state.reads++ ? state.after : state.before
    },
    listActions(id: string) {
      assert.equal(id, '42/-2')
      state.onList()
      return state.names
    },
    performAction(...args: unknown[]) {
      state.writes.push(JSON.parse(JSON.stringify(args)))
      state.onMove()
      return { dispatched: state.dispatched }
    },
  }
  const cua = {
    getCapabilities: () => ({
      platform: state.platform,
      methods: ['listApps', 'getApp', 'listWindows', 'getState', 'listActions', 'performAction'],
      sessionLocked: state.locked,
      permissions: { accessibility: true },
    }),
    listApps: () => [app],
    getApp(id: string) {
      if (state.denied) throw Error('APP_ACCESS_DENIED: private')
      assert.equal(id, app.id)
      return {
        getWindows: () => state.windows,
        getWindow: (id: string) => {
          assert.equal(id, win.windowId)
          return win
        },
      }
    },
  }
  return Object.assign(state, {
    cua,
    async run(move: DesktopMove = 'down') {
      const output: string[] = []
      const code = desktopProgram(move, { appId: app.id, windowId: pin.windowId })
      await runInNewContext('(async () => { ' + code + ' })()', {
        cua,
        inspect: (s: string) => output.push(s),
      })
      assert.equal(output.length, 1)
      return output[0]
    },
  })
}

test('在 CUA 一次调用内观察、滚动并核对同一文档，回执不含标题、控件文本或应用 ID', async () => {
  for (const move of ['up', 'down', 'top'] as const) {
    const f = fixture()
    if (move !== 'down') f.after = tree(60)
    f.app.id = 'browser");inspect("unexpected"); //\u2028'
    assert.equal(await f.run(move), 'XZMOVE_moved_END')
    assert.equal(f.reads, 2)
    assert.deepEqual(f.writes, [
      move === 'top'
        ? ['42/-2', 'Scroll.SetScrollPercent', { horizontalPercent: -1, verticalPercent: 0 }]
        : ['42/-2', 'Scroll.ScrollVertical', move === 'up' ? 'LargeDecrement' : 'LargeIncrement'],
    ])
  }
  assert.throws(() => desktopProgram('back' as DesktopMove, pin))
  assert.throws(() => desktopProgram('up', { appId: pin.appId, windowId: ' ' }))
})

function batchHarness() {
  const f = fixture()
  const a = (id: string): Agent => ({ id, session: { id }, model: { current: () => undefined } })
  const agent = a('session')
  const other = a('other')
  const controller = new AbortController()
  const toolStep = { declarations: [{ name: 'cua_run_code' }] }
  const call = { agent, signal: controller.signal, toolStep }
  const flow = new DesktopFlow(
    {
      agents: { get: (id: string) => [agent, other].find((a) => a.id === id) },
      tools: {
        get: () => ({}),
        async execute(input: {
          toolStep: unknown
          calls: { id: string; name: string; arguments: string }[]
        }) {
          assert.equal(input.toolStep, toolStep)
          assert.equal(input.calls.length, 1)
          const c = input.calls[0]
          assert.equal(c.name, 'cua_run_code')
          const { code } = JSON.parse(c.arguments)
          assert.doesNotMatch(code, /secret page|not-a-selector/)
          const content: { type: string; text: string }[] = []
          await runInNewContext('(async () => { ' + code + ' })()', {
            cua: f.cua,
            inspect: (text: string) => content.push({ type: 'text', text }),
          })
          return { results: [{ callId: c.id, result: { isError: false, content } }] }
        },
      },
    } as unknown as DesktopHost,
    controller.signal,
  )
  const start = (text = '向下滚动', who = agent, rpcId = 'xz-desktop-' + crypto.randomUUID()) =>
    flow.accept(who, 1, [{ source: { kind: 'user', rpcId }, content: [{ type: 'text', text }] }])
  function observe(windowId = pin.windowId) {
    const send = (method: string, params: unknown, value: unknown) =>
      flow.result({ agent, name: 'cua', arguments: { method, params } }, { isError: false, value })
    send('getApp', { selector: pin.appId }, { running: true, appHandle: 'handle' })
    flow.observe({
      sessionId: agent.id,
      method: 'getState',
      target: { appId: 'not-a-selector', windowId: pin.windowId },
    })
    send(
      'getState',
      { appHandle: 'handle', windowId },
      { appHandle: 'handle', windowId, windows: f.windows, tree: tree(0) },
    )
  }
  return { agent, other, f, flow, controller, start, observe, call }
}

test('DSH only offers the one-shot scroll tool after a correlated native observation for the same agent', async () => {
  const { agent, other, f, flow, start, observe, call } = batchHarness()
  assert.equal(start('向下滚动', agent, 'ordinary-rpc'), undefined)
  assert.equal(start('不要向下滚动'), undefined)
  assert.match(start('打开小红书搜索小熊')!.content[0].text, /唯一搜索框/)
  assert.deepEqual(flow.getAll(agent), [])
  assert.match(start()!.content[0].text, /xiaozhi_dive_scroll/)
  assert.deepEqual(flow.getAll(agent), [])
  observe('other-window')
  assert.deepEqual(flow.getAll(agent), [])
  observe()
  const [tool] = flow.getAll(agent)
  assert.equal(tool.name, 'xiaozhi_dive_scroll')
  assert.equal(flow.get(tool.name, agent), tool)
  assert.deepEqual(flow.getAll(other), [])
  assert.deepEqual(flow.getAll(), [])
  await assert.rejects(tool.execute({ code: 'other' }, call))
  await assert.rejects(tool.execute({}, { ...call, agent: other }))
  await assert.rejects(tool.execute({}, { ...call, toolStep: undefined }))
  assert.match(await tool.execute({}, call), /按要求移动/)
  await assert.rejects(tool.execute({}, call))
  assert.equal(f.writes.length, 1)
  assert.deepEqual(flow.getAll(agent), [])
})

test('a new request, stopped turn, stale receipt, changed tab or permission failure invalidates the batch', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  for (const cause of ['new request', 'stop', 'unload', 'expired', 'tab', 'document', 'permission']) {
    const { agent, f, flow, start, observe, call, controller } = batchHarness()
    start()
    observe()
    const [tool] = flow.getAll(agent)
    if (cause === 'new request') {
      start('向上滚动')
      observe()
    }
    if (cause === 'stop') flow.stop(agent, 1)
    if (cause === 'unload') controller.abort()
    if (cause === 'expired') t.mock.timers.tick(15001)
    if (cause === 'tab') f.row.title = 'different tab'
    if (cause === 'document') f.before = f.before.replace('42/-2', '42/-5')
    if (cause === 'permission') flow.result({ agent, name: 'cua', arguments: {} }, { isError: true })
    await assert.rejects(tool.execute({}, call))
    assert.equal(f.writes.length, 0, cause)
  }
})

test('XiaozhiDive serializes desktop programs, permits their own nested calls and leaves unrelated sessions alone', () => {
  const { agent, other, flow, start } = batchHarness()
  start('打开画图')
  const one = { agent, name: 'cua_run_code', token: Symbol(), arguments: {} }
  const two = { ...one, agent: other, token: Symbol() }
  assert.equal(flow.guard(one), undefined)
  assert.equal(flow.guard(two), undefined)
  start('打开小红书', other)
  assert.ok(flow.guard(two))
  const inner = { ...one, name: 'cua', token: Symbol(), parent: { token: one.token } }
  assert.equal(flow.guard(inner), undefined)
  flow.result(inner, { isError: false })
  assert.ok(flow.guard(two))
  flow.result(one, { isError: true })
  assert.equal(flow.guard(two), undefined)
})

test('未获授权、锁屏、无可靠控件、存在弹窗、自动化树不完整和目标变化都不发输入', async () => {
  const cases: Array<[(f: ReturnType<typeof fixture>) => void, string]> = [
    [(f) => (f.denied = true), 'blocked'],
    [(f) => (f.locked = true), 'blocked'],
    [(f) => (f.locked = null), 'blocked'],
    [(f) => (f.platform = 'macos'), 'unsupported'],
    [(f) => (f.names = []), 'unsupported'],
    [(f) => (f.app.displayName = 'Editor'), 'unsupported'],
    [(f) => (f.app.isRunning = false), 'ambiguous'],
    [(f) => f.windows.push({ ...f.row, windowId: '222' }), 'ambiguous'],
    [(f) => (f.before += '\n[truncated: maxElements=20, maxDepth=5]'), 'ambiguous'],
    [(f) => (f.before += '\n    [One child could not be read.]'), 'ambiguous'],
    [(f) => (f.before += '\n  - [1/5] Window "Popup"'), 'ambiguous'],
    [(f) => (f.before += '\n  - [1/5] Document "Frame"'), 'ambiguous'],
    [
      (f) =>
        (f.onList = () => {
          f.row.title = 'new tab'
        }),
      'ambiguous',
    ],
    [
      (f) =>
        (f.onList = () => {
          f.row.bounds.width += 30
        }),
      'ambiguous',
    ],
  ]
  for (const [setup, status] of cases) {
    const f = fixture()
    setup(f)
    assert.equal(await f.run(), 'XZMOVE_' + status + '_END')
    assert.equal(f.writes.length, 0)
  }
})

test('界面刷新、方向不符、授权撤回或执行结果不明时不谎报移动且不会重试', async () => {
  const cases: Array<[(f: ReturnType<typeof fixture>) => void, string]> = [
    [(f) => (f.after = f.before), 'unverified'],
    [(f) => (f.after = tree(60)), 'changed'],
    [(f) => (f.after = f.before.replace('"A"', '"Banner"')), 'changed'],
    [(f) => (f.after = tree(-80).replace('42/-2', '99/99')), 'unverified'],
    [
      (f) =>
        (f.onMove = () => {
          f.row.title = 'other tab'
        }),
      'unverified',
    ],
    [
      (f) =>
        (f.onMove = () => {
          throw Error('APP_ACCESS_REVOKED')
        }),
      'unverified',
    ],
    [(f) => (f.dispatched = false), 'unverified'],
  ]
  for (const [setup, status] of cases) {
    const f = fixture()
    setup(f)
    assert.equal(await f.run(), 'XZMOVE_' + status + '_END')
    assert.equal(f.writes.length, 1)
  }
})

test('关闭标签页仍由 DSH 核对上下文，不生成关闭窗口或按键脚本', () => {
  const { start, agent } = batchHarness()
  assert.equal(start('关闭这个标签页面', agent, 'untagged'), undefined)
  const follow = start('关闭这个标签页面')!.content[0].text
  assert.match(follow, /上轮的实际操作回执/)
  assert.match(follow, /不能关闭窗口/)
  assert.match(follow, /确已消失/)
  assert.match(start('关闭当前标签页')!.content[0].text, /当前前台浏览器/)
  assert.equal(start('关闭标签页'), undefined)
  const named = start('关闭抖音的标签页')!.content[0].text
  assert.match(named, /站点地址核实唯一匹配/)
  assert.match(named, /不新开网页/)
  assert.match(named, /不能关闭窗口/)
})

test('查找当天最热视频需要核实榜单，不能拼成字面搜索词', () => {
  const { start } = batchHarness()
  for (const raw of [
    '打开小红书，找找到热度最高的今天的视频。',
    '在浏览器打开小红书，找到今天热度最高的视频。',
    '打开抖音，搜今天播放量最高的短剧',
  ]) {
    const advice = start(raw)!.content[0].text
    assert.match(advice, /排名依据/)
    assert.doesNotMatch(advice, /按原词搜索/)
    if (raw.includes('小红书')) assert.match(advice, /跳到国际版.*停止/u)
  }
  assert.match(start('在抖音搜索短剧')!.content[0].text, /按原词搜索/)
})

test('显式应用和连续操作由 DSH 核对窗口、输入边界和可见结果', () => {
  const { start, agent } = batchHarness()
  const calc = '在计算器上算57乘57等于多少？'
  assert.equal(start(calc, agent, 'untagged'), undefined)
  const advice = start(calc)!.content[0].text
  assert.match(advice, /唯一目标窗口/)
  assert.match(advice, /读取显示值/)
  assert.match(advice, /不能用口算/)
  assert.match(start('在刚才的记事本里写一句你好')!.content[0].text, /不要覆盖选区/)
  assert.match(start('在刚才的Excel里把第一列求和')!.content[0].text, /不要覆盖单元格/)
  assert.match(start('在刚才的抖音网页搜索AI短剧')!.content[0].text, /同一标签页/)
  assert.match(start('播放第一个')!.content[0].text, /已开始播放/)
})
