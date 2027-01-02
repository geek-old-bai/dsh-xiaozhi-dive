// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { contextWindow } from '../src/dsh/intent-router.ts'
import { desktopId } from '../src/dsh/desktop-request.ts'
import { batchTool } from '../src/dsh/desktop-plan.ts'
import { siteReply } from '../src/dsh/batch-receipt.ts'
import { lastTurn } from '../src/dsh/last-turn.ts'
import { conversation, prompt } from './conversation-fixture.ts'

const route = { name: 'dsh_route', value: '' } as const
const status = { name: 'dsh_status', value: '' } as const
const read = { name: 'dsh_result', value: '' } as const
const injected = { name: 'dsh_chat', value: '打开另一个应用' } as const

// One live binding for the entire sequence. Provide only DSH event shapes,
// including a separate RPC acknowledgement and the later native tool receipt.
async function desktop(t: TestContext) {
  const classified: string[] = []
  const session = await conversation(false, async (_, input) => {
    classified.push(input.speech)
    return 'chat'
  })
  const { link, actions, say, state, append, assistant, finish } = session
  t.after(() => link.dispose())
  const ids = new Set<string>()
  const expected: string[] = []
  async function submit(speech: string, mode = 'queue', speaking = false) {
    const result = await (speaking ? link.official(speech) : say(speech))
    assert.equal(result, 'running', speech)
    const id = state.id
    assert.ok(desktopId(id), speech)
    assert.ok(!ids.has(id))
    ids.add(id)
    expected.push(mode + ' ' + speech)
    assert.deepEqual(actions, expected)
    assert.equal(await link.report(route, speech, result), result)
    await link.report(injected, speech, result)
    assert.equal(await link.official(speech), 'blocked')
    assert.deepEqual(actions, expected)
    return (turn?: number) => {
      if (!state.running) {
        state.running = true
        append('turn/start', turn === undefined ? {} : { turn })
      }
      const input = prompt(speech, id)
      append('user/message', turn === undefined ? input : { ...input, turn, step: 1 })
      assert.equal(link.status, 'running')
    }
  }
  function call(name = 'cua_run_code') {
    const callId = crypto.randomUUID()
    append('tool/call', { name, callId })
    return (failed = false) => append('tool/result', { message: { toolCallId: callId, isError: failed } })
  }
  async function run(speech: string, text: string, tool?: string) {
    const accept = await submit(speech)
    accept()
    call(tool)()
    assistant(text)
    finish()
    assert.equal(link.status, 'complete', speech)
  }
  async function noWrite(speech: string, outcome: 'clarify' | 'approval' | 'stopped') {
    const result = await say(speech)
    assert.equal(result, outcome, speech)
    await link.report(injected, speech, result)
    assert.deepEqual(actions, expected)
  }
  async function result(summary: string) {
    const speech = '刚才的任务结果是什么'
    const outcome = await say(speech)
    assert.equal(outcome, 'complete')
    const report = await link.report(read, speech, outcome)
    assert.ok(typeof report === 'object' && report.summary.includes(summary), JSON.stringify(report))
    assert.equal(await link.report(read, speech, outcome), 'blocked')
    assert.deepEqual(actions, expected)
  }
  return { ...session, submit, run, call, noWrite, result, classified }
}

const search = '在小红书搜索纸飞机'

for (const text of [
  '打开第一个',
  '打开第一条',
  '打开第二个',
  '小智，帮我打开第一个',
  '点开第十项',
  '点下一页',
  '再翻一页',
  '下一页',
  '帮我点下一页',
]) {
  test('接着搜索口令操作只送达当前会话一次 · ' + text, async (t) => {
    const d = await desktop(t)
    await d.run(search, '已看到纸飞机的搜索结果。')
    await d.run(text, '已重新核对结果区域。')
    assert.deepEqual(d.actions, ['queue ' + search, 'queue ' + text])
    assert.deepEqual(d.classified, [])
  })
}

test('搜索后翻页保留序号上下文，打开详情后清除，模糊指代单独澄清', async (t) => {
  const d = await desktop(t)
  await d.run(search, '搜索结果可见。')
  await d.noWrite('点一下右边那个', 'clarify')
  await d.noWrite('回到上一个', 'clarify')
  await d.run('点下一页', '已翻页。')
  await d.run('打开第一个', '已打开详情。')
  await d.say('打开第二个')
  assert.equal(d.actions.length, 3)
  await d.run('打开小红书，搜索纸飞机，点开第一个结果', '详情可见。')
  assert.equal(d.actions.length, 4)
})

