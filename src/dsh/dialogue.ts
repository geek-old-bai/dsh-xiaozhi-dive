// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { isRecord } from '../tasks/voice-contract.ts'
import type { SessionEvent } from './api.ts'

// Only explicitly presented model text is eligible. Never read tool arguments,
// hidden deliberation, tool output, provider diagnostics or arbitrary event data.
export function assistantChunk({ type, data, seq }: SessionEvent) {
  if (
    type !== 'assistant/live-chunk' ||
    !Number.isFinite(seq) ||
    !isRecord(data) ||
    typeof data.attemptId !== 'string' ||
    !data.attemptId ||
    !isRecord(data.chunk)
  )
    return
  const chunk = data.chunk
  if (chunk.type !== 'text-delta' || typeof chunk.text !== 'string' || !chunk.text) return
  return { id: data.attemptId, text: chunk.text.slice(0, 3200), seq }
}

function plainLine(text: string) {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '')
    .trim()
    .slice(0, 3200)
}

export function joinCaption(previous: string, next: string) {
  const part = plainLine(next)
  if (!part || previous.endsWith(part)) return previous
  if (part.startsWith(previous)) return part
  const gap = /[a-z0-9.,!?]$/i.test(previous) && /^[a-z0-9]/i.test(part) ? ' ' : ''
  return (previous + gap + part).slice(0, 3200)
}

export type Prompt = {
  request: {
    answer: (payload: { answers: { id: string; selected: string[]; custom?: string }[] }) => Promise<void>
  }
  id: string
  text: string
  options: string[]
}
export function simpleQuestion(value: unknown, sessionId: string): Prompt | undefined {
  if (
    !isRecord(value) ||
    value.kind !== 'question' ||
    value.sessionId !== sessionId ||
    value.review != null ||
    typeof value.answer !== 'function' ||
    !Array.isArray(value.questions) ||
    value.questions.length !== 1
  )
    return
  const q: unknown = value.questions[0]
  if (
    !isRecord(q) ||
    q.intent != null ||
    q.multiSelect ||
    q.detail ||
    typeof q.question !== 'string' ||
    !q.question.trim() ||
    q.question.length > 400 ||
    typeof q.id !== 'string' ||
    !q.id ||
    // CUA permission and first-use requests are never free-text questions,
    // even on clients that omit the presentation intent.
    q.id.startsWith('cua-') ||
    q.id.length > 120
  )
    return
  const rows = q.options ?? []
  if (!Array.isArray(rows) || rows.length > 6) return
  const options: string[] = []
  for (const option of rows) {
    if (
      !isRecord(option) ||
      option.description ||
      typeof option.label !== 'string' ||
      !option.label.trim() ||
      option.label.length > 72 ||
      plainLine(option.label) !== option.label ||
      options.includes(option.label)
    )
      return
    options.push(option.label)
  }
  return { request: value as Prompt['request'], id: q.id, text: plainLine(q.question), options }
}

export function questionAnswer(prompt: Prompt, text: string) {
  text = text.trim()
  if (!text || text.length > 480) return
  const answer = prompt.options.includes(text)
    ? { id: prompt.id, selected: [text] }
    : { id: prompt.id, selected: [], custom: text }
  return { answers: [answer] }
}
