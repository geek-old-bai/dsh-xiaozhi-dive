// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { readSetting } from '../settings-storage.ts'

export const desktopTimingKey = 'dsh-xiaozhi-dive.desktop-timings.v1'
const limit = 50
type Store = Pick<Storage, 'getItem' | 'setItem'>
type Outcome = 'completed' | 'failed' | 'cancelled'
const metrics = [
  'classifiedMs', // local routing, if measured before submission
  'acceptedMs', // submit to the first evidence of acceptance (ack or user/message)
  'queueMs', // acceptance to matching user/message
  'firstToolMs', // user/message to first CUA call
  'firstReturnMs', // user/message to first CUA result, including errors
  'waitingMs', // union of intervals spent waiting for a user decision
  'runMs', // user/message to turn end, including waitingMs, excluding queueMs
] as const
type Metric = (typeof metrics)[number]
type Sample = Partial<Record<Metric, number>> & { failed: number; cancelled: number; toolFailed: number }
const flags = ['failed', 'cancelled', 'toolFailed'] as const
const fields = new Set<string>([...metrics, ...flags])
const valid = (n: unknown): n is number =>
  typeof n === 'number' && n >= 0 && n <= Number.MAX_SAFE_INTEGER / limit

function local(): Store | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return
  }
}
function sample(value: unknown): value is Sample {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const v = value as Sample
  return (
    Object.keys(v).every((k) => fields.has(k)) &&
    flags.every((k) => v[k] === 0 || v[k] === 1) &&
    v.cancelled + v.failed <= 1 &&
    metrics.every((k) => v[k] === undefined || (valid(v[k]) && Number.isSafeInteger(v[k]))) &&
    v.acceptedMs !== undefined &&
    v.queueMs !== undefined &&
    v.waitingMs !== undefined &&
    v.runMs !== undefined &&
    v.waitingMs <= v.runMs &&
    (v.firstToolMs === undefined || v.firstToolMs <= v.runMs) &&
    (v.firstReturnMs === undefined ||
      (v.firstToolMs !== undefined && v.firstReturnMs >= v.firstToolMs && v.firstReturnMs <= v.runMs))
  )
}
function read(store?: Store): Sample[] {
  try {
    const raw = store && readSetting(store, desktopTimingKey)
    if (raw && raw.length < 32_768) {
      const rows: unknown = JSON.parse(raw)
      if (Array.isArray(rows) && rows.length <= limit && rows.every(sample)) return rows
    }
  } catch {
    // Diagnostics must never block a call.
  }
  return []
}
function write(store: Store | undefined, rows: Sample[]) {
  try {
    store?.setItem(desktopTimingKey, JSON.stringify(rows))
  } catch {
    // No fallback to logs, the network or session storage.
  }
}
export function resetDesktopTimings(store = local()) {
  write(store, [])
}

/** Last 50 observed terminal turns. Missing stages have no percentile. */
export function desktopTimingStats(store = local()) {
  const rows = read(store)
  const count = (key: (typeof flags)[number]) => rows.reduce((sum, row) => sum + row[key], 0)
  const failed = count('failed'),
    cancelled = count('cancelled')
  const durations = {} as Record<Metric, { n: number; p50?: number; p95?: number }>
  for (const key of metrics) {
    const values = rows
      .map((row) => row[key])
      .filter(valid)
      .sort((a, b) => a - b)
    const n = values.length
    durations[key] = n
      ? { n, p50: values[Math.ceil(n * 0.5) - 1], p95: values[Math.ceil(n * 0.95) - 1] }
      : { n }
  }
  return {
    n: rows.length,
    completed: rows.length - failed - cancelled,
    failed,
    cancelled,
    toolFailed: count('toolFailed'),
    durations,
  }
}

type Request = { sent: number; accepted?: number; classifiedMs?: number }
type Active = {
  id: string
  start: number
  wait?: number
  waiting: number
  calls: number
  row: Sample
}

/** Per session. Identifiers and raw monotonic clock values never enter storage. */
export class DesktopTimings {
  #now: () => number
  #store?: Store
  #last = 0
  #queue = new Map<string, Request>()
  #active?: Active
  constructor(now = () => performance.now(), store = local()) {
    this.#now = now
    this.#store = store
  }
  #time() {
    try {
      const t = this.#now()
      if (valid(t) && t >= this.#last) return (this.#last = t)
    } catch {
      // Invalid or reset clocks invalidate intervals, never report them as instant.
    }
    this.clear()
    return
  }
  submitted(id: string, classifiedMs: number | undefined) {
    if (!id || this.#queue.has(id) || this.#active?.id === id) return
    const sent = this.#time()
    if (sent === undefined) return
    if (this.#queue.size >= 128) this.#queue.delete(this.#queue.keys().next().value!)
    this.#queue.set(id, { sent, classifiedMs: valid(classifiedMs) ? Math.round(classifiedMs) : undefined })
  }
  accepted(id: string) {
    const item = this.#queue.get(id)
    if (item && item.accepted === undefined) item.accepted = this.#time()
  }
  started(id: string) {
    if (id === this.#active?.id) return
    this.#active = undefined
    const item = this.#queue.get(id)
    if (!item) return
    this.#queue.delete(id)
    const start = this.#time()
    if (start === undefined) return
    const accepted = item.accepted ?? start
    this.#active = {
      id,
      start,
      waiting: 0,
      calls: 0,
      row: {
        classifiedMs: item.classifiedMs,
        acceptedMs: Math.round(accepted - item.sent),
        queueMs: Math.round(start - accepted),
        failed: 0,
        cancelled: 0,
        toolFailed: 0,
      },
    }
  }
  pending(wait: boolean) {
    const a = this.#active
    if (!a || wait === (a.wait !== undefined)) return
    const t = this.#time()
    if (t === undefined) return
    if (a.wait !== undefined) a.waiting += t - a.wait
    a.wait = wait ? t : undefined
  }
  tool() {
    const a = this.#active
    if (!a) return
    const t = this.#time()
    if (t === undefined) return
    a.calls++
    a.row.firstToolMs ??= Math.round(t - a.start)
  }
  returned(ok: boolean) {
    const a = this.#active
    if (!a?.calls) return
    const t = this.#time()
    if (t === undefined) return
    a.calls--
    a.row.firstReturnMs ??= Math.round(t - a.start)
    if (!ok) a.row.toolFailed = 1
  }
  finish(outcome: Outcome) {
    const a = this.#active
    if (!a) return
    this.#active = undefined
    const end = this.#time()
    if (end === undefined) return
    a.row.runMs = Math.round(end - a.start)
    a.row.waitingMs = Math.round(a.waiting + (a.wait === undefined ? 0 : end - a.wait))
    a.row.failed = Number(outcome === 'failed')
    a.row.cancelled = Number(outcome === 'cancelled')
    const rows = read(this.#store)
    rows.push(a.row)
    write(this.#store, rows.slice(-limit))
  }
  drop(id: string) {
    this.#queue.delete(id)
  }
  clear() {
    this.#last = 0
    this.#active = undefined
    this.#queue.clear()
  }
}
