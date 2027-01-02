// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { conversation, prompt } from './conversation-fixture.ts'
import { CallTurn } from '../src/tasks/device/call-turn.ts'
import { Disclosure } from '../src/tasks/mcp/device.ts'
import { liveQuestionScope } from '../src/tasks/dsh/recall.ts'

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

for (const [text, matches, excludes] of [
  ['画的是什么动物', /当前进展，.*小兔子/u, /小熊/u],
  ['这个任务里面画的是什么动物', /当前进展，.*小兔子/u, /小熊/u],
  ['上一轮任务里小熊是什么颜色', /上一轮回执。.*绿色/u, /小兔子/u],
  ['上一轮的结果是什么', /上一轮回执。.*绿色/u, /小兔子/u],
] as const) {
  for (const name of ['dsh_route', 'dsh_result'] as const) {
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
