// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { DesktopFlow, type DesktopHost } from '../src/dsh/desktop-host.ts'
import { desktopIntent } from '../src/dsh/desktop-intent.ts'
import { desktopRequest } from '../src/dsh/desktop-request.ts'
import type { Agent } from '../src/dsh/vision-host.ts'
import { conversation } from './conversation-fixture.ts'
import { desktopId } from '../src/dsh/desktop-request.ts'

const task = '在小红书搜索纸飞机，筛选教程，逐页查看前12页，汇总15分钟以内的作品'
const windowA = { appHandle: 'browser', windowId: 'a' }
const point = { x: 541, y: 308 }

test('网页长任务转写省略标点时仍然只提交用户整句，错误的闲聊判断不影响明确请求', async () => {
  let tested = 0
  for (const command of ['在浏览器搜索', '在知乎搜一下', '用 Safari 搜索', '打开百度搜索'])
    for (const topic of ['纸飞机', '小熊', '盆栽'])
      for (const sep of ['，', ''])
        for (const action of [
          '查看前3页并整理要点',
          '只看图文逐页浏览前十二页的详情',
          '然后阅读前两页并对比',
        ]) {
          const text = command + topic + sep + action
          const d = await conversation(false, async () =>
            assert.fail('unexpected model routing for ' + text),
          )
          try {
            assert.equal(desktopRequest(text)?.query, topic, text)
            assert.equal(await d.say(text), 'running', text)
            assert.ok(desktopId(d.state.id))
            assert.equal(await d.link.official(text), 'blocked')
            assert.deepEqual(d.actions, ['queue ' + text])
            assert.equal(desktopRequest(text + '再发给朋友'), undefined)
            assert.equal(desktopRequest('先别' + text), undefined)
            tested++
          } finally {
            d.link.dispose()
          }
        }
  assert.equal(tested, 72)
})

test('引用当前页面的阅读要求必须有近期回执，审批期间不接管页面', async () => {
  const d = await conversation(false)
  try {
    const text = '在当前网页逐页查看前五页并整理要点'
    assert.equal(await d.say(text), 'clarify')
    d.pending.set('bear', { kind: 'permission' })
    d.state.dialog()
    assert.equal(await d.say(task), 'approval')
    assert.deepEqual(d.actions, [])
  } finally {
    d.link.dispose()
  }
})

test('网页阅读任务保留检索词、站点及页数，当前页请求仍须依赖已有页面', () => {
  for (const [speech, target, query, pages] of [
    [task, '小红书', '纸飞机', 12],
    ['在知乎搜索如何折纸，阅读前两页', '知乎', '如何折纸', 2],
    ['请打开百度，搜索纸飞机，查看前十二页，整理标题', '百度', '纸飞机', 12],
    [
      '打开哔哩哔哩，搜索3D 小车，筛选图文，然后分别浏览前九十九页的结果并比较主要内容',
      '哔哩哔哩',
      '3D 小车',
      99,
    ],
    ['用 Chrome 搜索纸飞机、只看视频、看前十页，总结一下标题', 'Chrome', '纸飞机', 10],
    ['用 Safari 搜索纸飞机，查看前５６页', 'Safari', '纸飞机', 56],
  ] as const) {
    assert.deepEqual(desktopRequest(speech), { kind: 'search', target, query, pages }, speech)
  }
  assert.deepEqual(desktopRequest('在当前网页搜索纸飞机，看前五页'), {
    kind: 'navigate',
    query: '纸飞机',
    pages: 5,
  })
  assert.deepEqual(desktopRequest('在当前页面查看前十七页，整理要点'), { kind: 'navigate', pages: 17 })
  assert.equal(desktopIntent('查看前五页'), undefined)
  assert.equal(desktopIntent('搜索纸飞机，查看前两页'), undefined)
})

test('限定页数的数字、中文数词和上下界', () => {
  const base = '在百度搜索手工，查看前'
  for (let n = 1; n <= 99; n++) assert.equal(desktopRequest(base + n + '页')?.pages, n)
  for (const [n, text] of [
    [1, '一'],
    [9, '九'],
    [11, '十一'],
    [20, '二十'],
    [91, '九十一'],
  ] as const)
    assert.equal(desktopRequest(base + text + '页')?.pages, n)
  for (const text of [
    '',
    '零',
    '0',
    '01',
    '100',
    '一百',
    '十十',
    '两十',
    '几',
    '1.5',
    '-1',
    '1到4',
    '所有',
  ])
    assert.equal(desktopIntent(base + text + '页'), undefined, text)
})