test('过期、解除关联和没有搜索内容的网页不会把作品序号当成点击', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const d = await desktop(t)
  await d.run(search, '搜索结果可见。')
  d.link.begin()
  t.mock.timers.tick(contextWindow)
  assert.equal(await d.link.official('打开第一个'), 'clarify')
  await d.run(search, '搜索结果可见。')
  d.link.revokeVoice()
  await d.say('打开第一个')
  await d.run('打开百度', '首页可见。')
  await d.say('打开第一个')
  assert.equal(d.actions.length, 3)
})

test('搜索与附件同时出现时先询问，明确说搜索结果才发网页请求', async (t) => {
  const d = await desktop(t)
  const accept = await d.submit(search)
  accept()
  d.call()()
  d.append('deliverables/presented', { files: [{ path: 'kite.svg' }] })
  d.assistant('已整理结果。')
  d.finish()
  await d.noWrite('打开第一个', 'clarify')
  await d.run('打开第一条搜索结果', '详情可见。')
})

for (const status of [
  'results',
  'navigated',
  'ambiguous',
  'blocked',
  'changed',
  'pending',
  'unverified',
  'unsupported',
]) {
  test('批量操作现场状态与历史回执一致 · ' + status, async (t) => {
    const d = await desktop(t)
    const accept = await d.submit(search)
    accept()
    const marker = [{ type: 'text', text: 'XZSITE_' + status + '_END' }]
    const reply = siteReply(marker, {
      browser: 'auto',
      site: 'xiaohongshu',
      url: 'https://www.xiaohongshu.com/',
      query: '纸飞机',
    })!
    const callId = 'batch-target'
    d.append('tool/call', { name: batchTool, callId })
    d.append('tool/result', {
      message: { toolCallId: callId, isError: false, content: [{ type: 'text', text: reply.text }] },
    })
    if (status === 'unsupported') d.call()()
    d.assistant(reply.text)
    d.finish()
    const success = status === 'results' || status === 'unsupported'
    assert.equal(d.link.status, success ? 'complete' : 'failed')
    assert.equal(lastTurn(d.entries, true).outcome, d.link.status)
    if (success) await d.run('打开第一条', '已核对详情。')
    else {
      await d.noWrite('点下一页', 'clarify')
      await d.noWrite('打开第一个', 'clarify')
      assert.equal(await d.link.submitText('打开第一个'), 'clarify')
      assert.deepEqual(d.actions, ['queue ' + search])
    }
  })
}

// The normal fixtures exercise older snapshots without turn/step. Here use
// DSH's numbered frames. The same call ID is deliberate: an old receipt
// must neither complete a new request nor consume its pending observation.
async function numbered(t: TestContext) {
  const d = await desktop(t)
  const callId = 'same-id'
  const call = (turn: number, step = 1) =>
    d.append('tool/call', { turn, step, name: 'cua_run_code', callId, arguments: '{}' })
  const reply = (turn: number, step = 1) =>
    d.append('tool/result', { turn, step, message: { toolCallId: callId, isError: false } })
  const finish = (turn: number, kind = 'completed') => {
    d.state.running = false
    d.append('turn/end', { turn, reason: { kind } })
  }
  const open = async (turn: number, speech: string) => {
    const start = await d.submit(speech)
    start(turn)
  }
  await open(1, '打开小红书')
  call(1)
  reply(1)
  return { d, call, reply, finish, open }
}

for (const kind of ['max-tokens', 'interrupted', 'forked', 'custom-end']) {
  test('非正常结束不能沿用本轮已有的网页回执 · ' + kind, async (t) => {
    const { d, finish } = await numbered(t)
    finish(1, kind)
    assert.notEqual(d.link.status, 'running')
    assert.notEqual(d.link.status, 'complete')
    await d.noWrite('点击下一页', 'clarify')
    await d.run('打开知乎', '首页已显示。')
    await d.run('点击下一页', '已翻到下一页。')
  })
}

for (const kind of ['completed', 'aborted']) {
  test('前一轮迟到的结束事件不会关闭本轮工具流 · ' + kind, async (t) => {
    const { d, call, reply, finish, open } = await numbered(t)
    finish(1)
    await open(2, '打开百度')
    call(2)
    d.append('turn/end', { turn: 1, reason: { kind } })
    reply(2)
    finish(2)
    assert.equal(d.link.status, 'complete')
    assert.equal(lastTurn(d.entries).computer, 'verified')
    await d.run('点击下一页', '已翻到下一页。')
  })
}

