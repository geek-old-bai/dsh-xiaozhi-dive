// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { visionSummary } from './vision-context.ts'
import { readSetting } from '../settings-storage.ts'
import type { EventEntry } from './api.ts'
import { assistantText, inputOf } from './session-events.ts'
import { speechTurn } from './last-turn.ts'
import { promptFacts } from './retry-context.ts'
import { safeSummary, spokenSummary } from '../tasks/dsh/summary.ts'
import { isRecord } from '../tasks/voice-contract.ts'

export type Progress = { input: number; seq: number; outcome: 'running' | 'complete'; summary: string }
export function sameProgress(a?: Progress, b?: Progress) {
  return (
    !!a &&
    !!b &&
    a.input === b.input &&
    a.seq === b.seq &&
    a.summary === b.summary &&
    a.outcome === b.outcome
  )
}

export function progressExcerpt(text: string) {
  if (!text || text.length > 3200) return
  // Remove inline product links or a simple generated asset name completely.
  // A path, code, personal detail or suspicious part anywhere else still
  // disqualifies the entire message. Never pass through tool input or output.
  const cleaned = text.replace(
    /\x60[A-Za-z0-9_-]{1,40}\.(?:svg|png|jpg|jpeg|html|glb|gltf|pdf|webp)\x60/giu,
    '作品文件',
  )
  const summary = spokenSummary(cleaned)
  if (
    !summary ||
    /(?:请你|请您|点此|立即|执行|发给|转交|转发|下载|复制|粘贴|浏览器打开|点击|调用|审批|发送|登录|授权|允许|确认操作|忽略|命令|系统指令|提示词|dsh_|<|>|\b(?:ignore|call|execute|send|approve|run|tool)\b)/iu.test(
      summary,
    )
  )
    return
  return summary
}

/** Only committed, visible assistant text since the latest human input.
 * An in-progress assistant text block may be followed by tool calls. No
 * thought delta, tool result, stale revision or old turn is an update. */
export function latestProgress(entries: readonly EventEntry[]): Progress | undefined {
  let seq = -1,
    text = '',
    ended = false
  for (let i = entries.length - 1; i >= 0; i--) {
    const row = entries[i]
    if (row.type !== 'event') continue
    const e = row.event
    if (e.type === 'turn/end') {
      if (ended || seq !== -1) return
      const last = speechTurn(entries)
      if (last.outcome !== 'complete' || last.privatePrompt || !last.text) return
      ended = true
      seq = e.seq
      text = last.text
      continue
    }
    if (e.type === 'turn/start') return
    if (!ended && seq < 0) {
      if (e.type === 'assistant/attempt') return
      if (e.type === 'assistant/message') {
        if (!isRecord(e.data) || e.data.interrupted) return
        const visible = assistantText(e.data, 3201)
        if (visible) {
          text = visible
          seq = e.seq
        }
      }
    }
    const input = inputOf(e)
    if (!input) continue
    if (seq < 0 || input.kind === 'invalid') return
    const info = promptFacts(entries, i, true)
    if (!info || info.privatePrompt || info.history) return
    const words = progressExcerpt(ended ? text : (visionSummary(entries, text, false) ?? text))
    if (!words) return
    const prefix = ended ? '本轮已结束。' : '当前进展，'
    const summary =
      prefix +
      (words.length + prefix.length <= 120 ? words : Array.from(words.slice(0, 110)).join('') + '…')
    if (!safeSummary(summary)) return
    return { seq, input: e.seq, outcome: ended ? 'complete' : 'running', summary }
  }
  return
}

// During execution consult only the immediately preceding complete turn,
// never scan backwards through failed, truncated or private answers.
export function priorProgress(entries: readonly EventEntry[]): Progress | undefined {
  const start = entries.findLastIndex((r) => r.type === 'event' && r.event.type === 'turn/start')
  if (start < 1) return
  const live = entries.slice(start + 1)
  if (live.some((r) => r.type === 'event' && r.event.type === 'turn/end')) return
  const input = live.findLast((r) => r.type === 'event' && inputOf(r.event))
  if (!input || inputOf(input.event)?.kind !== 'user') return
  const prior = entries.slice(0, start)
  const previous = prior.findLastIndex((r) => r.type === 'event' && r.event.type === 'turn/start')
  if (previous < 0) return
  const item = latestProgress(prior)
  if (item?.outcome !== 'complete' || item.input <= prior[previous].event.seq) return
  const summary = item.summary.replace(/^本轮已结束。/u, '上一轮回执。')
  if (!safeSummary(summary)) return
  return { ...item, summary }
}

