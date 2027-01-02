// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { desktopRequest, desktopId, pendingSearch } from '../src/dsh/desktop-request.ts'
import { openTool, openVerified } from '../src/dsh/desktop-plan.ts'
import { contextWindow } from '../src/dsh/intent-router.ts'
import { executionScope } from '../src/dsh/execution-scope.ts'
import { recallQuery } from '../src/tasks/dsh/recall.ts'
import { CallTurn } from '../src/tasks/device/call-turn.ts'
import { conversation, prompt } from './conversation-fixture.ts'

const calculation = '在计算器上算57乘57等于多少？'
const next = '再算一下57乘57'
const open = '我需要你打开计算器,电脑的计算器'

async function fixture(t: TestContext) {
  const inputs: string[] = []
  const d = await conversation(false, async (_, input) => {
    inputs.push(JSON.stringify(input))
    return 'chat'
  })
  t.after(() => d.link.dispose())
  async function submit(text: string, expected = text, mode = 'queue') {
    const count = d.actions.length
    const sent = await d.say(text)
    assert.equal(sent, 'running', text)
    assert.equal(d.actions[count], mode + ' ' + expected)
    assert.ok(desktopId(d.state.id))
    for (const name of ['dsh_steer', 'dsh_chat'] as const)
      assert.equal(await d.link.report({ name, value: '替换为别的内容' }, text, sent), 'running')
    assert.equal(d.actions.length, count + 1)
    if (!d.state.running) {
      d.state.running = true
      d.append('turn/start', {})
    }
    d.append('user/message', prompt(expected, d.state.id))
  }
  function observe(appName: string, failed = false, focused = true, matching = true) {
    const params = { appHandle: 'app', windowId: 'active' }
    d.append('tool/call', { name: 'cua_run_code', step: 2, callId: 'outer' })
    const state = {
      ...params,
      focusedWindowId: focused ? params.windowId : 'unrelated',
      windows: [{ windowId: 'active', appName, isOnScreen: true, title: 'private-window-title' }],
    }
    d.append('tool/ptc-dispatch', {
      rootCallId: matching ? 'outer' : 'other',
      parentCallId: matching ? 'outer' : 'other',
      name: 'cua',
      arguments: { method: 'getState', params },
      content: [{ type: 'text', text: JSON.stringify(state) }],
      isError: false,
    })
    d.append('tool/result', { step: 2, message: { toolCallId: 'outer', isError: failed } })
  }
  function visible(text: string) {
    d.append('tool/call', { name: openTool, callId: 'open' })
    d.append('tool/result', {
      message: { toolCallId: 'open', isError: false, content: [{ type: 'text', text }] },
    })
  }
  return { ...d, inputs, submit, observe, visible }
}

test('指定应用求值是完整操作，独立口算、否定、提问、敏感或复合内容不走快捷路径', () => {
  for (const speech of [
    calculation,
    '好,在计算器上给我算57乘57等于多少',
    '在电脑上算57乘57等于多少？',
    '用电脑算一下三加四',
    '用系统计算器算一下五十七乘以五十七',
    '在电脑的计算器上，算 3.5 × 4 是多少？',
    '请用Calculator算9减去2',
    '用计算器算18除以3',
  ]) {
    assert.equal(desktopRequest(speech)?.action, 'calculate', speech)
    assert.equal(executionScope(speech), 'computer', speech)
  }
  for (const text of [
    '怎么算57乘57',
    '如果用计算器算1加2',
    '在计算器上算57乘57吗？',
    '你自己算57乘57',
    '57乘57等于多少？',
    '不要用计算器算1加2',
    '用计算器算1加2，然后发给我',
    '打开计算器，电脑的记事本',
    '在计算器上算123456加1',
    '在计算器上算验证码1加2',
    '在计算器上输入命令',
    '用计算器算1加2，算了',
  ]) {
    assert.equal(desktopRequest(text), undefined, text)
  }
})

test('已核实的应用连续三轮只提交一次，数字追问沿用窗口，正在执行时插话', async (t) => {
  const d = await fixture(t)
  await d.submit(open)
  d.observe('计算器')
  d.assistant('窗口显示 2。')
  d.finish()
  await d.submit(calculation)
  d.observe('Calculator')
  await d.submit(next, '在刚才的计算器里' + next, 'steer')
  d.observe('Calculator.exe')
  d.finish()
  await d.submit('三加四等于几？', '在刚才的计算器里三加四等于几?')
  assert.deepEqual(d.inputs, [])
})

test('独立点名计算器无需依赖上轮，普通口算默认给小智', async (t) => {
  const d = await fixture(t)
  for (const text of [next, '57乘57等于多少？', '帮我播放一首歌曲']) {
    await d.say(text)
    assert.equal(d.actions.length, 0)
  }
  await d.submit(calculation)
})

for (const [name, native, action] of [
  ['记事本', 'Notepad.exe', '写一句你好'],
  ['文本编辑', 'TextEdit', '输入欢迎光临'],
  ['备忘录', 'Notes', '写下周一开会'],
  ['Excel', 'Microsoft Excel', '把第一列求和'],
  ['Numbers', 'Numbers', '对A列求平均值'],
])
  test('应用后续操作绑定同一目标 · ' + name, async (t) => {
    const d = await fixture(t)
    await d.submit('打开' + name)
    d.observe(native)
    d.finish()
    await d.submit(action, '在刚才的' + name + '里' + action)
    assert.deepEqual(d.inputs, [])
  })

