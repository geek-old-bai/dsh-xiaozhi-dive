// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { deliveryMode, taskLaneIntent } from '../src/dsh/dispatch.ts'
import { decide, resolveMeaning } from '../src/dsh/intent-client.ts'
import { type IntentInput, type Meaning, parseClassification } from '../src/dsh/intent-contract.ts'
import { localIntent } from '../src/dsh/intent-router.ts'
import { callControl } from '../src/tasks/dsh/speech.ts'
import { classifyIntent } from '../src/dsh/intent-host.ts'

const running = (speech: string): IntentInput => ({
  speech,
  brief: { state: 'running', task: '画一只小熊' },
})

test('only the classification call adapts effort to available low-cost modes', async () => {
  const selected: (string | undefined)[] = []
  const agent = {
    id: 'a',
    session: { id: 'a' },
    model: { current: () => ({ model: 'test', provider: 'mock' }) },
  }
  for (const [text, modes] of [
    ['换成花纹口袋', ['low', 'off']],
    ['保留左边然后调整右侧布局', ['low', 'off']],
    ['调整左边同时保留右侧布局', ['minimal', 'high']],
    ['分析当前情况', ['high']],
  ] as const) {
    await classifyIntent(
      {
        agents: { get: () => agent },
        llm: {
          async resolveModelInfo() {
            return { reasoning: { efforts: modes.map((id) => ({ id })) } }
          },
          async *stream(opts) {
            selected.push(opts.reasoningEffort)
            assert.equal(opts.purpose, 'xiaozhi-intent')
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        },
      },
      'a',
      running(text),
      new AbortController().signal,
    )
  }
  assert.deepEqual(selected, ['off', 'low', 'minimal', undefined])
})
function offline(speech: string) {
  const data = running(speech)
  const pick = localIntent(data, true) ?? taskLaneIntent(data)
  assert.ok(pick, speech)
  const outcome = resolveMeaning(pick.value, data, true)
  assert.equal(outcome.text, speech)
  return deliveryMode(speech, true, false, outcome.delivery)
}

test('running work: progress reads, current edits steer and separate work waits', () => {
  assert.equal(callControl('进度如何').kind, 'status')
  assert.equal(offline('改成蓝色'), 'steer')
  for (const speech of [
    '做完再导出',
    '等当前任务完成后再导出为 SVG',
    '下一步导出图片',
    '另外画一只小熊',
    '单独创建一个网页',
  ])
    assert.equal(offline(speech), 'queue', speech)
})

test('manual timing overrides hints and compound corrections stay in one prompt', () => {
  assert.equal(deliveryMode('改成蓝色', true, true, 'current'), 'queue')
  assert.equal(deliveryMode('处理完后再改成蓝色', true, false, 'current'), 'queue')
  assert.equal(deliveryMode('改成蓝色，然后再导出', true, false, 'current'), 'steer')
  assert.equal(deliveryMode('另外，把小熊改成蓝色', true), 'steer')
  assert.equal(deliveryMode('不要等做完后再修改', true), 'steer')
  assert.equal(deliveryMode('画一只小熊', true), 'queue')
  assert.equal(deliveryMode('新建一个网站', true), 'queue')
  assert.equal(deliveryMode('画一个它的侧面', true, false, 'current'), 'steer')
  assert.equal(deliveryMode('改成蓝色', false, false, 'current'), 'queue')
})

test('timing, quoted instructions, refusals and unrelated conversation cannot trigger work', () => {
  for (const text of [
    '做完再',
    '做完再导出为',
    '做完再导出吗',
    '不要做完再导出',
    '如果做完再导出会怎样',
    '下一步审批',
    '单独创建一个',
    '另外画一只小熊好吗',
    '另外，今天开心吗',
    '“做完再导出”怎么翻译',
    '下一步导出还是修改',
    '请再给我讲一个笑话',
  ])
    assert.equal(taskLaneIntent(running(text)), undefined, text)
  assert.equal(taskLaneIntent({ speech: '做完再导出', brief: { state: 'empty' } }), undefined)
  assert.equal(
    taskLaneIntent({
      ...running('做完再导出'),
      pending: { speech: '刚刚说的那个', missing: 'target' },
    }),
    undefined,
  )
})

test('grounded semantic targets control timing independently of model tool suggestions', () => {
  const data = running('帮我整理本周的会议纪要')
  const value: Meaning = {
    label: 'task',
    target: 'new',
    action: '整理',
    detail: '会议纪要',
    link: 'none',
    missing: 'none',
    steps: [{ candidate: 'dsh_steer', goal: '整理', object: '会议纪要', constraint: '本周' }],
  }
  const task = resolveMeaning(value, data, true)
  assert.equal(task.text, data.speech)
  assert.equal(deliveryMode(task.text, true, false, task.delivery), 'queue')
  const edit = resolveMeaning(
    {
      label: 'edit',
      target: 'current',
      action: '换',
      detail: '红帽子',
      link: 'none',
      missing: 'none',
      steps: [{ candidate: 'dsh_chat', goal: '换', object: '红帽子', constraint: '' }],
    },
    running('给它换一顶红帽子'),
    true,
  )
  assert.equal(edit.text, '给它换一顶红帽子')
  assert.equal(deliveryMode(edit.text, true, false, edit.delivery), 'steer')
  const other = resolveMeaning(
    {
      label: 'edit',
      target: 'session',
      action: '修改',
      detail: '昨天的海报',
      link: 'none',
      missing: 'none',
    },
    running('修改昨天的海报'),
    true,
  )
  assert.equal(other.delivery, 'separate')
  const progress = resolveMeaning(
    {
      label: 'ask',
      target: 'current',
      action: '问问',
      detail: '进度',
      link: 'none',
      missing: 'none',
    },
    running('我想问问这个任务的进度如何'),
    true,
  )
  assert.deepEqual(progress, { label: 'status' })
})

test('untrusted model output cannot authorize an operation or synthesize details', async () => {
  const data = running('这个颜色挺好看')
  for (const label of ['task', 'ask', 'edit', 'cancel', 'status'])
    assert.equal(parseClassification(label, data), undefined)
  const controller = new AbortController()
  const result = await decide(async () => 'edit', 's', data, controller.signal)
  assert.equal(typeof result === 'object' && result.label, 'unclear')
  const verdict = resolveMeaning(
    {
      label: 'edit',
      target: 'current',
      action: '换成',
      detail: '红色',
      link: 'none',
      missing: 'none',
    },
    data,
    true,
  )
  assert.equal(verdict.label, 'unclear')
  assert.equal(verdict.delivery, undefined)
  assert.equal(verdict.text, undefined)
})

test('a model may quote the user but cannot turn a reported instruction into consent', () => {
  const suggestion: Meaning = {
    label: 'task',
    target: 'new',
    action: '创建',
    detail: '网站',
    link: 'none',
    missing: 'none',
  }
  for (const speech of [
    '他说创建一个网站',
    '“创建一个网站”是什么意思',
    '不要创建网站',
    '假如创建网站会怎么样',
  ]) {
    const reply = resolveMeaning(suggestion, running(speech), true)
    assert.equal(reply.label, 'chat', speech)
    assert.equal(reply.delivery, undefined)
  }
  const accepted = resolveMeaning(suggestion, running('不要创建游戏，创建一个网站'), true)
  assert.equal(accepted.delivery, 'separate')
  assert.equal(accepted.text, '不要创建游戏，创建一个网站'.normalize('NFKC'))
})
