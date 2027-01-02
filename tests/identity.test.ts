// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { readSetting } from '../src/settings-storage.ts'
import { positionKey, readPosition } from '../src/call-position.ts'
import { setIntentModel, useIntentModel } from '../src/dsh/intent-client.ts'
import { automaticProgress, setAutomaticProgress } from '../src/dsh/progress.ts'
import { resetStats, routeStats, traceRoute } from '../src/dsh/route-stats.ts'
import { desktopTimingStats, resetDesktopTimings } from '../src/dsh/desktop-timings.ts'
import { toolCall } from '../src/dsh/session-events.ts'

const previous = 'dsh-xiaozhi-skydive.'
const current = 'dsh-xiaozhi-dive.'

test('XiaozhiDive keeps local-only intent, opt-outs and resets independent of the preview', (t) => {
  const data = new Map<string, string>()
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v)
    },
  }
  const orig = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store })
  t.after(() => {
    if (orig) Object.defineProperty(globalThis, 'localStorage', orig)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  data.set(previous + 'intent.v1', 'local')
  data.set(previous + 'progress.v1', 'off')
  data.set(previous + 'call-position.v1', '{"x":0.3,"y":0.6}')
  data.set(
    previous + 'desktop-timings.v1',
    JSON.stringify([
      { acceptedMs: 5, queueMs: 10, waitingMs: 5, runMs: 80, failed: 0, cancelled: 0, toolFailed: 0 },
    ]),
  )
  const saved = routeStats()
  saved.counts.rule.n = 3
  data.set(previous + 'route-totals.v2', JSON.stringify(saved))
  const before = new Map(data)

  assert.equal(useIntentModel(), false)
  assert.equal(automaticProgress(), false)
  assert.deepEqual(readPosition(readSetting(store, positionKey)), { x: 0.3, y: 0.6 })
  assert.equal(desktopTimingStats(store).completed, 1)
  assert.equal(routeStats().counts.rule.n, 3)
  assert.deepEqual(data, before)

  setIntentModel(true)
  setAutomaticProgress(true)
  store.setItem(positionKey, '')
  resetDesktopTimings(store)
  traceRoute()('rule', 'status')
  assert.equal(routeStats().counts.rule.n, 4)
  resetStats()
  assert.equal(useIntentModel(), true)
  assert.equal(automaticProgress(), true)
  assert.equal(readPosition(readSetting(store, positionKey)), undefined)
  assert.equal(desktopTimingStats(store).n, 0)
  assert.equal(routeStats().counts.rule.n, 0)
  for (const [k, v] of before) {
    assert.equal(data.get(k), v)
    assert.ok(data.has(current + k.slice(previous.length)))
  }
})

test('the renamed scroll tool and archived scroll receipts both identify computer operations', () => {
  for (const name of ['xiaozhi_dive_scroll', 'skydive_scroll', 'xiaozhi_dive_open_app']) {
    assert.ok(toolCall({ name, callId: 'one' }).computer)
  }
  assert.equal(toolCall({ name: 'another_scroll', callId: 'two' }).computer, false)
})