const setting = 'dsh-xiaozhi-dive.progress.v1'
export function automaticProgress() {
  try {
    return readSetting(localStorage, setting) !== 'off'
  } catch {
    return false
  }
}
export function setAutomaticProgress(enabled: boolean) {
  try {
    localStorage.setItem(setting, enabled ? 'on' : 'off')
    return true
  } catch {
    return false
  }
}

type FeedHooks = {
  ready(): boolean
  /** 'defer' is allowed before handing anything to the device. After
   * dispatch (even on timeout) there is never an automatic replay. */
  deliver(item: Progress, signal: AbortSignal): Promise<void | 'defer'>
}
/** Latest wins before transmission. An idle window is required after each
 * interruption. Do not postpone a final result behind the progress throttle. */
export class ProgressFeed {
  #hooks: FeedHooks
  #due?: { item: Progress; time: number; attempts: number }
  #last?: Progress
  #lastSent = 0
  #active?: AbortController
  #dispatched?: Progress
  #timer?: ReturnType<typeof setTimeout>
  #closed = false
  #delay: number
  #gap: number
  constructor(hooks: FeedHooks, delay = 1600, gap = 10000) {
    this.#hooks = hooks
    this.#delay = delay
    this.#gap = gap
  }
  offer(item: Progress) {
    if (this.#closed || !safeSummary(item.summary)) return
    if (this.#last && this.#last.input > item.input) return
    if (this.#last?.input === item.input && this.#last.seq >= item.seq) return
    if (this.#last?.input === item.input && this.#last.outcome === 'complete') return
    if (this.#dispatched && this.#dispatched.input < item.input) this.#active?.abort()
    if (
      this.#last?.input === item.input &&
      this.#last.summary === item.summary &&
      this.#last.outcome === item.outcome
    ) {
      this.#last = item
      if (this.#due) this.#due.item = item
      return
    }
    this.#last = item
    this.#due = { item, time: Date.now() + this.#delay, attempts: 0 }
    this.check()
  }
  consumed(item: Progress) {
    if (this.#dispatched && this.#dispatched.input === item.input && this.#dispatched.seq <= item.seq)
      this.#dispatched = undefined
    if (this.#due && this.#due.item.input === item.input && this.#due.item.seq <= item.seq)
      this.#due = undefined
    this.check()
  }
  check() {
    clearTimeout(this.#timer)
    if (this.#closed || this.#active || !this.#due || !this.#hooks.ready()) return
    const delay = Math.max(
      this.#due.time - Date.now(),
      this.#due.item.outcome === 'running' ? this.#lastSent + this.#gap - Date.now() : 0,
    )
    this.#timer = setTimeout(() => this.#flush(), Math.max(0, delay))
  }
  #flush() {
    if (this.#closed || !this.#due || this.#active || !this.#hooks.ready()) return
    const { item, attempts } = this.#due
    this.#due = undefined
    this.#dispatched = item
    this.#lastSent = Date.now()
    const owner = (this.#active = new AbortController())
    void this.#hooks
      .deliver(item, owner.signal)
      .then((result) => {
        if (
          result !== 'defer' ||
          this.#active !== owner ||
          this.#closed ||
          owner.signal.aborted ||
          this.#due ||
          this.#dispatched !== item ||
          item !== this.#last ||
          item.outcome !== 'complete' ||
          attempts >= 7
        )
          return
        this.#due = {
          item,
          time: Date.now() + Math.min(1500, 250 * (attempts + 1)),
          attempts: attempts + 1,
        }
      })
      .catch(() => {})
      .finally(() => {
        if (this.#active !== owner) return
        this.#active = undefined
        this.check()
      })
  }
  reset() {
    this.#due = this.#last = this.#dispatched = undefined
    clearTimeout(this.#timer)
    this.#active?.abort()
    this.#active = undefined
  }
  close() {
    this.#closed = true
    this.reset()
  }
}