for (const kind of [
  'wrong',
  'other-call',
  'background',
  'failed',
  'fake',
  'unfinished',
  'reset',
  'external',
  'expired',
  'fake-open',
  'superseded',
  'approval',
]) {
  test('拒绝失效的应用上下文 · ' + kind, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 100 })
    const d = await fixture(t)
    await d.submit('打开计算器')
    if (kind === 'fake') d.assistant('已核实计算器窗口可见。')
    else if (kind === 'fake-open') d.visible('看起来有计算器。')
    else if (kind === 'unfinished') d.append('tool/call', { name: 'cua_run_code', callId: 'pending' })
    else
      d.observe(
        kind === 'wrong' ? 'Notes' : 'Calculator',
        kind === 'failed',
        kind !== 'background',
        kind !== 'other-call',
      )
    if (kind === 'superseded') d.observe('Notes')
    d.finish()
    if (kind === 'reset') d.link.revokeVoice()
    if (kind === 'external') d.append('user/message', prompt('另一项任务'))
    if (kind === 'expired') t.mock.timers.tick(contextWindow + 1)
    if (kind === 'approval') d.pending.set('approval', { kind: 'permission' })
    await d.say(next)
    assert.equal(d.actions.length, 1)
  })
}

test('本地打开工具也须核验回执，不能把日常请求、口算要求或其他应用操作当成输入', async (t) => {
  const d = await fixture(t)
  await d.submit('打开计算器')
  d.visible(openVerified)
  d.finish()
  await d.submit(next, '在刚才的计算器里' + next)
  d.observe('Calculator')
  d.finish()
  for (const text of [
    '今天天气怎么样',
    '帮我播放一首歌曲',
    '直接告诉我57乘57',
    '你自己算1加2',
    '不要操作计算器，算3乘3',
    '写一句你好',
    '输入我的密码',
    '帮我把第一列求和',
  ]) {
    await d.say(text)
    assert.equal(d.actions.length, 2, text)
  }
  assert.equal(await d.say(next), 'chatOnly')
  assert.equal(d.actions.length, 2)
  assert.ok(d.inputs.every((s) => !s.includes('private-window-title')))
})

test('已核实站点内搜索、同音确认和播放结果共享站点，不能凭空选中第一条', async (t) => {
  const d = await fixture(t)
  assert.equal(desktopRequest('播放第一个'), undefined)
  await d.submit('打开抖音')
  d.observe('Chrome')
  d.finish()
  assert.equal(await d.say('搜索AI短句'), 'searchTerm')
  assert.equal(d.actions.length, 1)
  await d.submit('视频', '在刚才的抖音网页搜索AI短剧')
  d.observe('Chrome')
  d.observe('Chrome')
  d.finish()
  await d.submit('播放第一个')
  assert.equal(desktopRequest('播放第一条视频', true)?.play, true)
  assert.deepEqual(d.inputs, [])
})

test('噪声前缀只触发同音词澄清，否定、引语、其他指令或敏感内容不生成提案', async (t) => {
  const d = await fixture(t)
  const noisy = '前缀识别杂音,疏于简述帮我打开那个网页抖音,搜索AI短句'
  assert.equal(await d.say(noisy), 'searchTerm')
  assert.deepEqual(d.actions, [])
  await d.submit('视频', '打开抖音，搜索AI短剧')
  for (const prefix of [
    '先别',
    '不要',
    '我没让你',
    '他说',
    '比如',
    '怎么',
    '打开百度然后',
    '验证码123456',
  ]) {
    assert.equal(pendingSearch(prefix + '帮我打开那个网页抖音,搜索AI短句'), undefined, prefix)
  }
})

test('带有发错任务说明的当前状态查询不新增历史问答', () => {
  assert.equal(recallQuery('你退一下吧，当前的任务什么状态？刚才好像这个任务发错了。'), 'status')
  assert.equal(recallQuery('别读当前任务什么状态'), undefined)
})

test('本轮未提交或已受理时不播放臆测的失败，保留普通回复', async () => {
  for (const result of ['chatOnly', 'running'] as const) {
    const played: string[] = []
    const turn = new CallTurn({
      live: () => true,
      waitForDecision: true,
      caption() {},
      interrupted() {},
      heard: async () => result,
      report: () => result,
      reply: async () => true,
      deniedClaim: () => played.push('blocked'),
    })
    turn.caption(calculation)
    turn.finish()
    turn.tool(1, { name: 'dsh_steer', value: calculation })
    await turn.drain()
    turn.deviceCaption('请说一下要用哪个应用。', () => played.push('normal'))
    turn.deviceCaption(result === 'running' ? '电脑那边提交不过去' : '看起来计算器那边有点问题，不过', () =>
      played.push('false'),
    )
    turn.playback(() => played.push('audio'))
    assert.deepEqual(played, ['normal', 'blocked'])
    turn.close()
  }
})