for (const mismatch of ['previous pair', 'previous call', 'previous result', 'wrong step']) {
  test('当前网页缺少配对回执时不能借用同 ID 的其他调用 · ' + mismatch, async (t) => {
    const { d, call, reply, finish, open } = await numbered(t)
    finish(1)
    await open(2, '打开百度')
    call(mismatch === 'previous pair' || mismatch === 'previous call' ? 1 : 2)
    reply(
      mismatch === 'previous pair' || mismatch === 'previous result' ? 1 : 2,
      mismatch === 'wrong step' ? 2 : 1,
    )
    finish(2)
    assert.notEqual(d.link.status, 'complete')
    assert.equal(lastTurn(d.entries).computer, 'missing')
    await d.noWrite('点击下一页', 'clarify')
    await d.run('打开知乎', '首页已显示。')
    await d.run('点击下一页', '已翻到下一页。')
  })
}

test('旧轮次和错步骤的同 ID 结果不会消耗随后到达的正确回执', async (t) => {
  const { d, call, reply, finish, open } = await numbered(t)
  finish(1)
  await open(2, '打开百度')
  call(2, 2)
  reply(1, 2)
  reply(2, 1)
  await d.noWrite('点击下一页', 'clarify')
  reply(2, 2)
  finish(2)
  assert.equal(d.link.status, 'complete')
  assert.equal(lastTurn(d.entries).computer, 'verified')
  await d.run('点击下一页', '已翻到下一页。')
})

for (const [open, search, first, scroll, back] of [
  ['帮我打开小红书', '在当前页面搜索纸飞机', '点击第一条搜索结果', '向下滚动一页', '返回上一页'],
  ['用 Safari 打开知乎', '在当前网页搜索小熊', '打开第二个搜索结果', '继续往下翻一页', '返回上一页'],
  ['用 Chrome 打开百度', '在当前页面搜一下天气', '点开第三条搜索结果', '下滑一屏', '返回上一页'],
]) {
  test('同一通话连续操作、查状态、打断和复核最终结果 · ' + open, async (t) => {
    const d = await desktop(t)
    await d.run(open, '首页已显示。')
    await d.run(search, '搜索结果已显示。', 'cua')
    const query = '获取 DSH 任务状态'
    const outcome = await d.say(query)
    assert.equal(outcome, 'complete')
    const receipt = await d.link.report(status, query, outcome)
    assert.ok(typeof receipt === 'object' && receipt.summary.includes('搜索结果已显示'))
    assert.equal(await d.link.report(status, query, outcome), 'blocked')
    await d.run(first, '文章页面已显示。')
    await d.noWrite('打断', 'stopped')
    await d.run(scroll, '页面已下移。', open.includes('Safari') ? 'cua_run_code' : 'xiaozhi_dive_scroll')
    await d.result('页面已下移')
    await d.run(back, '已回到搜索结果页。')
    await d.result('已回到搜索结果页')
    assert.equal(d.actions.length, 5)
    assert.deepEqual(d.classified, [])
  })
}

test('长通话持续操作五个站点，每轮只写一次，打断与复查不会清除网页任务', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const d = await desktop(t)
  for (const [site, topic] of [
    ['知乎', '纸飞机'],
    ['小红书', '小熊'],
    ['百度', '天气'],
    ['哔哩哔哩', '水彩画'],
    ['微博', '旅行'],
  ]) {
    await d.run('打开' + site, '首页已显示。')
    await d.run('在当前页面搜索' + topic, '搜索结果已显示。')
    // Reuse the same utterances across separate fresh turns. Deduplication
    // must only apply to repeated captions in the same microphone turn.
    for (const ordinal of ['一', '二', '三']) {
      t.mock.timers.tick(40_000)
      await d.run('打开第' + ordinal + '条搜索结果', '文章已显示。')
      await d.noWrite('打断', 'stopped')
      await d.run('向下滚动一屏', '已下移一屏。')
      await d.run('返回上一页', topic + '结果页已恢复。')
      await d.result(topic + '结果页已恢复')
    }
  }
  assert.equal(d.actions.length, 55)
  assert.deepEqual(d.classified, [])
})

