// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { conversation, prompt } from './conversation-fixture.ts'
import { CallTurn, mergeSpeech } from '../src/tasks/device/call-turn.ts'
import { Disclosure } from '../src/tasks/mcp/device.ts'
import { liveQuestionScope, recallQuery } from '../src/tasks/dsh/recall.ts'
import { spokenTask } from '../src/tasks/dsh/route.ts'

function start(d: Awaited<ReturnType<typeof conversation>>, text: string) {
  d.state.running = true
  d.append('turn/start', {})
  d.append('user/message', prompt(text))
}
async function fixture(t: TestContext, answer = '小熊穿了一件绿色外套。') {
  const d = await conversation(false, async () => ({
    label: 'ask',
    target: 'current',
    action: '画的',
    detail: '什么动物',
    missing: 'none',
    link: 'none',
  }))
  t.after(() => d.link.dispose())
  start(d, '画一只小熊')
  d.assistant(answer)
  d.finish()
  start(d, '再画一只小兔子')
  d.assistant('小兔子的轮廓已经画好。')
  return d
}

const resultTools = ['dsh_route', 'dsh_result'] as const
for (const [text, matches, excludes, tools = resultTools] of [
  ['画的是什么动物', /当前进展，.*小兔子/u, /小熊/u],
  ['这个任务里面画的是什么动物', /当前进展，.*小兔子/u, /小熊/u],
  ['上一轮任务里小熊是什么颜色', /上一轮回执。.*绿色/u, /小兔子/u],
  ['上一轮的结果是什么', /上一轮回执。.*绿色/u, /小兔子/u],
  ['读取当前任务摘要', /当前进展，.*小兔子/u, /小熊/u],
  ['读取当前任务状态、摘要', /当前进展，.*小兔子/u, /小熊/u, [...resultTools, 'dsh_status']],
] as const) {
  for (const name of tools) {
    test('当前任务继续运行，问答只经同句的 MCP 工具发送一条脱敏回执 · ' + name + text, async (t) => {
      const d = await fixture(t)
      const policy = new Disclosure('current', false)
      const replies: string[] = []
      const turn = new CallTurn({
        live: () => true,
        caption() {},
        waitForDecision: true,
        localOnly: (raw) => d.link.localOnly(raw),
        statusQuery: (raw) => d.link.statusQuery(raw),
        resultQuery: (raw) => d.link.resultQuery(raw),
        heard: (raw) => d.link.official(raw),
        report: (action, raw, outcome) => d.link.report(action, raw, outcome),
        reply: async (_, outcome, summary) => {
          const spoken = policy.reply(name, { outcome, summary })
          if (spoken) replies.push(spoken)
          return !!spoken
        },
        interrupted: () => assert.fail('unexpected interruption'),
      })
      t.after(() => turn.close())
      d.link.begin()
      policy.transcript(text)
      turn.caption(text)
      policy.finish()
      turn.finish()
      turn.tool(1, { name, value: '' })
      await turn.drain()
      assert.equal(replies.length, 1)
      assert.match(replies[0], matches)
      assert.doesNotMatch(replies[0], excludes)
      assert.equal(turn.needsReceipt, false)
      assert.equal(await d.link.report({ name, value: '' }, text, 'running'), 'blocked')
      assert.equal(d.link.status, 'running')
      assert.deepEqual(d.actions, [])
    })
  }
}

