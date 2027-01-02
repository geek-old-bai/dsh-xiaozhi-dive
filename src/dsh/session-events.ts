// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { isRecord } from '../tasks/voice-contract.ts'
import type { EventEntry, SessionEvent } from './api.ts'
import { batchEvidence } from './batch-receipt.ts'
import { batchTool } from './desktop-plan.ts'

// Some existing local histories have only the call id. In a numbered DSH
// turn, an id can be reused by another turn or step.
export function latestTurnNumber(entries: readonly EventEntry[]) {
  const data = entries.findLast((row) => row.type === 'event' && row.event.type === 'turn/start')?.event
    .data
  return isRecord(data) && typeof data.turn === 'number' ? data.turn : undefined
}

type Input = { kind: 'user'; rpcId?: string } | { kind: 'retry'; rpcId: string } | { kind: 'invalid' }
const nonempty = (v: unknown): v is string => typeof v === 'string' && !!v.trim()

/** Input boundaries are broader than ownership. A plain human message need
 * not have an RPC id. A broken retry still invalidates a previous utterance. */
export function inputOf({ type, data, surfaceOp }: SessionEvent): Input | undefined {
  if (type !== 'user/message' || !isRecord(data) || !isRecord(data.source)) return
  const { kind, rpcId } = data.source
  if (kind === 'user') return { kind, rpcId: nonempty(rpcId) ? rpcId : undefined }
  if (kind !== 'retry') return
  if (
    surfaceOp !== 'append' ||
    !nonempty(rpcId) ||
    !Array.isArray(data.content) ||
    data.content.length !== 0
  )
    return { kind: 'invalid' }
  return { kind, rpcId }
}

export function assistantText(data: unknown, limit = 3200) {
  if (!isRecord(data) || data.interrupted || !isRecord(data.message)) return ''
  const content = data.message.content
  // Deliberately omit reasoning, tool arguments, attachments and raw stream records.
  return (
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .filter((v) => isRecord(v) && v.type === 'text' && typeof v.text === 'string')
            .map((v) => v.text)
            .join('\n')
        : ''
  )
    .trim()
    .slice(0, limit)
}

/** Only the session's documented call name can identify a tool. */
export function toolCall(data: Record<string, unknown>) {
  const name = nonempty(data.name) ? data.name : undefined
  const id = nonempty(data.callId) ? data.callId : undefined
  // Saved task transcripts can still identify the previous scroll tool.
  const computer =
    name === 'cua' ||
    name === 'cua_run_code' ||
    name === 'xiaozhi_dive_open_app' ||
    name === batchTool ||
    name === 'xiaozhi_dive_scroll' ||
    name === 'skydive_scroll'
  return { name, id, computer }
}

/** A few saved file receipts only have message.source.callId. Never resolve
 * contradictory ids or treat a top-level id as a successful result. */
export function toolReceipt(data: Record<string, unknown>) {
  const message = isRecord(data.message) ? data.message : undefined
  const embedded = isRecord(message?.source) ? message.source.callId : undefined
  const id = message?.toolCallId ?? embedded
  const matched =
    nonempty(id) &&
    (embedded === undefined || embedded === id) &&
    (data.callId === undefined || data.callId === id)
  return {
    id: matched ? id : undefined,
    failed: !!data.error || !!message?.isError || !message,
    batch: batchEvidence(message?.content),
  }
}