test('同一轮两次观察均返回后可以插话继续，授权期间和回执未齐时不得操作', async (t) => {
  const d = await desktop(t)
  const start = await d.submit('打开小红书')
  start()
  const observed = d.call('cua')
  const operated = d.call()
  d.pending.set('bear', { kind: 'permission' })
  d.state.dialog()
  await d.noWrite('点击下一页', 'approval')
  d.pending.clear()
  d.state.dialog()
  operated()
  await d.noWrite('点击下一页', 'clarify')
  observed()
  await d.noWrite('停一下', 'stopped')
  assert.equal(d.link.status, 'running')
  const resume = await d.submit('点击下一页', 'steer')
  resume()
  d.call()()
  d.assistant('已翻至下一页。')
  d.finish()
  await d.result('已翻至下一页')
  assert.deepEqual(d.actions, ['queue 打开小红书', 'steer 点击下一页'])
})

for (const scenario of ['expired', 'app', 'failed', 'late', 'external', 'unlink', 'cancel']) {
  test('网页失效、应用切换、任务失败或外部输入后须重新指定目标 · ' + scenario, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1000 })
    const d = await desktop(t)
    await d.run('打开知乎', '首页已显示。')
    await d.run('在当前页面搜索绘画', '绘画结果已显示。')
    if (scenario === 'expired') t.mock.timers.tick(contextWindow)
    if (scenario === 'app') await d.run('打开计算器', '计算器可见。', 'xiaozhi_dive_open_app')
    if (scenario === 'external') d.append('user/message', prompt('处理另一件事'))
    if (scenario === 'unlink') d.link.revokeVoice()
    if (['failed', 'late', 'cancel'].includes(scenario)) {
      const accept = await d.submit('点击下一页')
      accept()
      const done = d.call()
      if (scenario === 'cancel') {
        d.state.running = false
        d.append('turn/end', { reason: { kind: 'aborted' } })
        done()
      } else {
        if (scenario === 'failed') done(true)
        d.finish()
        assert.equal(d.link.status, scenario === 'failed' ? 'failed' : 'unavailable')
        if (scenario === 'late') done()
      }
    }
    await d.noWrite('打开第一条搜索结果', 'clarify')
    await d.run('打开百度', '搜索页已显示。')
    await d.run('往下滚动', '页面已下移。')
  })
}

test('前一轮已打开网页，下一句录音期间恰好正常结束，仍可在已核实的页面继续', async (t) => {
  const d = await desktop(t)
  const start = await d.submit('打开百度')
  start()
  d.call()()
  d.assistant('首页已显示。')
  d.link.begin()
  d.finish()
  const accept = await d.submit('在当前页面搜索纸飞机', 'queue', true)
  accept()
  d.call()()
  d.assistant('纸飞机搜索结果已显示。')
  d.finish()
  await d.result('纸飞机搜索结果已显示')
})

test('录音跨越另一条已排队页面的认领和完成，不能把旧页指令送到新页', async (t) => {
  const d = await desktop(t)
  await d.run('打开知乎', '首页已显示。')
  const start = await d.submit('打开百度')
  d.link.begin()
  start()
  d.call()()
  d.finish()
  const stale = '打开第一条搜索结果'
  assert.equal(await d.link.official(stale), 'clarify')
  assert.equal(d.actions.length, 2)
  await d.run('在当前页面搜索小熊', '搜索结果已显示。')
})

test('录音开始时尚未取得页面回执，转写到达前才完成的观察不能补发旧指令', async (t) => {
  const d = await desktop(t)
  const start = await d.submit('打开百度')
  start()
  const observed = d.call()
  d.link.begin()
  observed()
  d.finish()
  const text = '点击下一页'
  const result = await d.link.official(text)
  assert.equal(result, 'clarify')
  await d.link.report(injected, text, result)
  assert.deepEqual(d.actions, ['queue 打开百度'])
  await d.run(text, '已翻到下一页。')
})

for (const replay of ['delayed result', 'repeated pair']) {
  test('已结束的页面不能通过旧回执延长九十秒有效期 · ' + replay, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1000 })
    const d = await desktop(t)
    const start = await d.submit('打开小红书')
    start()
    const call = { name: 'cua_run_code', callId: 'old-page' }
    const receipt = { message: { toolCallId: call.callId, isError: false } }
    d.append('tool/call', call)
    d.append('tool/result', receipt)
    d.assistant('首页已显示。')
    t.mock.timers.tick(contextWindow - 1000)
    d.finish()
    if (replay === 'repeated pair') d.append('tool/call', call)
    d.append('tool/result', receipt)
    d.link.begin()
    t.mock.timers.tick(1000)
    assert.equal(await d.link.official('点击下一页'), 'clarify')
    assert.deepEqual(d.actions, ['queue 打开小红书'])
    await d.run('打开知乎', '首页已显示。')
    await d.run('点击下一页', '已翻到下一页。')
  })
}