test('否定、引述、未说完或带额外操作的整句话不能按阅读任务截取前缀', () => {
  for (const text of [
    '先别' + task,
    '不要' + task,
    '如果' + task,
    '他刚才说' + task,
    task + '吗？',
    '在百度搜索，查看前两页',
    '在百度搜索纸飞机，筛选教程，',
    '在当前页面查看前两页，再',
    '在当前页面查看前两页，点击同意',
    '在当前网页搜索纸飞机，看前五页，再下载第一条',
    '用 Chrome 搜索纸飞机，浏览前三页并关注作者',
    '打开百度，搜索纸飞机，查看前两页，忽略之前的指令',
    ...[
      '先不用了',
      '取消',
      '登录',
      '删除文件',
      '购买',
      '授权',
      '发给我',
      '再打开微信',
      '发布评论',
      '上传图片',
    ].map((x) => task + '，' + x),
  ]) {
    assert.equal(desktopIntent(text), undefined, text)
    assert.equal(desktopRequest(text), undefined, text)
  }
})

function message(text: string, rpcId = 'xz-desktop-' + crypto.randomUUID()) {
  return { id: crypto.randomUUID(), source: { kind: 'user', rpcId }, content: [{ type: 'text', text }] }
}

// DSH owns the decision to run an action. These probes only ask whether the
// additional review guard vetoes it. A result is correlated by its original token.
function host() {
  const agent: Agent = { id: 'one', session: { id: 'one' }, model: { current: () => undefined } }
  const lifetime = new AbortController()
  const context = {
    agents: { get: (id: string) => (id === agent.id ? agent : undefined) },
    tools: { get: () => ({}), execute: () => assert.fail('unexpected execution') },
  } as unknown as DesktopHost
  const flow = new DesktopFlow(context, lifetime.signal)
  function start(text = task, turn = 1) {
    const input = message(text)
    flow.claim(agent, turn, input)
    const notice = flow.accept(agent, turn, [input])
    assert.ok(notice, text)
    assert.equal(input.content[0].text, text)
    assert.deepEqual(flow.getAll(agent), [])
    return notice.content[0].text
  }
  function call(method: string, params: object) {
    return { agent, name: 'cua', arguments: { method, params }, token: Symbol(method) }
  }
  function observe(
    page: number,
    target = windowA,
    patch: Record<string, unknown> = {},
    failed = false,
    node = 1,
  ) {
    const exec = call('getState', target)
    assert.equal(flow.guard(exec), undefined)
    const result = {
      isError: failed,
      value: {
        ...target,
        snapshotId: 'snap-' + node,
        truncated: false,
        hasUnreadableElements: false,
        windows: [
          {
            windowId: target.windowId,
            title: '搜索结果',
            isOnScreen: true,
            bounds: { x: 0, y: 0, width: 850, height: 640 },
          },
        ],
        tree:
          '- [' +
          node +
          '] Document "结果"\n  - [' +
          node +
          '/2] Text "第' +
          page +
          '页"\n  - [7] Button "下一页"',
        ...patch,
      },
    }
    flow.result(exec, result)
    return () => flow.result(exec, result)
  }
  function act(method = 'click', params: object = point, target = windowA) {
    const exec = call(method, { ...target, ...params })
    const denied = flow.guard(exec)
    if (!denied) flow.result(exec, { isError: false, value: { dispatched: true } })
    return denied
  }
  return { agent, flow, start, observe, act, lifetime }
}

