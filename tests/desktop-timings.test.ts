// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DesktopTimings,
  desktopTimingKey,
  desktopTimingStats,
  resetDesktopTimings,
} from '../src/dsh/desktop-timings.ts'

function setup() {
  const store = {
    raw: '',
    getItem(k: string) {
      if (k === 'dsh-xiaozhi-skydive.desktop-timings.v1') return null
      assert.equal(k, desktopTimingKey)
      return this.raw || null
    },
    setItem(k: string, raw: string) {
      assert.equal(k, desktopTimingKey)
      this.raw = raw
    },
  }
  let t = 0
  return {
    store,
    timer: new DesktopTimings(() => t, store),
    at: (now: number) => {
      t = now
    },
    stats: () => desktopTimingStats(store),
  }
}

test('分开统计提交、排队、首个 CUA 调用与返回，授权等待只算一次', () => {
  const { timer, at, stats, store } = setup()
  const id = 'xz-desktop-local-private-id'
  timer.submitted(id, 2.2)
  at(8)
  timer.accepted(id)
  at(10)
  timer.accepted(id)
  timer.pending(true)
  at(20)
  timer.started(id)
  timer.returned(false)
  at(21)
  timer.pending(true)
  at(22)
  timer.pending(true)
  at(26)
  timer.pending(false)
  at(30)
  timer.tool()
  at(40)
  timer.tool()
  at(50)
  timer.returned(true)
  at(53)
  timer.returned(false)
  timer.pending(true)
  at(70)
  timer.finish('failed')
  timer.finish('completed')
  assert.deepEqual(JSON.parse(store.raw), [
    {
      classifiedMs: 2,
      acceptedMs: 8,
      queueMs: 12,
      firstToolMs: 10,
      firstReturnMs: 30,
      waitingMs: 22,
      runMs: 50,
      failed: 1,
      cancelled: 0,
      toolFailed: 1,
    },
  ])
  assert.equal(stats().failed, 1)
  assert.equal(stats().toolFailed, 1)
  assert.ok(!store.raw.includes(id))
})

test('用户事件比 RPC 先到，排队的另一个任务保持独立，不把未调用的工具当零毫秒', () => {
  const { timer, at, stats } = setup()
  timer.submitted('A', undefined)
  at(3)
  timer.started('A')
  at(5)
  timer.submitted('B', undefined)
  at(6)
  timer.accepted('B')
  at(15)
  timer.started('A')
  timer.finish('completed')
  at(20)
  timer.started('B')
  timer.accepted('A')
  timer.drop('A')
  timer.started('A-foreign')
  timer.finish('failed')
  const totals = stats()
  assert.equal(totals.completed, 1)
  assert.equal(totals.failed, 0)
  assert.equal(totals.n, 1)
  assert.equal(totals.durations.acceptedMs.p50, 3)
  assert.equal(totals.durations.queueMs.p50, 0)
  assert.equal(totals.durations.runMs.p50, 12)
  assert.deepEqual(totals.durations.classifiedMs, { n: 0 })
  assert.deepEqual(totals.durations.firstToolMs, { n: 0 })
  assert.deepEqual(totals.durations.firstReturnMs, { n: 0 })
})

test('并行提交的 ID 分别计时，先结束的结果不会被迟到的接受通知重复统计', () => {
  const { timer, at, store } = setup()
  timer.submitted('A', 1)
  at(2)
  timer.started('A')
  at(4)
  timer.submitted('B', 3)
  at(11)
  timer.accepted('B')
  at(20)
  timer.finish('completed')
  at(30)
  timer.started('B')
  timer.accepted('A')
  timer.drop('A')
  at(35)
  timer.finish('failed')
  timer.finish('completed')
  const rows = JSON.parse(store.raw)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[1], {
    classifiedMs: 3,
    acceptedMs: 7,
    queueMs: 19,
    runMs: 5,
    waitingMs: 0,
    failed: 1,
    cancelled: 0,
    toolFailed: 0,
  })
})

test('删掉未提交的请求，释放会话不串接后来的回执，也不覆盖真实取消结果', () => {
  const { timer, at, stats } = setup()
  timer.submitted('rejected', 1)
  timer.drop('rejected')
  timer.started('rejected')
  timer.finish('failed')
  timer.submitted('queued', 1)
  timer.submitted('active', 1)
  timer.started('active')
  timer.clear()
  timer.finish('failed')
  timer.started('queued')
  timer.finish('completed')
  assert.equal(stats().n, 0)
  timer.submitted('live', 0)
  timer.started('live')
  timer.tool()
  timer.drop('live')
  at(86_400_000 * 30)
  timer.finish('cancelled')
  timer.returned(false)
  timer.finish('failed')
  timer.clear()
  const totals = stats()
  assert.equal(totals.n, 1)
  assert.equal(totals.cancelled, 1)
  assert.equal(totals.toolFailed, 0)
  assert.equal(totals.durations.firstToolMs.p95, 0)
  assert.equal(totals.durations.firstReturnMs.n, 0)
  assert.equal(totals.durations.runMs.p95, 86_400_000 * 30)
})

test('只保留最近 50 条无标识样本，按阶段实际出现次数取中位与 P95，支持清空', () => {
  const { timer, at, stats, store } = setup()
  for (let i = 1; i <= 55; i++) {
    at(i * 100)
    timer.submitted(String(i), i % 2 === 0 ? i : undefined)
    timer.started(String(i))
    at(i * 100 + i)
    timer.finish(i <= 5 ? 'failed' : 'completed')
  }
  assert.equal(stats().completed, 50)
  assert.equal(stats().failed, 0)
  assert.deepEqual(stats().durations.runMs, { n: 50, p50: 30, p95: 53 })
  assert.deepEqual(stats().durations.classifiedMs, { n: 25, p50: 30, p95: 52 })
  resetDesktopTimings(store)
  assert.equal(stats().n, 0)
})

test('异常计时、损坏数据和存储不可用不会阻塞任务或透传旧文本', () => {
  const { timer, at, stats, store } = setup()
  for (const invalid of [-1, 4, NaN, Infinity]) {
    at(5)
    timer.submitted('bad', 3)
    timer.started('bad')
    at(invalid)
    timer.finish('completed')
    assert.equal(stats().n, 0)
  }
  at(0)
  timer.submitted('ok', Number.NaN)
  timer.started('ok')
  timer.finish('completed')
  assert.equal(stats().durations.classifiedMs.n, 0)
  const [row] = JSON.parse(store.raw)
  for (const raw of [
    '{',
    '[]',
    '[null]',
    JSON.stringify([{ ...row, runMs: -1 }]),
    JSON.stringify([{ ...row, text: 'private' }]),
  ]) {
    store.raw = raw
    assert.equal(stats().n, 0)
  }
  timer.submitted('next', 1)
  timer.started('next')
  timer.finish('completed')
  assert.ok(!store.raw.includes('private'))
  const blocked = {
    getItem(): never {
      throw Error('blocked')
    },
    setItem(): never {
      throw Error('quota')
    },
  }
  const t = new DesktopTimings(() => 0, blocked)
  t.submitted('test', 0)
  t.started('test')
  t.finish('completed')
  resetDesktopTimings(blocked)
  assert.equal(desktopTimingStats(blocked).n, 0)
})
