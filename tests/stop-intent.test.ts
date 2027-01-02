// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import test from 'node:test'
import assert from 'node:assert/strict'
import { ellipticalStop } from '../src/dsh/intent-router.ts'
import { callControl, controlText, voiceChoice } from '../src/tasks/dsh/speech.ts'
import { spokenTask } from '../src/tasks/dsh/route.ts'
import { taskControl } from '../src/tasks/dsh/task-control.ts'
import { CallTurn, mergeSpeech } from '../src/tasks/device/call-turn.ts'

test('only explicit task objects can stop DSH on local or official speech paths', () => {
  for (const raw of [
    '取消任务',
    '把当前任务关掉',
    '小智，请停止当前的 D S H 任务。',
    '请关闭当前正在执行的任务',
    '帮我把这项任务取消掉吧',
    '那就取消本轮任务吧',
    '电脑助手停止当前任务',
    '退出任务！',
    '把任务关了',
  ]) {
    assert.equal(taskControl(raw), 'cancel', raw)
    assert.equal(spokenTask(raw)?.name, 'dsh_cancel', raw)
    assert.equal(controlText(raw).kind, 'cancel', raw)
    assert.equal(callControl(raw).kind, 'cancel', raw)
  }
  for (const raw of ['停', '停止', '打断', '停一下', '取消', '小智，先别说话了。', '暂停朗读', '等一下']) {
    assert.equal(callControl(raw).kind, 'quiet', raw)
    assert.equal(controlText(raw).kind, 'quiet', raw)
    assert.notEqual(spokenTask(raw)?.name, 'dsh_cancel', raw)
  }
  for (const raw of ['关闭语音', '挂断', '小智，结束通话。']) {
    assert.equal(controlText(raw).kind, 'stop', raw)
    assert.equal(callControl(raw).kind, 'stop', raw)
  }
})

test('quotes, negation, searches, incomplete commands and questions are never stop authority', () => {
  for (const raw of [
    '搜索取消任务的方法',
    '请帮我查查“停止当前任务”的意思',
    '他说取消任务',
    '我说的是关闭任务',
    '不要关闭任务',
    '别把当前任务关掉',
    '如果停止当前任务会怎么样',
    '“取消任务”',
    '关闭任务管理器',
    '那就取消吧',
    '取消当前',
    '取消任务……',
    '取消任务，',
    '帮我取消任务？',
    '小智，取消任务?',
    '取消任务好吗',
    '能不能取消任务',
    '把当前任务关掉可以吗',
    '任务停止了',
    '停止其他任务',
    '关闭上一个任务',
    '退出语音？',
    '停止？',
    '打断？',
    '先别说了，把车身改成蓝色',
    '小智，搜索关闭任务管理器的方法',
  ]) {
    assert.notEqual(taskControl(raw), 'cancel', raw)
    assert.notEqual(spokenTask(raw)?.name, 'dsh_cancel', raw)
    for (const control of [callControl, controlText])
      assert.ok(!['cancel', 'stop', 'quiet'].includes(control(raw).kind), raw)
  }
  for (const raw of ['那就取消吧', '小智，把当前任务关掉？', '取消任务……'])
    assert.ok(ellipticalStop(raw), raw)
  for (const raw of ['取消', '取消任务', '搜索取消任务的方法', '别把当前任务关掉'])
    assert.equal(ellipticalStop(raw), false, raw)
  assert.equal(callControl('任务停止了吗？').kind, 'status')
})

test('an ASR revision can withdraw a stop before dispatch even when only punctuation changes', async () => {
  assert.equal(taskControl(mergeSpeech('取消', '任务')), 'cancel')
  assert.equal(taskControl(mergeSpeech('把当前任务', '关掉。')), 'cancel')
  for (const [head, tail] of [
    ['取消任务', '取消任务？'],
    ['取消任务', '？'],
    ['取消任务', '……'],
    ['取消任务？', '取消任务'],
    ['取消？', '任务'],
    ['停止', '任务？'],
    ['取消任务', '取消'],
    ['停止任务', '还是别停了'],
    ['关闭任务', '管理器'],
    ['取消任务', '的方法'],
    ['不要', '取消任务'],
    ['取消任务', '取消任务了吗？'],
  ]) {
    const delivered: string[] = []
    const turn = new CallTurn({
      live: () => true,
      caption() {},
      heard: async (text) => {
        delivered.push(text)
        return undefined
      },
      report: () => 'blocked',
      reply: async () => undefined,
      interrupted: () => assert.fail('unexpected voice stop'),
    })
    turn.caption(head)
    turn.finish()
    turn.caption(tail)
    await turn.drain()
    turn.close()
    assert.equal(delivered.length, 1)
    assert.notEqual(callControl(delivered[0]).kind, 'cancel', head + ' + ' + tail)
  }
})

