// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import test from 'node:test'
import assert from 'node:assert/strict'
import { conversation, prompt } from './conversation-fixture.ts'
import { stateQuestion } from '../src/dsh/state-question.ts'
import { safeInput, type IntentInput } from '../src/dsh/intent-contract.ts'
import { contextReply } from '../src/tasks/mcp/context.ts'
import { answerFor } from '../src/tasks/mcp/contract.ts'
import { agentPrompt } from '../src/agent-prompt.ts'

test('提示词先区分自身能力和电脑任务，仅电脑任务预检且单轮只选一个业务工具', () => {
  assert.match(agentPrompt, /普通请求先检查自己的能力和本轮工具/)
  assert.match(agentPrompt, /得到明确要求前不转交/)
  assert.match(agentPrompt, /提醒内容里的动作不要提前执行/)
  assert.match(agentPrompt, /涉及电脑任务或查询且有 dsh_context/)
  assert.match(agentPrompt, /预检后最多选一个业务工具/)
  assert.equal(agentPrompt.indexOf('dsh_context') >= 0, true)
  for (const tool of ['dsh_route', 'dsh_chat', 'dsh_steer', 'dsh_result', 'dsh_status', 'dsh_cancel']) {
    assert.ok(agentPrompt.indexOf(tool) > agentPrompt.indexOf('dsh_context'))
  }
  assert.match(agentPrompt, /上一轮状态默认不念/)
  assert.match(agentPrompt, /只有本轮工具确认提交/)
})

test('每次检查不消费进展，也不把作品、原话和路径放到预检', async (t) => {
  const d = await conversation(true)
  t.after(() => d.link.dispose())
  const before = d.progress.length
  const first = d.link.turnContext()
  assert.deepEqual(first, { session: 'first', current: 'running', previous: 'none', changed: false })
  assert.deepEqual(d.link.turnContext(), first)
  assert.equal(d.progress.length, before)
  await d.say('你好呀')
  assert.equal(d.link.turnContext()?.session, 'same')
  assert.equal(d.link.turnContext()?.changed, false)
  d.assistant('文件在 D:/home/bear.svg')
  d.finish()
  const current = d.link.turnContext()
  assert.equal(current?.changed, true)
  assert.doesNotMatch(contextReply(current), /bear|小熊|home|文件|D:\//)
  await d.say('今天过得怎么样')
  assert.equal(d.link.turnContext()?.changed, false)
  assert.deepEqual(d.actions, [])
})

for (const [reason, outcome, answer] of [
  ['completed', 'lastComplete', '上一轮已完成'],
  ['aborted', 'lastCancelled', '上一轮已停止'],
  ['error', 'lastFailed', '上一轮未完成'],
] as const)
  test('当前任务执行时只读上一轮状态 · ' + reason, async (t) => {
    const d = await conversation(true)
    t.after(() => d.link.dispose())
    d.state.running = false
    d.append('turn/end', { reason: { kind: reason } })
    d.state.running = true
    d.append('turn/start', {})
    d.append('user/message', prompt('继续画小兔子'))
    d.assistant('兔子的轮廓画好了。')
    const text = '上一轮任务完成了吗？'
    const returned = await d.say(text)
    assert.equal(returned, outcome)
    assert.equal(d.link.statusQuery(text), true)
    assert.equal(await d.link.report({ name: 'dsh_status', value: '' }, text, returned), outcome)
    assert.ok(answerFor('current', outcome).includes(answer))
    assert.equal(d.link.status, 'running')
    assert.equal(await d.link.report({ name: 'dsh_chat', value: '删除作品' }, text, returned), 'blocked')
    assert.deepEqual(d.actions, [])
  })

test('意图模型只接受严格的预检字段，切会话信号不能包含会话 ID 和用户原话', async (t) => {
  let captured: IntentInput | undefined
  const d = await conversation(false, async (_id, input) => {
    captured = input
    return 'chat'
  })
  t.after(() => d.link.dispose())
  await d.say('我们今天适合做点什么呢')
  assert.ok(captured?.context)
  assert.equal(captured.context.session, 'first')
  assert.ok(safeInput(captured))
  assert.equal(safeInput({ ...captured, context: { ...captured.context, id: 'other' } }), false)
  assert.equal(safeInput({ ...captured, context: { ...captured.context, current: '在做小熊' } }), false)
  assert.deepEqual(d.actions, [])
})

test('仅询问下一步时给建议，错误的任务调用不复工、不重发', async (t) => {
  const d = await conversation(true, async () => 'task')
  t.after(() => d.link.dispose())
  d.finish()
  for (const text of ['接下来怎么做？', '那下一步我该做什么', '下一步应该怎么办？']) {
    const result = await d.say(text)
    assert.equal(await d.link.report({ name: 'dsh_route', value: '' }, text, result), 'chatOnly')
    assert.equal(await d.link.report({ name: 'dsh_chat', value: '重新画一张' }, text, result), 'blocked')
    assert.deepEqual(d.actions, [])
  }
})

test('问上一轮时允许当前任务继续返回进度，不会把这轮进度当上一轮', async (t) => {
  const d = await conversation(true)
  t.after(() => d.link.dispose())
  d.finish()
  d.state.running = true
  d.append('turn/start', {})
  d.append('user/message', prompt('画小兔子'))
  const raw = '上一轮对话的状态'
  const result = await d.say(raw)
  d.assistant('小兔子正在上色。')
  assert.equal(await d.link.report({ name: 'dsh_status', value: '' }, raw, result), 'lastComplete')
  assert.deepEqual(d.actions, [])
})

test('查询与指令分开，查上一轮状态不抢走追问摘要、否定或修改', () => {
  for (const raw of ['请查询上一轮的状态', '上一轮对话完成了吗', '上轮任务怎么样了'])
    assert.equal(stateQuestion(raw), 'previous', raw)
  for (const raw of ['切换对话了吗', '我切换了会话吗', '我们刚才换对话了吗'])
    assert.equal(stateQuestion(raw), 'session', raw)
  for (const raw of [
    '上一轮的结果是什么',
    '给上一轮的小熊加围巾',
    '不要取消上一轮任务',
    '切换到上一个对话',
    '如果上一轮完成了就导出',
    '请读一下上一轮回答',
  ])
    assert.equal(stateQuestion(raw), undefined, raw)
})