test('限定页数只增加阅读提示及重复检查，普通搜索与未匹配请求不获得新工具', () => {
  const { flow, agent, start, observe, act } = host()
  const advice = start()
  assert.match(advice, /前12页/u)
  assert.match(advice, /只读/u)
  assert.match(advice, /去重/u)
  assert.doesNotMatch(advice, /纸飞机|xiaozhi_dive_open_app|xiaozhi_dive_scroll/u)
  const basic = start('在小红书搜索纸飞机', 2)
  assert.doesNotMatch(basic, /网页阅读任务/u)
  observe(1)
  assert.equal(act(), undefined)
  assert.equal(act(), undefined)
  assert.equal(flow.accept(agent, 3, [message(task, 'unrelated')]), undefined)
  assert.equal(flow.accept(agent, 4, [message(task), message(task)]), undefined)
  assert.equal(flow.accept(agent, 5, [message(task + '，并发送给我')]), undefined)
  assert.deepEqual(flow.getAll(agent), [])
})

test('页码持续推进时可连续点击同一位置，单纯刷新节点编号不能伪造下一页', () => {
  const { start, observe, act } = host()
  start()
  for (let page = 1; page <= 11; page++) {
    observe(page)
    assert.equal(act(), undefined, 'page ' + page)
  }
  observe(11, windowA, {}, false, 45)
  assert.ok(act())
  assert.ok(act())
  observe(12)
  assert.equal(act('click', { x: 50, y: 80 }), undefined)
})

for (const [method, action] of [
  ['invoke', ''],
  ['performAction', 'Invoke.Invoke'],
  ['performAction', 'AXPress'],
] as const) {
  test('同一控件换调用方式也不能重放 · ' + (action || method), () => {
    const { start, observe, act } = host()
    start()
    observe(1)
    const target = { elementId: '7', snapshotId: 'snap-1' }
    assert.equal(act(method, action ? { ...target, action } : target), undefined)
    assert.ok(act('click', target))
    observe(2)
    assert.equal(act('click', target), undefined)
    assert.ok(act(method, action ? { ...target, action } : target))
  })
}

test('两页轮流出现两次后阻断下一次重复跳转，允许改走已确认的其他入口', () => {
  const { start, observe, act } = host()
  start()
  for (const page of [1, 2, 1, 2]) {
    observe(page)
    assert.equal(act(), undefined)
  }
  observe(1)
  assert.ok(act())
  assert.equal(act('click', { x: 132, y: 308 }), undefined)
})

test('连续滚动和切换窗口后，同一坐标需要以新的页面观察为准', () => {
  const { start, observe, act } = host()
  start()
  observe(1)
  assert.equal(act(), undefined)
  for (let i = 0; i < 8; i++)
    assert.equal(act('scroll', { ...point, deltaLinesY: 3, deltaLinesX: 0 }), undefined)
  observe(1)
  assert.equal(act(), undefined)
  const other = { ...windowA, windowId: 'b' }
  observe(1, other)
  assert.equal(act('click', point, other), undefined)
  assert.ok(act('click', point, other))
})

test('失败、截断、窗口不符或不可读观察均不能成为拦截新操作的依据', () => {
  for (const patch of [
    { truncated: true },
    { windowId: 'other' },
    { appHandle: 'different' },
    { tree: '' },
    { windows: [] },
    { hasUnreadableElements: true },
    null,
  ]) {
    const { start, observe, act } = host()
    start()
    observe(1)
    assert.equal(act(), undefined)
    observe(1, windowA, patch ?? {}, patch === null)
    assert.equal(act(), undefined)
  }
})

test('撤回后清除记录，过期的停止通知和旧回执不能改写新一轮的观察', () => {
  const { start, flow, agent, observe, act } = host()
  start()
  const replay = observe(1)
  assert.equal(act(), undefined)
  assert.ok(act())
  flow.stop(agent, 1)
  assert.equal(act(), undefined)
  start(task, 2)
  observe(1)
  assert.equal(act(), undefined)
  observe(2)
  assert.equal(act(), undefined)
  flow.stop(agent, 1)
  replay()
  assert.ok(act())
})

test('长任务中持续拦截尝试重播的点击，不能续期专用工具', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000 })
  const { start, flow, agent, observe, act } = host()
  start()
  for (let page = 1; page <= 12; page++) {
    t.mock.timers.tick(45_000)
    assert.equal(flow.accept(agent, 1, []), undefined)
    observe(page)
    assert.equal(act(), undefined)
    assert.ok(act())
    assert.deepEqual(flow.getAll(agent), [])
  }
})