test('读取状态和摘要只查本轮，结束后也能从同一条回执朗读', async (t) => {
  const d = await fixture(t)
  d.assistant('小兔子的耳朵上色了。')
  d.finish()
  for (const [raw, name] of [
    ['读取当前任务状态', 'dsh_status'],
    ['好，当前结果是什么？摘要是什么？', 'dsh_status'],
    ['当前任务的结果和摘要是什么', 'dsh_status'],
    ['小智，请帮我读取一下当前会话的任务状态。', 'dsh_status'],
    ['读取当前任务的状态和摘要', 'dsh_status'],
    ['查询 D S H 当前任务状态及任务摘要', 'dsh_status'],
    ['读取当前任务状态、摘要', 'dsh_status'],
    ['把当前任务的状态和摘要读给我听', 'dsh_status'],
    ['帮我读取当前任务的摘要和状态。', 'dsh_status'],
    ['读取一下当前任务的摘要', 'dsh_result'],
    ['获取 DSH 当前任务摘要', 'dsh_result'],
    ['读取摘要', 'dsh_result'],
    ['读一下刚才的摘要', 'dsh_result'],
    ['好，读一下刚才的摘要。', 'dsh_result'],
    ['好，当前结果是什么？', 'dsh_result'],
    ['我没听清，读一下刚才的摘要。', 'dsh_result'],
    ['刚才的计算结果是多少？', 'dsh_result'],
    ['你再给我读一下刚才那个任务的摘要吧', 'dsh_result'],
    ['把刚才那个结果再念一遍', 'dsh_result'],
    ['刚才的摘要你读给我听', 'dsh_result'],
  ] as const) {
    assert.equal(spokenTask(raw)?.name, name, raw)
    const outcome = await d.say(raw)
    assert.equal(outcome, 'complete', raw)
    const report = await d.link.report({ name, value: '' }, raw, outcome)
    assert.ok(typeof report === 'object', raw)
    const policy = new Disclosure('current', false)
    policy.transcript(raw)
    policy.finish()
    const reply = policy.reply(name, report)
    assert.ok(reply, raw)
    assert.match(reply, /小兔子的耳朵上色了/, raw)
    assert.doesNotMatch(reply, /小熊|轮廓/, raw)
    assert.equal(policy.reply(name, report), false)
  }
  assert.deepEqual(d.actions, [])
})

test('先到的工具和读摘要半句不提前触发上一轮重播', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const [first, last] of [
    ['读一下', '刚才的摘要'],
    ['读一下刚才的', '摘要。'],
    ['好，读一下', '刚才的摘要'],
  ]) {
    const seen: string[] = []
    const turn = new CallTurn({
      live: () => true,
      waitForDecision: true,
      caption() {},
      interrupted() {},
      heard: async (text) => {
        seen.push(text)
        return 'complete'
      },
      report: () => ({ outcome: 'complete', summary: '苹果画好了。' }),
      reply: async () => true,
    })
    turn.caption(first)
    turn.finish()
    turn.tool(1, { name: 'dsh_result', value: '' })
    t.mock.timers.tick(360)
    await Promise.resolve()
    assert.deepEqual(seen, [])
    turn.caption(last)
    t.mock.timers.tick(900)
    await turn.drain()
    assert.deepEqual(seen, [first + last])
    assert.equal(recallQuery(seen[0]), 'result')
    turn.close()
  }
})

test('已交付本轮摘要后屏蔽云端自相矛盾的缺失提示，保留真实缺失和正常播报', async () => {
  for (const hasSummary of [true, false]) {
    const played: string[] = []
    const turn = new CallTurn({
      live: () => true,
      waitForDecision: true,
      caption() {},
      interrupted() {},
      heard: async () => 'complete',
      report: () =>
        hasSummary ? { outcome: 'complete', summary: '本轮已结束。57乘以57等于3249。' } : 'complete',
      reply: async () => true,
      deniedClaim: () => played.push('blocked'),
    })
    turn.caption('好，当前结果是什么？摘要是什么？')
    turn.finish()
    turn.tool(1, { name: 'dsh_status', value: '' })
    await turn.drain()
    turn.deviceCaption('本轮任务已经结束。', () => played.push('normal'))
    turn.deviceCaption('结果得在电脑上自己看，我这儿没拿到摘要。', () => played.push('missing'))
    turn.playback(() => played.push('audio'))
    assert.deepEqual(played, hasSummary ? ['normal', 'blocked'] : ['normal', 'missing', 'audio'])
    turn.close()
  }
})