test('a local review cannot cancel after the draft, active phase or time window changed', () => {
  const token = { started: 1000, text: '蓝色', steer: true }
  assert.equal(voiceChoice(token, '取消任务', 2000, '蓝色', true), 'cancel')
  assert.equal(voiceChoice(token, '取消任务', 2000, '红色', true), 'retry')
  assert.equal(voiceChoice(token, '取消任务', 2000, '蓝色', false), 'retry')
  assert.equal(voiceChoice(token, '取消任务', 32000, '蓝色', true), 'retry')
})

function simulatedTurn(live = () => true) {
  const heard: string[] = []
  const turn = new CallTurn({
    live,
    caption() {},
    async heard(text) {
      heard.push(text)
      return undefined
    },
    report: () => 'blocked',
    reply: async () => undefined,
    interrupted() {},
  })
  return { heard, turn }
}

test('same utterance joins an incomplete drawing caption once, including cumulative ellipses', async () => {
  for (const suffix of ['小熊。', '帮我画一只小熊。', '帮我画一只……小熊。']) {
    const { turn, heard } = simulatedTurn()
    turn.caption('帮我画一只……')
    turn.finish()
    turn.caption(suffix)
    assert.equal(turn.takeUnfinishedRequest(), undefined)
    await turn.drain()
    assert.deepEqual(heard, ['帮我画一只小熊。'])
    turn.close()
  }
})

test('only one unsubmitted object slot can cross a rapid microphone restart', async () => {
  const { turn, heard } = simulatedTurn()
  turn.caption('画一只……')
  assert.equal(turn.takeUnfinishedRequest(), undefined)
  turn.finish()
  assert.equal(turn.takeUnfinishedRequest(), '画一只')
  assert.equal(turn.takeUnfinishedRequest(), undefined)
  await turn.drain()
  assert.deepEqual(heard, [])

  for (const raw of ['帮我打开', '帮我用 Safari 打开', '在小红书搜索']) {
    const { turn, heard } = simulatedTurn()
    turn.caption(raw)
    turn.finish()
    assert.equal(turn.takeUnfinishedRequest(), raw)
    assert.equal(turn.takeUnfinishedRequest(), undefined)
    await turn.drain()
    assert.deepEqual(heard, [])
  }
  for (const raw of [
    '打开小红书',
    '打开计算器',
    '画一只小熊',
    '取消任务',
    '请问',
    '画一只？',
    '授权',
    '帮我创建一个',
  ]) {
    const { turn } = simulatedTurn()
    turn.caption(raw)
    turn.finish()
    assert.equal(turn.takeUnfinishedRequest(), undefined, raw)
    turn.close()
  }
  for (const suffix of ['算了', '先别画了', '取消任务', '停止', '允许', '？']) {
    const { turn, heard } = simulatedTurn()
    turn.caption('画一只……')
    turn.finish()
    turn.caption(suffix)
    assert.equal(turn.takeUnfinishedRequest(), undefined, suffix)
    await turn.drain()
    assert.deepEqual(heard, suffix === '停止' ? ['停止'] : [])
    turn.close()
  }
  let live = true
  const obsolete = simulatedTurn(() => live)
  obsolete.turn.caption('画一只')
  obsolete.turn.finish()
  live = false
  assert.equal(obsolete.turn.takeUnfinishedRequest(), undefined)
  obsolete.turn.close()
  assert.equal(obsolete.turn.takeUnfinishedRequest(), undefined)
  assert.deepEqual(obsolete.heard, [])
})
