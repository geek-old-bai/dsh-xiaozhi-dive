// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { browserRequest } from '../tasks/dsh/speech.ts'
import { desktopId } from './desktop-request.ts'
import { sensitive } from '../tasks/dsh/summary.ts'
import { historyNote } from '../tasks/dsh/recall.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import type { EventEntry, SessionEvent } from './api.ts'
import { assistantText, inputOf } from './session-events.ts'

// Mirror the DSH continuation projection for reading existing events only.
// The host alone decides whether a retry can be submitted.
const recoverable = new Set([
  'RATE_LIMIT',
  'SERVER',
  'TIMEOUT',
  'TRANSPORT',
  'EMPTY_RESPONSE',
  'STREAM_CLOSED',
  'INVALID_TOOL_ARGUMENTS',
])

function facts(data: Record<string, unknown>, withText: boolean) {
  const prompt = assistantText({ message: { content: data.content } }, 3201) || assistantText(data, 3201)
  const history = prompt.endsWith(historyNote)
  const question = history ? prompt.slice(0, -historyNote.length) : prompt
  const opaque =
    Array.isArray(data.content) &&
    data.content.some((p) => !isRecord(p) || p.type !== 'text' || typeof p.text !== 'string')
  return {
    history,
    browser:
      !history &&
      (!!browserRequest(prompt, true) || (isRecord(data.source) && desktopId(data.source.rpcId))),
    privatePrompt: withText && (opaque || prompt.length > 3200 || sensitive(question)),
  }
}

function turnOf(event: SessionEvent) {
  return isRecord(event.data) ? event.data.turn : undefined
}

/** Return only local decisions about the original request. Never substitute
 * the failed turn's id, text, files, permissions or tool receipts in the new
 * turn. Walk whole turns (not adjacent rows) so inbox events between turns
 * and repeated manual continuations are harmless. */
export function promptFacts(rows: readonly EventEntry[], at: number, withText = false) {
  if (!rows[at]) return
  const current = rows[at].event
  const request = inputOf(current)
  if (!isRecord(current.data) || !request || request.kind === 'invalid') return
  if (request.kind === 'user') return facts(current.data, withText)

  const ids = new Set([request.rpcId])
  let pos = at - 1
  let seq = current.seq
  const previous = () => {
    while (pos >= 0) {
      const row = rows[pos--]
      if (row.type !== 'event') continue
      if (row.event.seq >= seq) return
      seq = row.event.seq
      return row.event
    }
    return undefined
  }
  // A retry is the input of a new turn, never a steer inside an old one.
  let start = previous()
  while (start && start.type !== 'turn/start') {
    if (
      inputOf(start) ||
      start.type === 'turn/end' ||
      start.type.startsWith('assistant/') ||
      start.type.startsWith('tool/')
    )
      return
    start = previous()
  }
  while (start) {
    let end = previous()
    while (end && end.type !== 'turn/end') {
      if (inputOf(end) || /^(turn|step|assistant|tool)\//.test(end.type)) return
      end = previous()
    }
    if (!end || !isRecord(end.data) || !isRecord(end.data.reason)) return
    const { kind, error } = end.data.reason
    if (
      kind !== 'error' ||
      !isRecord(error) ||
      typeof error.code !== 'string' ||
      !recoverable.has(error.code)
    )
      return
    const prior = turnOf(end),
      next = turnOf(start)
    if (typeof prior !== 'number' || !Number.isSafeInteger(prior) || prior < 0 || next !== prior + 1) return

    let failed = false
    let admitted: SessionEvent | undefined
    let row = previous()
    while (row && row.type !== 'turn/start') {
      if (row.type === 'turn/end') return
      if (row.type === 'assistant/attempt') {
        if (turnOf(row) !== prior) return
        failed = true
      }
      // Only the last request step can authorize continuation.
      if (!failed && (row.type === 'assistant/message' || row.type === 'step/start')) return
      if (inputOf(row)) {
        if (admitted || !failed || row.surfaceOp !== 'append') return
        admitted = row
      }
      row = previous()
    }
    if (!row || turnOf(row) !== prior || !admitted || !isRecord(admitted.data)) return
    const original = inputOf(admitted)
    if (!original || original.kind === 'invalid') return
    if (original.rpcId) {
      if (ids.has(original.rpcId)) return
      ids.add(original.rpcId)
    }
    if (original.kind === 'user') {
      const { content } = admitted.data
      if (
        !Array.isArray(content) ||
        !content.some(
          (p) => isRecord(p) && p.type === 'text' && typeof p.text === 'string' && p.text.trim(),
        )
      )
        return
      return facts(admitted.data, withText)
    }
    start = row
  }
  return undefined
}
