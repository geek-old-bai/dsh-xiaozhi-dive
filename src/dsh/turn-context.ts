// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { TurnContext } from '../tasks/mcp/context.ts'
import type { Outcome } from '../tasks/mcp/contract.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import type { EventEntry } from './api.ts'
import { lastTurn } from './last-turn.ts'
import { promptFacts } from './retry-context.ts'
import { assistantText, inputOf } from './session-events.ts'

type Current = TurnContext['current']
type Previous = TurnContext['previous']
type TurnState = { current: Current; previous: Previous; stamp: string }

function snapshot(current: Current, previous: Previous, seq = -1): TurnState {
  return { current, previous, stamp: `${current}:${previous}:${seq}` }
}

function startBefore(entries: readonly EventEntry[], limit: number) {
  for (let i = limit - 1; i >= 0; i--) {
    if (entries[i].type === 'event' && entries[i].event.type === 'turn/start') return i
  }
  return -1
}

function taskRow(row: EventEntry) {
  return row.type === 'event' && /^(turn|tool|assistant|user)\//.test(row.event.type)
}

// A committed receipt can advance the local stamp even when the session
// remains busy. Never key it on a prompt, a tool id or a partial stream.
function frame(entries: readonly EventEntry[], start: number, limit: number) {
  const data = entries[start].event.data
  if (!isRecord(data)) return
  const turn = data.turn
  if (turn !== undefined && (typeof turn !== 'number' || !Number.isSafeInteger(turn) || turn < 0)) return
  let seq = -1
  let end = -1
  let input = -1
  for (let i = start; i < limit; i++) {
    const row = entries[i]
    if (row.type !== 'event') continue
    const e = row.event
    const request = inputOf(e)
    if (!request && !['turn/start', 'turn/end', 'tool/result', 'assistant/message'].includes(e.type))
      continue
    if (!isRecord(e.data)) return
    // Late receipts from other numbered turns have no bearing on this one.
    if (
      e.data.turn !== turn &&
      (e.data.turn !== undefined || e.type === 'turn/end' || e.type === 'tool/result')
    )
      continue
    if (!Number.isSafeInteger(e.seq) || e.seq <= seq || request?.kind === 'invalid') return
    if (end >= 0) {
      if (e.type === 'tool/result') continue
      return
    }
    if (request) input = i
    if (e.type === 'turn/end') end = i
    if (e.type !== 'assistant/message' || assistantText(e.data, 1)) seq = e.seq
  }
  return { turn, seq, start, end, input }
}

/** Only the current binding's immediately preceding terminal turn is eligible.
 * No lookup in other sessions or fallback to an older successful answer. */
export function turnState(status: Outcome, entries: readonly EventEntry[]): TurnState {
  if (
    status !== 'idle' &&
    status !== 'running' &&
    status !== 'approval' &&
    status !== 'sending' &&
    status !== 'complete' &&
    status !== 'failed' &&
    status !== 'cancelled'
  )
    return snapshot('unavailable', 'unknown')
  const active = status === 'running' || status === 'approval' || status === 'sending'
  const unknown = (seq?: number) => snapshot(status === 'complete' ? 'unavailable' : status, 'unknown', seq)
  const start = startBefore(entries, entries.length)
  if (start < 0) {
    return entries.some(taskRow) || (!active && status !== 'idle') ? unknown() : snapshot(status, 'none')
  }
  const newest = frame(entries, start, entries.length)
  if (!newest) return unknown()
  const { seq } = newest
  const open = newest.end < 0
  if (open && !active) return unknown(seq)
  const prior = startBefore(entries, start)
  if (prior < 0 && open) {
    const partial = entries.slice(0, start).some(taskRow)
    return partial || (newest.turn ?? 1) > 1 ? unknown(seq) : snapshot(status, 'none', seq)
  }
  const before = prior < 0 ? undefined : frame(entries, prior, start)
  if (prior >= 0 && (!before || before.end < 0 || before.seq >= entries[start].event.seq))
    return unknown(seq)
  if (before?.turn !== undefined && newest.turn !== undefined && before.turn >= newest.turn)
    return unknown(seq)
  if (open && newest.turn !== undefined && (before?.turn === undefined || newest.turn !== before.turn + 1))
    return unknown(seq)
  const closed = open ? before : newest
  if (!closed || closed.end < 0 || closed.input < 0) return unknown(seq)
  // Only retries need earlier frames to recover the original request's
  // computer requirements. Otherwise copy at most one turn, never the log.
  const retry = inputOf(entries[closed.input].event)?.kind === 'retry'
  if (retry && !promptFacts(entries, closed.input)) return unknown(seq)
  const { outcome } = lastTurn(entries.slice(retry ? 0 : closed.start, closed.end + 1))
  if (outcome !== 'complete' && outcome !== 'failed' && outcome !== 'cancelled') return unknown(seq)
  if (!active && status !== 'idle' && status !== outcome) return unknown(seq)
  return snapshot(status, outcome, seq)
}