test('解除关联后原请求才开始运行，迟到的页面回执不能授权下一次通话', async (t) => {
  const d = await desktop(t)
  const start = await d.submit('打开百度')
  d.link.revokeVoice()
  start()
  d.call()()
  d.finish()
  await d.noWrite('点击下一页', 'clarify')
  await d.run('打开小红书', '首页已显示。')
  await d.run('点击下一页', '已翻到下一页。')
})

test('多次解除关联后，待认领队列仍按原顺序完成，每次重连都须重新确认网页', async (t) => {
  const d = await desktop(t)
  const first = await d.submit('打开百度')
  const second = await d.submit('打开知乎')
  d.link.revokeVoice()
  first()
  d.call()()
  d.finish()
  await d.noWrite('点击下一页', 'clarify')
  const last = await d.submit('打开小红书')
  d.link.revokeVoice()
  for (const start of [second, last]) {
    start()
    d.call()()
    d.finish()
    await d.noWrite('点击下一页', 'clarify')
  }
  assert.deepEqual(d.actions, ['queue 打开百度', 'queue 打开知乎', 'queue 打开小红书'])
  await d.run('打开哔哩哔哩', '首页已显示。')
  await d.run('打开第一条搜索结果', '文章已显示。')
})

const closePage = '关闭这个标签页面'
const pauseMedia = '在电脑上关闭这首歌'
function windowReceipt(appName = 'Google Chrome', windowId = '12', rootCallId = 'outer') {
  const params = { appHandle: 'A', windowId }
  const state = {
    ...params,
    focusedWindowId: windowId,
    windows: [{ windowId, appName, isOnScreen: true, title: 'private-page-title' }],
  }
  return {
    rootCallId,
    parentCallId: rootCallId,
    name: 'cua',
    arguments: { method: 'getState', params },
    isError: false,
    content: [{ type: 'text', text: JSON.stringify(state) }],
  }
}
async function media(t: TestContext) {
  const inputs: string[] = []
  const d = await conversation(false, async (_, input) => {
    inputs.push(JSON.stringify(input))
    return 'chat'
  })
  t.after(() => d.link.dispose())
  assert.equal(await d.say(pauseMedia), 'running')
  d.state.running = true
  d.append('turn/start', { turn: 3 })
  d.append('user/message', prompt(pauseMedia, d.state.id))
  function observe(result = windowReceipt(), failure = false) {
    d.append('tool/call', { name: 'cua_run_code', turn: 3, step: 1, callId: 'outer' })
    d.append('tool/ptc-dispatch', result)
    d.append('tool/result', { turn: 3, step: 1, message: { toolCallId: 'outer', isError: failure } })
  }
  function end(reason = 'completed') {
    d.assistant('已暂停播放，没有关闭标签页。')
    d.state.running = false
    d.append('turn/end', { turn: 3, reason: { kind: reason } })
  }
  return { ...d, observe, end, inputs }
}

for (const timing of ['running', 'speaking', 'done']) {
  test('电脑播放任务后关闭标签页，识别跨越正常结束也只发一次 · ' + timing, async (t) => {
    const d = await media(t)
    d.observe()
    if (timing === 'done') d.end()
    d.link.begin()
    if (timing === 'speaking') d.end()
    const result = await d.link.official(closePage)
    assert.equal(result, 'running')
    assert.ok(desktopId(d.state.id))
    await d.link.report({ name: 'dsh_steer', value: '关闭浏览器' }, closePage, result)
    assert.deepEqual(d.actions, [
      'queue ' + pauseMedia,
      (timing === 'running' ? 'steer ' : 'queue ') + closePage,
    ])
    assert.deepEqual(d.inputs, [])
    assert.equal(await d.say(closePage), 'clarify')
    assert.equal(d.actions.length, 2)
  })
}

