// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { controlProgram, type ControlBatch } from '../src/dsh/control-program.ts'

const button: ControlBatch = { app: '计算器', moves: [], press: { role: 'button', label: '清除' } }
const browser: ControlBatch = {
  app: 'Edge',
  moves: ['down', 'down', 'up'],
  press: { role: 'link', label: '帮助' },
}
const frame = '- [42/11] Window "private title" bounds=[0,0,900,800]'
const clear = String.raw`  - [42/-55] Button focused "\u6e05\u9664" automationId="clear" patterns=["Invoke"] bounds=[25,100,60,20]`
const native = frame + '\n' + clear
const macHeader = 'AX scope=window offsets=UTF-16 bounds=global-points'
const macWindow = '- AXWindow subrole=AXStandardWindow "private title"'
const macMenu = 'Menu contents omitted; request includeMenus=true to expand.'
const webpage = (dy: number) =>
  [
    frame,
    '  - [42/1] Hyperlink "帮助" bounds=[60,40,60,15]',
    '  - [42/-2] Document "secret page" patterns=["Scroll"] bounds=[0,80,900,720]',
    '    - [42/3] Text "private account" bounds=[10,' + (400 + dy) + ',40,18]',
    '    - [42/4] Text "private messages" bounds=[35,' + (480 + dy) + ',40,18]',
    '    - [42/5] Hyperlink "帮助" patterns=["Invoke"] bounds=[60,300,60,15]',
  ].join('\n')