test('计算器可见算式与重复行内算式一致时，状态和摘要取同一条 DSH 回执', async (t) => {
  const raw = '好，当前结果是什么？摘要是什么？'
  const text =
    '我已经在电脑计算器里完成计算：\n\n**57 × 57 = 3,249**\n\n计算器屏幕现在显示的就是这个结果，并保留原算式 \x6057×57\x60。'
  for (const [verified, answer, valid] of [
    [true, text, true],
    [false, text, false],
    [true, text.replace('57×57', '57×56'), false],
    [true, text + '密码是小兔。', false],
    [true, text + '请看 \x60other()\x60。', false],
    [true, text.replace('3,249', '13,249'), false],
    [true, text.replace('3,249', '123456'), false],
  ] as const) {
    const d = await conversation(false, async () => 'chat')
    t.after(() => d.link.dispose())
    start(d, '好,在计算器上给我算57乘57等于多少')
    if (verified) {
      d.append('tool/call', { name: 'cua_run_code', callId: 'math' })
      d.append('tool/result', { message: { toolCallId: 'math', isError: false } })
    }
    d.assistant(answer)
    d.finish()
    for (const [question, name] of [
      [raw, 'dsh_status'],
      [raw, 'dsh_result'],
      ['读一下刚才的摘要', 'dsh_result'],
    ] as const) {
      const report = await d.link.report({ name, value: '' }, question, await d.say(question))
      if (!valid) {
        assert.equal(typeof report, 'string')
        assert.equal(d.link.sidebarProgress, undefined)
        continue
      }
      assert.ok(typeof report === 'object')
      const disclosure = new Disclosure('current', false)
      disclosure.transcript(question)
      disclosure.finish()
      const result = disclosure.reply(name, report)
      assert.ok(result)
      assert.match(result, /57乘以57等于3249/)
      assert.doesNotMatch(result, /\x60|3[，,]249/)
      assert.equal(disclosure.reply(name, report), false)
    }
    assert.deepEqual(d.actions, [])
  }
})

test('单独读任务摘要与侧栏使用相同的作品文件脱敏规则', async (t) => {
  const d = await fixture(t)
  d.assistant('小兔子画好了，已保存为 `rabbit.svg`。')
  d.finish()
  const raw = '读取当前任务摘要'
  const report = await d.link.report({ name: 'dsh_result', value: '' }, raw, await d.say(raw))
  assert.ok(typeof report === 'object')
  assert.equal(report.summary, '小兔子画好了，已保存为 作品文件。')
  assert.equal(d.link.sidebarProgress, '本轮已结束。' + report.summary)
  assert.deepEqual(d.actions, [])
})

test('已核验的播放回执去掉独立页面引用，保留正文，其他链接和敏感内容仍拦截', async (t) => {
  const ref = '- 播放页面：[示例视频](https://www.youtube.com/watch?v=abcdefghijk)'
  for (const [verified, line, readable] of [
    [true, ref, true],
    [false, ref, false],
    [true, ref.replace('示例视频', '我的密码'), false],
    [true, ref.replace('ijk)', 'ijk&token=123)'), false],
    [true, ref.replace('youtube.com', 'example.org'), false],
    [true, '其他说明' + ref, false],
    [true, ref + '\n文件在 /private/test.txt', false],
  ] as const) {
    const d = await conversation()
    t.after(() => d.link.dispose())
    if (verified) {
      d.append('tool/call', { name: 'cua_run_code', callId: 'video' })
      d.append('tool/result', { message: { toolCallId: 'video' } })
    }
    d.assistant('视频已开始播放。\n' + line + '\n已关闭弹窗。')
    d.finish()
    const expected = '视频已开始播放。已关闭弹窗。'
    assert.equal(d.link.sidebarProgress, readable ? '本轮已结束。' + expected : undefined, line)
    const raw = '读取当前任务摘要'
    const report = await d.link.report({ name: 'dsh_result', value: '' }, raw, await d.say(raw))
    assert.deepEqual(report, readable ? { outcome: 'complete', summary: expected } : 'privateResult')
    assert.deepEqual(d.actions, [])
  }
})