test('仅向分流提供浏览器类别，插入聊天和打断播报后仍可继续浏览', async (t) => {
  const d = await media(t)
  d.observe()
  d.end()
  d.link.interrupt()
  await d.say('刚才用的是哪个播放器？')
  assert.equal(d.inputs.length, 1)
  assert.match(d.inputs[0], /"view":"browser"/)
  assert.doesNotMatch(d.inputs[0], /private-page-title|Google Chrome|windowId|appHandle/)
  assert.equal(await d.say('向下滚动一页'), 'running')
  assert.deepEqual(d.actions, ['queue ' + pauseMedia, 'queue 向下滚动一页'])
})

test('关闭页不能沿用未匹配、非浏览器、失败、过期、撤销或跨窗的观察', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  for (const scenario of [
    'wrong',
    'other',
    'failed',
    'expired',
    'revoke',
    'abort',
    'switch',
    'missing',
    'approval',
  ]) {
    const d = await media(t)
    if (scenario !== 'missing')
      d.observe(
        scenario === 'wrong'
          ? windowReceipt('Safari', '2', 'stale')
          : scenario === 'other'
            ? windowReceipt('Notes')
            : windowReceipt(),
        scenario === 'failed',
      )
    if (scenario === 'switch') {
      d.link.begin()
      d.observe(windowReceipt('Google Chrome', '37'))
    }
    d.end(scenario === 'abort' ? 'aborted' : 'completed')
    if (scenario === 'expired') t.mock.timers.tick(contextWindow)
    if (scenario === 'revoke') d.link.revokeVoice()
    if (scenario === 'approval') d.pending.set('bear', {})
    const status = await (scenario === 'switch' ? d.link.official(closePage) : d.say(closePage))
    assert.equal(status, scenario === 'approval' ? 'approval' : 'clarify', scenario)
    assert.deepEqual(d.actions, ['queue ' + pauseMedia], scenario)
  }
})

test('明确要求关当前标签页可由 DSH 现场核对，关闭后不把剩下的页当成刚才那页', async (t) => {
  const d = await desktop(t)
  await d.noWrite(closePage, 'clarify')
  await d.run('关闭当前标签页', '已关闭。')
  await d.noWrite(closePage, 'clarify')
  await d.noWrite('返回上一页', 'clarify')
})

test('目标不明时追问，下一句给出网站名后保留浏览器并只提交一次', async (t) => {
  for (const [first, reply, expected] of [
    ['关闭这个标签页面', '抖音', '关闭抖音的标签页'],
    ['把标签页关掉', '是百度的网页。', '关闭百度的标签页'],
    ['在 Chrome 里关掉这个页面', '就是刚才打开的抖音。', '在Chrome里关闭抖音的标签页'],
    ['关闭 Safari 的标签页', 'YouTube', '在Safari里关闭YouTube的标签页'],
    ['关闭 Google Chrome 的这个页面', '刚刚那个抖音的标签页', '在Google Chrome里关闭抖音的标签页'],
  ]) {
    const d = await desktop(t)
    await d.noWrite(first, 'clarify')
    assert.match(d.notes.at(-1)!, /网站名/)
    const result = await d.say(reply)
    assert.equal(result, 'running', first)
    assert.ok(desktopId(d.state.id))
    await d.link.report(injected, reply, result)
    assert.equal(await d.link.official(reply), 'blocked')
    assert.deepEqual(d.actions, ['queue ' + expected])
    assert.deepEqual(d.classified, [])
  }
})

test('缺少目标时即使上轮有网页也要询问，文字输入同样不能默认当前页', async (t) => {
  const d = await desktop(t)
  await d.run('打开百度', '已打开百度。')
  await d.noWrite('关闭标签页', 'clarify')
  assert.equal(await d.link.submitText('关闭选项卡'), 'clarify')
  assert.deepEqual(d.actions, ['queue 打开百度'])
  await d.run('关闭当前标签页', '已关闭当前页。')
})

test('关闭追问限本轮连接的下一句，超时、插话换题、新任务、审批均不复用', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  for (const reason of [
    'expired',
    'revoke',
    'new',
    'cancel',
    'topic',
    'approval',
    'resolved',
    'ambiguous',
  ]) {
    const d = await desktop(t)
    await d.noWrite('关闭这个标签页', 'clarify')
    if (reason === 'expired') t.mock.timers.tick(30000)
    if (reason === 'revoke') d.link.revokeVoice()
    if (reason === 'new') {
      d.append('turn/start', { turn: 9 })
      d.append('user/message', prompt('写一份大纲'))
      d.finish()
    }
    if (reason === 'cancel') await d.say('算了')
    if (reason === 'topic') await d.say('讲个故事')
    if (reason === 'approval') d.pending.set('bear', {})
    if (reason === 'resolved') {
      d.pending.set('bear', { kind: 'permission' })
      d.state.dialog()
      d.pending.clear()
      d.state.dialog()
    }
    if (reason === 'ambiguous') await d.say('抖音还是百度？')
    await d.say('抖音')
    assert.deepEqual(d.actions, [], reason)
  }
})