function harness(name: string, initial: string, platform = 'windows') {
  const row = {
    windowId: '1',
    title: 'private title',
    bounds: { x: 0, y: 0, width: 900, height: 800 },
    isOnScreen: true,
    onCurrentSpace: true,
  }
  const app = { id: 'app-id', displayName: name, isRunning: true }
  const state = {
    apps: [app],
    windows: [row],
    locked: false as boolean | null,
    permission: true,
    denied: false,
    platform,
    reads: 0,
    gets: 0,
    tree: initial,
    writes: [] as unknown[][],
    waits: [] as number[],
    methods: ['listApps', 'getApp', 'listWindows', 'getState', 'listActions', 'performAction', 'scroll'],
    actions: ['Invoke.Invoke', 'AXPress', 'Scroll.ScrollVertical'],
    onList: () => {},
    onRead: () => {},
    onWrite: () => {},
    onWait: () => {},
    dispatched: true,
    foregroundChanged: false,
  }
  const win = {
    windowId: '1',
    getAccessibilityTree(opts: { details: boolean; showDiff: boolean }) {
      assert.equal(opts.details, true)
      assert.equal(opts.showDiff, false)
      state.reads++
      state.onRead()
      return state.tree
    },
    listActions(id: string) {
      assert.ok(
        state.tree.includes('[' + id + ']') ||
          state.tree.split('\n').some((r) => r.trimStart().startsWith(id + ' ')),
      )
      state.onList()
      return state.actions
    },
    performAction(...args: unknown[]) {
      state.writes.push(args)
      state.onWrite()
      return { dispatched: state.dispatched, foregroundChanged: state.foregroundChanged }
    },
    scroll(options: unknown) {
      state.writes.push(['scroll', JSON.parse(JSON.stringify(options))])
      state.onWrite()
      return { dispatched: state.dispatched, foregroundChanged: state.foregroundChanged }
    },
  }
  const cua = {
    getCapabilities: () => ({
      platform: state.platform,
      methods: state.methods,
      sessionLocked: state.locked,
      permissions: { accessibility: state.permission },
    }),
    listApps: () => state.apps,
    getApp(id: string) {
      state.gets++
      assert.equal(id, app.id)
      if (state.denied) throw Error('private detail')
      return {
        getWindows: () => state.windows,
        getWindow: (id: string) => {
          assert.equal(id, '1')
          return win
        },
      }
    },
  }
  const run = async (batch: ControlBatch = button) => {
    const output: unknown[] = []
    const code = controlProgram(batch)
    assert.doesNotMatch(code, /private title|private account|secret page|\.click\(|\.screenshot\(/u)
    await runInNewContext('(async()=>{' + code + '})()', {
      cua,
      setTimeout(done: () => void, delay: number) {
        state.waits.push(delay)
        state.onWait()
        done()
      },
      inspect: (item: unknown) => output.push(item),
    })
    assert.equal(output.length, 1)
    assert.match(String(output[0]), /^XZBATCH_[a-z]+_[0-3]_END$/u)
    return output[0]
  }
  return { state, run }
}

test('Windows 计算器和记事本按完整名称匹配唯一已启用按钮，复核后只派发一次 Invoke', async () => {
  for (const [app, display] of [
    ['计算器', 'CalculatorApp.exe'],
    ['记事本', 'Windows Notepad'],
  ]) {
    const { state, run } = harness(display, native)
    assert.equal(await run({ ...button, app }), 'XZBATCH_pressed_0_END')
    assert.equal(state.reads, 4)
    assert.deepEqual(state.writes, [['42/-55', 'Invoke.Invoke']])
  }
})

test('派发后检查同一窗口的可见变化，焦点、编号、遮挡或另一个窗口均不能证明更新', async () => {
  for (const change of ['value', 'delayed', 'focus', 'id', 'offscreen', 'window', 'modal', 'lock']) {
    const shown = native + '\n  - [42/88] Text "结果" = "15" bounds=[40,155,30,30]'
    const { state, run } = harness('Calculator', shown)
    state.onWait = () => {
      if (change === 'value' || (change === 'delayed' && state.waits.length === 2))
        state.tree = shown.replace('"15"', '"0"')
      if (change === 'focus') state.tree = shown.replace(' focused', '')
      if (change === 'id') state.tree = shown.replace('42/88', '42/99')
      if (change === 'offscreen') state.tree = shown + '\n  - [42/99] Text "else" bounds=[10,1010,30,30]'
      if (change === 'window') state.windows[0].windowId = 'different'
      if (change === 'modal') state.tree = shown + '\n  - [42/99] Window "dialog" bounds=[10,10,50,60]'
      if (change === 'lock') state.locked = true
    }
    const changed = change === 'value' || change === 'delayed'
    assert.equal(await run(), changed ? 'XZBATCH_updated_0_END' : 'XZBATCH_pressed_0_END', change)
    assert.equal(state.writes.length, 1)
    assert.ok(state.waits.length <= 2)
    if (change === 'delayed') assert.equal(state.waits.length, 2)
    if (change === 'window' || change === 'lock') assert.equal(state.reads, 2)
  }
})

test('浏览器同窗口跳转可更改标题，只在正文实际变化后标记 updated', async () => {
  for (const content of [true, false]) {
    const { state, run } = harness('Microsoft Edge', webpage(0))
    state.onWrite = () => {
      state.windows[0].title = 'destination'
      state.tree = webpage(0)
        .replace('secret page', 'destination')
        .replace('private account', content ? 'welcome' : 'private account')
    }
    assert.equal(
      await run({ ...browser, moves: [] }),
      content ? 'XZBATCH_updated_0_END' : 'XZBATCH_pressed_0_END',
    )
    assert.deepEqual(state.writes, [['42/5', 'Invoke.Invoke']])
  }
})

test('Mac 允许无编号的 AXWindow 和 AXWebArea，仅通过 AXPress 操作已命名按钮或链接', async () => {
  const window = macHeader + '\n' + macWindow + '\n'
  for (const label of ['"清除"', 'description="清除"']) {
    const { state, run } = harness(
      'Calculator',
      [
        macHeader,
        macWindow,
        '  - [0] AXButton ' + label + ' actions=["AXPress"] bounds=[30.0,80.0,50.0,20.0]',
        '- AXMenuBar "Main"',
        '  - [1] AXMenuBarItem "File" actions=["AXPress"] bounds=[60.0,0.0,32.0,24.0]',
        macMenu,
      ].join('\n'),
      'macos',
    )
    assert.equal(await run(), 'XZBATCH_pressed_0_END')
    assert.deepEqual(state.writes, [['0', 'AXPress']])
  }
  const { state, run } = harness(
    'Safari',
    window + '  - AXWebArea "page"\n    - [31] AXLink "帮助" actions=["AXPress"] bounds=[200,250,60,20]',
    'macos',
  )
  assert.equal(await run({ ...browser, app: 'Safari', moves: [] }), 'XZBATCH_pressed_0_END')
  assert.deepEqual(state.writes, [['31', 'AXPress']])
  const mac = harness('Microsoft Edge', '', 'macos')
  mac.state.methods = mac.state.methods.filter((m) => m !== 'scroll')
  assert.equal(await mac.run(browser), 'XZBATCH_unsupported_0_END')
  assert.equal(mac.state.gets, 0)
  assert.equal(mac.state.writes.length, 0)
})

test('Mac 之前启用过差异模式，完整窗口树仍可用制表符和逐行编号，焦点摘要不作变更依据', async () => {
  const rows = [
    macHeader,
    '0 AXWindow subrole=AXStandardWindow "private title"',
    '\t1 AXWebArea "page"',
    '\t\t2 AXLink "帮助" actions=["AXPress"] bounds=[30.0,80.0,50.0,20.0]',
    '3 AXMenuBar "Main"',
    '\t4 AXMenuBarItem "File" actions=["AXPress"] bounds=[100.0,0.0,25.0,26.0]',
    macMenu,
  ].join('\n')
  const suffix =
    '\nThe focused UI element is 2 AXLink "帮助" actions=["AXPress"] bounds=[30.0,80.0,50.0,20.0]'
  for (const changed of [true, false]) {
    const { state, run } = harness('Safari', rows + suffix, 'macos')
    state.onWrite = () => {
      state.tree = (changed ? rows.replace('帮助', '关于') : rows) + '\nSelected text: "private selection"'
    }
    assert.equal(
      await run({ ...browser, app: 'Safari', moves: [] }),
      changed ? 'XZBATCH_updated_0_END' : 'XZBATCH_pressed_0_END',
    )
    assert.deepEqual(state.writes, [['2', 'AXPress']])
  }
})

test('Mac 应用范围、对话框、截断、菜单目标、混合编号和局部差异均不能操作', async () => {
  const control = '  - [0] AXButton "清除" actions=["AXPress"] bounds=[30.0,80.0,50.0,20.0]'
  for (const rows of [
    [macHeader.replace('scope=window', 'scope=application'), macWindow, control],
    [macHeader, macWindow.replace('AXStandardWindow', 'AXSheet'), control],
    [macHeader, macWindow + ' id="save-panel"', control],
    [macHeader, macWindow, control, '  [Child list incomplete.]'],
    [macHeader, macWindow, control, 'Accessibility tree truncated (maxDepth=30).'],
    [macHeader, macWindow, '- AXMenuBar "Main"', control, macMenu],
    [macHeader, macWindow, control, '- AXSheet "Sheet"'],
    [macHeader, '0 AXWindow "private title"', control],
    [
      macHeader,
      '0 AXWindow "private title"',
      '\t3 AXButton "清除" actions=["AXPress"] bounds=[30,80,50,20]',
    ],
    ['The following is a diff from the previous accessibility tree.', macWindow, control],
  ]) {
    const { state, run } = harness('Calculator', rows.join('\n'), 'macos')
    assert.equal(await run(), 'XZBATCH_ambiguous_0_END')
    assert.deepEqual(state.writes, [])
  }
})

const macPage = (offset: number) =>
  [
    macHeader,
    macWindow,
    '  - [0] AXButton "帮助" actions=["AXPress"] bounds=[-860,255,60,20]',
    '  - [1] AXScrollArea "Browser" bounds=[-890,320,880,660]',
    '    - AXWebArea "page"',
    '      - [2] AXStaticText "A" bounds=[-500,' + (590 + offset) + ',100,20]',
    '      - [3] AXLink "B" bounds=[-530,' + (720 + offset) + ',100,20]',
    '      - [4] AXLink "帮助" actions=["AXPress"] bounds=[-800,820,60,20]',
    '- AXMenuBar "Main"',
    macMenu,
  ].join('\n')
const macFixture = (tree = macPage(0)) => {
  const f = harness('Safari', tree, 'macos')
  f.state.windows[0].bounds = { x: -900, y: 200, width: 900, height: 800 }
  return f
}
const macRequest: ControlBatch = { app: 'Safari', moves: ['down'] }

test('Mac 根据同一窗口内 AX 可见正文的全局位置计算千分坐标，逐次复核再按 AXPress', async () => {
  const { state, run } = macFixture()
  let dy = 0
  state.onWrite = () => {
    const [op, opt] = state.writes.at(-1)!
    if (op === 'scroll') {
      dy += (opt as { deltaLinesY: number }).deltaLinesY < 0 ? -40 : 40
      state.tree = macPage(dy)
    } else state.tree = macPage(dy).replace('AXLink "帮助"', 'AXLink "返回"')
  }
  assert.equal(await run({ ...browser, app: 'Safari' }), 'XZBATCH_updated_3_END')
  assert.deepEqual(state.writes, [
    ['scroll', { normalized: true, x: 500, y: 500, deltaLinesX: 0, deltaLinesY: -4 }],
    ['scroll', { normalized: true, x: 500, y: 450, deltaLinesX: 0, deltaLinesY: -4 }],
    ['scroll', { normalized: true, x: 467, y: 563, deltaLinesX: 0, deltaLinesY: 4 }],
    ['4', 'AXPress'],
  ])
})

test('Mac 仅滚动不依赖 AXPress，编号树在延迟重绘和节点重排后仍按名称、几何校验位移', async () => {
  const numbered = (dy: number) =>
    [
      macHeader,
      '0 AXWindow "title"',
      '\t1 AXWebArea "page" bounds=[0,140,900,660]',
      ...(dy ? ['\t\t2 AXGroup "extra"'] : []),
      '\t\t' + (dy ? 3 : 2) + ' AXLink "A" bounds=[100,' + (400 + dy) + ',50,20]',
      '\t\t' + (dy ? 4 : 3) + ' AXStaticText = "B" bounds=[100,' + (560 + dy) + ',50,20]',
    ].join('\n')
  const { state, run } = harness('Google Chrome', numbered(0), 'macos')
  state.methods = state.methods.filter((m) => !['listActions', 'performAction'].includes(m))
  state.onWait = () => {
    state.tree = numbered(54)
  }
  assert.equal(await run({ app: 'Chrome', moves: ['up'] }), 'XZBATCH_moved_1_END')
  assert.deepEqual(state.waits, [120])
  assert.deepEqual(state.writes, [
    ['scroll', { normalized: true, x: 139, y: 513, deltaLinesX: 0, deltaLinesY: 4 }],
  ])
})

test('Mac 滚动在正文不唯一、可见目标不足、嵌套滚动区、锁定或换窗时停止，不用盲猜的坐标', async () => {
  for (const tree of [
    macPage(0).replace('AXWebArea', 'AXGroup'),
    macPage(0) + '\n  - AXWebArea "second"',
    macPage(0).replace('AXWebArea', 'AXWebArea disabled'),
    macPage(0).replace('AXWebArea "page"', 'AXWebArea "page"\n     - AXScrollArea "nested"'),
    macPage(0).replace('880,660', '880,70'),
    macPage(0).replace('AXWebArea "page"', 'AXWebArea "page" bounds=[-890,320,880,70]'),
    macPage(0).replace('590', '260').replace('720', '290'),
    macPage(0).replace('AXLink "B"', 'AXStaticText "A"').replace('-530', '-500'),
    macPage(0).replace('590', '820').replace('720', '820'),
    macPage(0).replace('AXWebArea "page"', 'AXWebArea "page"\n     - AXSheet "secure"'),
  ]) {
    const { state, run } = macFixture(tree)
    assert.match(String(await run(macRequest)), /^XZBATCH_(?:unsupported|ambiguous|blocked)_0_END$/u)
    assert.equal(state.writes.length, 0)
  }
  for (const issue of ['locked', 'window', 'permission']) {
    const { state, run } = macFixture()
    state.onRead = () => {
      if (issue === 'locked') state.locked = true
      if (issue === 'permission') state.permission = false
      if (issue === 'window') state.windows[0].bounds.x = 0
    }
    assert.match(String(await run(macRequest)), /^XZBATCH_(?:blocked|changed)_0_END$/u)
    assert.equal(state.writes.length, 0)
  }
})

test('Mac 滚动回执不能代替位移证据，失败、换文档或中途丢失权限只报告已核实步数', async () => {
  for (const fault of [
    'same',
    'opposite',
    'partial',
    'title',
    'frame',
    'window',
    'locked',
    'foreground',
    'undispatched',
    'error',
    'label',
  ]) {
    const { state, run } = macFixture()
    state.onWrite = () => {
      if (state.writes.length === 1) {
        state.tree = macPage(-50)
        return
      }
      state.tree = macPage(-100)
      if (fault === 'same') state.tree = macPage(-50)
      if (fault === 'opposite') state.tree = macPage(0)
      if (fault === 'partial') state.tree = macPage(-100).replace('620', '610')
      if (fault === 'title') state.tree = macPage(-100).replace('AXWebArea "page"', 'AXWebArea "other"')
      if (fault === 'frame') state.tree = macPage(-100).replace('880,660', '880,655')
      if (fault === 'window') state.windows[0].windowId = 'other'
      if (fault === 'locked') state.locked = true
      if (fault === 'foreground') state.foregroundChanged = true
      if (fault === 'undispatched') state.dispatched = false
      if (fault === 'error') throw Error('private')
      if (fault === 'label') state.tree = macPage(-100).replace('AXLink "B"', 'AXLink "new"')
    }
    assert.equal(await run({ ...browser, app: 'Safari' }), 'XZBATCH_unverified_1_END', fault)
    assert.deepEqual(
      state.writes.map(([op]) => op),
      ['scroll', 'scroll'],
    )
  }
})

test('Windows 浏览器单次调用连续滚动，每步核验后再在正文内点击链接', async () => {
  const scroll = 'Scroll.ScrollVertical'
  for (const press of [undefined, browser.press]) {
    const { state, run } = harness('Microsoft Edge', webpage(0))
    let offset = 0
    state.onWrite = () => {
      const arg = state.writes.at(-1)?.[2]
      if (arg) state.tree = webpage((offset += arg === 'LargeIncrement' ? -60 : 60))
    }
    assert.equal(await run({ ...browser, press }), press ? 'XZBATCH_pressed_3_END' : 'XZBATCH_moved_3_END')
    assert.deepEqual(state.writes, [
      ['42/-2', scroll, 'LargeIncrement'],
      ['42/-2', scroll, 'LargeIncrement'],
      ['42/-2', scroll, 'LargeDecrement'],
      ...(press ? [['42/5', 'Invoke.Invoke']] : []),
    ])
  }
})

test('滚动回执先于布局更新，仅复查一次，绝不再次滚动', async () => {
  for (const lock of [false, true]) {
    const { state, run } = harness('Edge', webpage(0))
    state.onWait = () => {
      state.locked = lock
      state.tree = webpage(-60)
    }
    assert.equal(
      await run({ app: 'Edge', moves: ['down'] }),
      lock ? 'XZBATCH_unverified_0_END' : 'XZBATCH_moved_1_END',
    )
    assert.equal(state.writes.length, 1)
    assert.equal(state.waits.length, 1)
  }
})

test('局部文本刷新、反向移动、换页和无变化均中断，保留已核验的步数且不点击', async () => {
  for (const next of [
    webpage(-60),
    webpage(-60).replace('messages', 'new messages'),
    webpage(-60).replace('340', '300'),
    webpage(0),
    webpage(-120).replace('secret page', 'other tab'),
    webpage(-120) + '\n  - [42/20] Menu "Options"',
  ]) {
    const { state, run } = harness('msedge', webpage(0))
    state.onWrite = () => {
      state.tree = state.writes.length === 1 ? webpage(-60) : next
    }
    assert.equal(await run(browser), 'XZBATCH_unverified_1_END')
    assert.equal(state.writes.length, 2)
  }
})

test('忽略浏览器工具栏、近似词、控件值和提示文字，遇到禁用、重复、弹窗和残缺树拒绝执行', async () => {
  const cases = [
    [native.replace(/"\\u6e05\\u9664"/u, '"清除记录" helpText="清除"'), 'missing'],
    [native.replace('focused', 'focused ='), 'missing'],
    [native.replace('Button', 'Hyperlink'), 'missing'],
    [native.replace('Button', 'Button disabled'), 'blocked'],
    [native.replace('25,100', '25,990'), 'blocked'],
    [native.replace(/bounds=\[25.*$/u, 'bounds=unavailable'), 'blocked'],
    [native + '\n' + clear.replace('-55', '76'), 'ambiguous'],
    [native + '\n  - [6/42] Window "dialog"', 'ambiguous'],
    [native + '\n  [Child list incomplete.]', 'ambiguous'],
  ]
  for (const [tree, status] of cases) {
    const { state, run } = harness('Calculator', tree)
    assert.equal(await run(), 'XZBATCH_' + status + '_0_END')
    assert.equal(state.writes.length, 0)
  }
  const { run, state } = harness('Edge', webpage(0).replace('42/5] Hyperlink', '42/5] Text'))
  assert.equal(await run({ ...browser, moves: [] }), 'XZBATCH_missing_0_END')
  assert.equal(state.writes.length, 0)
})

test('仅在唯一运行中的已授权应用中操作，拒绝权限和锁屏时不发动作', async () => {
  for (const kind of [
    'inactive',
    'two apps',
    'two windows',
    'denied',
    'locked',
    'unknown',
    'permission',
    'no invoke',
  ]) {
    const { state, run } = harness('Calculator', native)
    if (kind === 'inactive') state.apps[0].isRunning = false
    if (kind === 'two apps') state.apps.push({ ...state.apps[0], id: 'other' })
    if (kind === 'two windows') state.windows.push({ ...state.windows[0], windowId: 'other' })
    if (kind === 'denied') state.denied = true
    if (kind === 'locked') state.locked = true
    if (kind === 'unknown') state.locked = null
    if (kind === 'permission') state.permission = false
    if (kind === 'no invoke') state.actions = ['AXPress']
    assert.match(String(await run()), /^XZBATCH_(?:missing|ambiguous|blocked|unsupported)_0_END$/u)
    assert.equal(state.writes.length, 0)
    if (kind === 'inactive' || kind === 'two apps') assert.equal(state.gets, 0)
  }
})

test('动作前复核控件、窗口与锁屏，动作后若失去回执或前台变化绝不重试', async () => {
  for (const kind of ['label', 'moved', 'id', 'title', 'lock', 'foreground', 'denied', 'timeout']) {
    const { state, run } = harness('Calculator', native)
    state.onList = () => {
      if (kind === 'label') state.tree = native.replace(/\\u6e05/u, 'X')
      if (kind === 'moved') state.tree = native.replace('25,100', '25,125')
      if (kind === 'id') state.tree = native.replace('42/-55', '42/111')
      if (kind === 'title') state.windows[0].title = 'other'
      if (kind === 'lock') state.locked = true
    }
    state.onWrite = () => {
      if (kind === 'foreground') state.foregroundChanged = true
      if (kind === 'denied') state.dispatched = false
      if (kind === 'timeout') throw Error('private exception')
    }
    const sent = ['foreground', 'denied', 'timeout'].includes(kind)
    const result = await run()
    if (sent) assert.equal(result, 'XZBATCH_unverified_0_END')
    else assert.match(String(result), /^XZBATCH_(?:missing|changed|blocked)_0_END$/u)
    assert.equal(state.writes.length, sent ? 1 : 0)
  }
})

test('拒绝空请求、额外步数、非浏览器滚动和控制字符，标签只作为数据嵌入', async () => {
  assert.throws(() => controlProgram({ app: 'Edge', moves: [] }))
  assert.throws(() => controlProgram({ ...browser, moves: ['up', 'up', 'down', 'down'] }))
  assert.throws(() => controlProgram({ ...button, moves: ['up'] }))
  assert.throws(() => controlProgram({ ...button, press: { label: 'x\n清除', role: 'button' } }))
  const { state, run } = harness('Calculator', native)
  assert.equal(
    await run({ ...button, press: { label: '");inspect("oops")//', role: 'button' } }),
    'XZBATCH_missing_0_END',
  )
  assert.equal(state.writes.length, 0)
})
