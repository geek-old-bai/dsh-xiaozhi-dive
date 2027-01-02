// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { explicitHandoff, isHandoffQuestion, vetoAutomatic } from '../src/tasks/dsh/handoff.ts'
import { spokenTask } from '../src/tasks/dsh/route.ts'

test('明确转交支持称呼、前后缀、口语停顿和发给助手的问题', () => {
  for (const [raw, text] of [
    ['你帮我发送给电脑助手，帮我画小熊。', '帮我画小熊'],
    ['好，帮我发给 DSH 改成蓝色', '改成蓝色'],
    ['你好小智，帮我告诉电脑助手画熊', '画熊'],
    ['请告诉电脑助手，把它改红', '把它改红'],
    ['你帮我让 DSH 画个小熊', '画个小熊'],
    ['请转达给电脑助手，把杯子换成蓝色', '把杯子换成蓝色'],
    ['小智，请帮我转发给 D S H，试试哑光釉。', '试试哑光釉'],
    ['请让 DSH 助手分析优缺点', '分析优缺点'],
    ['把一号方案交给 DSH 处理。', '一号方案'],
    ['帮我把杯子的照片整理一下，发给电脑助手。', '杯子的照片整理一下'],
    ['发给 DSH，背景不要动，杯沿再收两毫米', '背景不要动,杯沿再收两毫米'],
    ['发给DSH助手，请问这个杯子是什么材质？', '请问这个杯子是什么材质'],
    ['发给 DSH，怎么生成一个苹果？', '怎么生成一个苹果'],
    ['电脑助手，能帮我画一只小熊吗？', '能帮我画一只小熊吗'],
  ]) {
    assert.equal(isHandoffQuestion(raw), false, raw)
    assert.deepEqual(explicitHandoff(raw), { kind: 'send', text }, raw)
    assert.equal(spokenTask(raw)?.value, text, raw)
  }
})

test('上一句指代只返回引用标记，不把“好的”或“你把刚才的话”当作任务', () => {
  for (const raw of [
    '你把刚才的话发给电脑助手',
    '把我的上一句话发给DSH',
    '好的，发给 DSH 吧',
    '你把我的要求发给 DSH',
    '把我刚才说的发给 D S H 助手',
    '把上一句转交给电脑助手',
    '请把我说的要求交给电脑助手',
    '刚刚那句话发给电脑助手吧',
    '以上发给电脑助手',
    '这个交给 DSH 处理',
    '你让电脑助手执行一下',
    '发给 DSH',
  ]) {
    assert.deepEqual(explicitHandoff(raw), { kind: 'previous' }, raw)
    assert.equal(spokenTask(raw), undefined, raw)
  }
})

test('助手身份、使用方法和转交能力问题都不授权执行，MCP 提示也一样', () => {
  for (const raw of [
    '电脑助手是什么',
    '电脑助手，你是谁？',
    '小智，DSH 是什么？',
    'DSH 怎么用',
    '电脑助手你能做什么',
    'DSH 的作用是什么',
    '什么是 DSH 助手？',
    '你能发给 DSH 吗？',
    '你能不能发给 DSH',
    '你能帮我把这段话发给 DSH 吗',
    '你是不是已经发给 DSH',
    '发给 DSH 是什么意思',
    '怎么把这句话发给 DSH',
    '发给 DSH 了吗？',
    '发给 DSH？',
  ]) {
    assert.ok(isHandoffQuestion(raw), raw)
    assert.equal(explicitHandoff(raw), undefined, raw)
    assert.equal(spokenTask(raw), undefined, raw)
    assert.ok(vetoAutomatic(raw), raw)
  }
})

test('提及、否定、转述和单独的授权词不能生成任务，已有控制仍然有效', () => {
  for (const raw of [
    '别把这个发给DSH',
    '你不要告诉电脑助手我说的话',
    '请别发给 DSH',
    '先别把小熊改成蓝色发给电脑助手',
    '如果发给 DSH 会如何',
    '我说的是“发给 DSH”',
    '他说把原话交给 DSH',
    '帮我把你刚才说的发给 DSH',
    '已经发给 DSH',
    '同意，发给 DSH',
    '电脑助手，批准',
    '发给 DSH，算了',
  ]) {
    assert.equal(explicitHandoff(raw), undefined, raw)
    assert.equal(spokenTask(raw), undefined, raw)
  }
  assert.equal(spokenTask('电脑助手停止当前任务')?.name, 'dsh_cancel')
  assert.equal(spokenTask('查询 DSH 的状态')?.name, 'dsh_status')
  assert.equal(spokenTask('DSH 的任务结果')?.name, 'dsh_result')
  assert.equal(spokenTask('电脑助手，改成蓝色')?.name, 'dsh_steer')
  assert.equal(spokenTask('电脑助手，列出三种方案')?.name, 'dsh_chat')
})
