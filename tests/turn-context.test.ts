// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import type { EventEntry } from '../src/dsh/api.ts'
import { turnState } from '../src/dsh/turn-context.ts'

function fixture() {
  const rows: EventEntry[] = []
  function add(type: string, turn?: number, data = {}, transient = false) {
    rows.push({
      type: transient ? 'transient' : 'event',
      event: { seq: rows.length, type, data: { turn, ...data } },
    })
  }
  function user(turn?: number, text = '本地口令') {
    add('user/message', turn, {
      source: { kind: 'user', rpcId: 'private-id' },
      content: [{ type: 'text', text }],
    })
  }
  function start(turn?: number, text?: string) {
    add('turn/start', turn)
    user(turn, text)
  }
  function end(turn?: number, kind = 'completed') {
    add('turn/end', turn, { reason: { kind } })
  }
  return { rows, add, user, start, end }
}

test('不可用的关联不读取历史，也不会拿上一会话的完成状态兜底', () => {
  const { rows, start, end } = fixture()
  start(1)
  end(1)
  const state = turnState('unavailable', rows)
  assert.deepEqual(state, turnState('unavailable', []))
  assert.equal(state.current, 'unavailable')
  assert.equal(state.previous, 'unknown')
  assert.equal(turnState('idle', []).previous, 'none')
})

for (const [kind, status] of [
  ['completed', 'complete'],
  ['error', 'failed'],
  ['blocked', 'failed'],
  ['aborted', 'cancelled'],
] as const) {
  test('刚结束和新一轮中都只认最近结束的一轮 · ' + kind, () => {
    const { rows, start, user, end } = fixture()
    start(1)
    end(1)
    start(2)
    end(2, kind)
    assert.equal(turnState(status, rows).previous, status)
    assert.equal(turnState('idle', rows).previous, status)
    assert.equal(turnState('sending', rows).previous, status)
    start(3)
    user(3)
    for (const current of ['running', 'approval', 'sending'] as const) {
      const state = turnState(current, rows)
      assert.equal(state.current, current)
      assert.equal(state.previous, status)
    }
  })
}

test('当前任务仍在运行时忽略迟到或并行工具及结束事件', () => {
  const { rows, start, add, end } = fixture()
  start(1)
  end(1, 'aborted')
  start(2)
  const running = turnState('running', rows)
  end(1)
  end(9)
  add('tool/result', 9, { message: { toolCallId: 'other' } })
  assert.deepEqual(turnState('running', rows), running)
  assert.equal(running.previous, 'cancelled')
  assert.equal(turnState('complete', rows).current, 'unavailable')
  start(3)
  end(3)
  assert.equal(turnState('running', rows).previous, 'unknown')
})

test('本地戳仅随状态和提交后的回执变化，不含内容或身份标识', () => {
  const { rows, start, add, end } = fixture()
  start()
  const first = turnState('running', rows)
  assert.equal(first.previous, 'none')
  add('assistant/message', undefined, { message: { content: '流式草稿' } }, true)
  add('assistant/message', undefined, { message: { content: [{ type: 'reasoning', text: '内部内容' }] } })
  add('session/title', undefined, { title: '用户姓名' })
  assert.deepEqual(turnState('running', rows), first)
  add('tool/result', undefined, { message: { toolCallId: '私有工具编号' } })
  const receipt = turnState('running', rows)
  assert.notEqual(receipt.stamp, first.stamp)
  assert.notEqual(turnState('approval', rows).stamp, receipt.stamp)
  add('assistant/message', undefined, { message: { content: '仅存本机的正文' } })
  const answer = turnState('running', rows)
  assert.notEqual(answer.stamp, receipt.stamp)
  assert.doesNotMatch(JSON.stringify(answer), /[\u4e00-\u9fff]|private-id/)
  end()
  assert.equal(turnState('complete', rows).previous, 'complete')
})

test('截断、跳号和未识别的结束原因都不能还原成更早的成功记录', () => {
  const { rows, start, end } = fixture()
  start(1)
  end(1)
  assert.equal(turnState('idle', rows.slice(1)).previous, 'unknown')
  start(3)
  assert.equal(turnState('running', rows).previous, 'unknown')
  assert.equal(turnState('running', rows.slice(3)).previous, 'unknown')
  end(3, 'interrupted')
  assert.equal(turnState('idle', rows).previous, 'unknown')
  start(4)
  assert.equal(turnState('running', rows).previous, 'unknown')
})

test('缺失电脑操作回执时不能仅凭宿主 completed 判为成功', () => {
  const { rows, start, add, end } = fixture()
  start(1, '打开百度')
  add('tool/call', 1, { name: 'cua_run_code', callId: 'local' })
  add('tool/result', 9, { message: { toolCallId: 'local' } })
  end(1)
  assert.equal(turnState('complete', rows).previous, 'unknown')
  start(2)
  assert.equal(turnState('running', rows).previous, 'unknown')
})

test('旧版无编号的半截历史不能当成首轮，重复帧也不能重复确认', () => {
  const { rows, start, add, end } = fixture()
  add('assistant/message', undefined, { message: { content: '缺失之前的事件' } })
  start()
  assert.equal(turnState('running', rows).previous, 'unknown')
  end()
  assert.equal(turnState('idle', rows).previous, 'complete')
  const second = fixture()
  second.start(1)
  second.end(1)
  second.start(1)
  second.end(1)
  assert.equal(turnState('idle', second.rows).previous, 'unknown')
})

test('已停止的一轮紧跟无来源重试时不借用旧结果', () => {
  const { rows, start, add, end } = fixture()
  start(1)
  end(1, 'aborted')
  add('turn/start', 2)
  add('user/message', 2, { source: { kind: 'retry', rpcId: 'private-retry' }, content: [] })
  rows[rows.length - 1].event.surfaceOp = 'append'
  end(2)
  assert.equal(turnState('idle', rows).previous, 'unknown')
})