test('同一句分段转写保留读取请求，否定、转述和跨会话请求不授权摘要', () => {
  assert.equal(mergeSpeech('读取当前任务', '摘要。'), '读取当前任务摘要。')
  assert.equal(mergeSpeech('读取当前任务状态，', '和摘要。'), '读取当前任务状态和摘要。')
  for (const end of ['还是不用了', '先别读了', '等等', '撤回']) {
    const request = mergeSpeech('读一下刚才的摘要，', end)
    assert.equal(recallQuery(request), undefined)
    const disclosure = new Disclosure('current', false)
    disclosure.transcript('读一下刚才的摘要，')
    disclosure.transcript(end)
    disclosure.finish()
    assert.equal(disclosure.reply('dsh_result', { outcome: 'complete', summary: '本轮已完成。' }), false)
  }
  for (const raw of [
    '不要读取当前任务状态和摘要',
    '他说“读取当前任务摘要”',
    '如果读取当前任务摘要会怎样',
    '读取另一个会话的任务状态和摘要',
    '读取当前任务状态并取消任务',
    '读取当前任务摘要文件',
    '我没让你读一下刚才的摘要',
    '不要告诉我当前结果是什么？摘要是什么？',
    '他说，当前结果是什么？摘要是什么？',
    '另一个会话当前结果是什么？摘要是什么？',
    '你能教我怎么读一下刚才的摘要吗',
    '把刚才那个任务的摘要发给他',
    '再说一遍',
  ]) {
    assert.equal(recallQuery(raw), undefined, raw)
    const policy = new Disclosure('current', false)
    policy.transcript(raw)
    policy.finish()
    assert.equal(
      policy.reply('dsh_status', { outcome: 'running', summary: '当前进展，小熊。' }),
      false,
      raw,
    )
    assert.equal(policy.reply('dsh_result', { outcome: 'complete', summary: '小熊。' }), false, raw)
  }
})

test('当前回执不可分享时只返回状态，不能借用上一轮的摘要', async (t) => {
  const d = await fixture(t)
  d.assistant('结果保存在 /private/test.txt。')
  const raw = '读取当前任务状态和摘要'
  for (const state of ['running', 'complete'] as const) {
    if (state === 'complete') d.finish()
    const outcome = await d.say(raw)
    assert.equal(outcome, state)
    assert.equal(await d.link.report({ name: 'dsh_status', value: '' }, raw, outcome), state)
  }
  assert.equal(await d.say('读取当前任务摘要'), 'privateResult')
  assert.deepEqual(d.actions, [])
})

test('无依据、敏感答复和更早历史不能由其他回执代替', async (t) => {
  const d = await fixture(t, '私密邮箱 test@example.com')
  for (const text of [
    '上一轮的结果是什么',
    '上上轮的任务里小熊是什么颜色',
    '第一轮的任务里小熊是什么颜色',
    '刚才说的是什么颜色',
  ]) {
    assert.equal(await d.say(text), 'noResult', text)
    assert.equal(await d.link.report({ name: 'dsh_result', value: '' }, text, 'noResult'), 'noResult')
  }
  assert.deepEqual(d.actions, [])
})

test('前一轮摘要不能由闲聊、当前轮问题、工具参数或过期问句取出', async (t) => {
  for (const raw of ['你好吗', '画的是什么动物', '不要告诉我上一轮的结果', '上上轮回答了什么']) {
    const policy = new Disclosure('current', false)
    policy.transcript(raw)
    policy.finish()
    assert.equal(policy.reply('dsh_result', { outcome: 'running', summary: '上一轮回执。内容' }), false)
    assert.notEqual(liveQuestionScope(raw), 'previous')
  }
  for (const change of ['approval', 'finish', 'new question', 'revoke']) {
    const d = await fixture(t)
    const text = '上一轮的结果是什么'
    const outcome = await d.say(text)
    assert.equal(outcome, 'running')
    if (change === 'approval') d.pending.set('p', {})
    if (change === 'finish') d.finish()
    if (change === 'new question') d.link.begin()
    if (change === 'revoke') d.link.revokeVoice()
    const reply = await d.link.report({ name: 'dsh_result', value: '指定别的会话' }, text, outcome)
    assert.equal(reply, 'blocked', change)
    assert.deepEqual(d.actions, [])
  }
})