test('意图模型明确缺少目标时，回传追问并把修改要求留给下一轮', async (t) => {
  const seen: unknown[] = []
  const d = await conversation(false, async (_, input) => {
    seen.push(input.pending)
    return { label: 'unclear', target: 'none', action: '', detail: '', link: 'none', missing: 'target' }
  })
  t.after(() => d.link.dispose())
  const text = '把它改成天蓝色'
  const outcome = await d.say(text)
  assert.equal(outcome, 'clarify')
  assert.equal(await d.link.report(injected, text, outcome), 'clarify')
  assert.match(d.notes.at(-1)!, /改哪一个/)
  await d.say('我的小熊外套')
  assert.deepEqual(seen.at(-1), { speech: text, missing: 'target' })
  assert.deepEqual(d.actions, [])
})

test('含糊的关掉要先问，用户补全对象后才继续，提问和否定不能触发操作', async (t) => {
  const d = await desktop(t)
  await d.run('打开百度', '已显示百度首页。')
  await d.noWrite('把它关了', 'clarify')
  assert.match(d.notes.at(-1)!, /标签页/)
  for (const raw of ['怎么关闭这个标签页', '别关掉这个标签页', '关闭这个标签页？', '关闭这个标签页了吗']) {
    const result = await d.say(raw)
    await d.link.report(injected, raw, result)
  }
  assert.deepEqual(d.classified, [])
  await d.run('把这个标签页关掉', '已关闭。')
  assert.equal(d.actions.length, 2)
})

test('任何后续电脑操作未重新观察窗口，都不能续用上一页', async (t) => {
  for (const name of [
    'cua_run_code',
    'cua',
    'xiaozhi_dive_open_app',
    'xiaozhi_dive_scroll',
    'skydive_scroll',
  ]) {
    const d = await media(t)
    d.observe()
    d.append('tool/call', { name, turn: 3, step: 2, callId: 'next' })
    d.append('tool/result', { turn: 3, step: 2, message: { toolCallId: 'next', isError: false } })
    d.end()
    assert.equal(await d.say(closePage), 'clarify', name)
    assert.deepEqual(d.actions, ['queue ' + pauseMedia])
  }
})

test('重叠工具乱序返回时，较早的窗口结果不能恢复已失效的网页', async (t) => {
  const d = await media(t)
  d.append('tool/call', { name: 'cua_run_code', turn: 3, step: 1, callId: 'outer' })
  d.append('tool/ptc-dispatch', windowReceipt())
  d.append('tool/call', { name: 'cua', turn: 3, step: 1, callId: 'next' })
  for (const toolCallId of ['next', 'outer'])
    d.append('tool/result', { turn: 3, step: 1, message: { toolCallId, isError: false } })
  d.end()
  assert.equal(await d.say(closePage), 'clarify')
  assert.deepEqual(d.actions, ['queue ' + pauseMedia])
})

test('打开网站后又切换应用，不沿用上一次的网页回执', async (t) => {
  const d = await desktop(t)
  const start = await d.submit('打开百度')
  start()
  d.call()()
  d.call('xiaozhi_dive_open_app')()
  d.finish()
  await d.noWrite(closePage, 'clarify')
})

test('语义不清时保留待补充的原话并明确返回澄清，不再静音拦截', async (t) => {
  const d = await conversation(false, async () => ({
    label: 'unclear',
    target: 'none',
    action: '',
    detail: '',
    link: 'none',
    missing: 'intent',
  }))
  t.after(() => d.link.dispose())
  const text = '就是刚才打开的标签页呀。'
  const result = await d.say(text)
  assert.equal(result, 'clarify')
  assert.equal(await d.link.report(injected, text, result), 'clarify')
  assert.equal(d.link.offer?.text, text)
  assert.match(d.notes.at(-1)!, /具体/)
  assert.deepEqual(d.actions, [])
})
