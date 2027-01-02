// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { isRecord } from '../tasks/voice-contract.ts'
import { safeSummary, sensitive } from '../tasks/dsh/summary.ts'
import { OTA_CHANNEL } from '#core/official-contract.ts'
import { isTurnContext, type TurnContext } from '../tasks/mcp/context.ts'
import type { AppView } from './app-context.ts'

// This private endpoint and its revision header must match existing panels.
export const intentPath = OTA_CHANNEL + '/skydive-intent'
export const intentTag = 'skydive-intent-v2'
export const intentDeadline = 3400
const labels = ['chat', 'edit', 'task', 'ask', 'status', 'cancel', 'unclear'] as const
export type RouteLabel = (typeof labels)[number]
export type TaskBrief = {
  state: 'empty' | 'running' | 'finished' | 'stopped' | 'unavailable'
  view?: 'browser' | 'searchResults' | AppView
  task?: string
  prior?: string
  result?: string
  progress?: string
  work?: string
}
export type Missing = 'intent' | 'target' | 'detail'
export type PendingIntent = { speech: string; missing: Missing }
export type IntentInput = {
  brief: TaskBrief
  speech: string
  pending?: PendingIntent
  context?: TurnContext
}
/** Optional suggestions refer only to user quotes and an allowlisted route.
 * Never substitute a generated prompt or invoke tools from this object. */
export type IntentStep = {
  goal: string
  object: string
  constraint: string
  candidate: 'dsh_chat' | 'dsh_steer'
}
export type Meaning = {
  steps?: IntentStep[]
  label: RouteLabel
  target: 'current' | 'session' | 'new' | 'none'
  action: string
  detail: string
  link: 'none' | 'action' | 'detail'
  missing: Missing | 'none'
}
export type Classification = Meaning | RouteLabel
/** An answer that fails provenance validation is not model unavailability.
 * It must never let a local action heuristic or an MCP hint take over. */
export function ungrounded(): Meaning {
  return { label: 'unclear', target: 'none', action: '', detail: '', link: 'none', missing: 'intent' }
}
export type Classify = (
  session: string,
  data: IntentInput,
  signal: AbortSignal,
) => Promise<Classification | undefined>

export function routeLabel(value: unknown): RouteLabel | undefined {
  return labels.find((v) => v === value)
}
export function safeInput(value: unknown): value is IntentInput {
  if (
    !isRecord(value) ||
    Object.keys(value).some((k) => !['brief', 'speech', 'pending', 'context'].includes(k))
  )
    return false
  if (value.context !== undefined && !isTurnContext(value.context)) return false
  if (value.pending !== undefined && !safePending(value.pending)) return false
  const { brief, speech } = value
  if (
    !isRecord(brief) ||
    typeof brief.state !== 'string' ||
    !['empty', 'running', 'finished', 'stopped', 'unavailable'].includes(brief.state)
  )
    return false
  for (const [key, v] of Object.entries(brief)) {
    if (key === 'state') continue
    if (key === 'view') {
      if (
        typeof v !== 'string' ||
        !['browser', 'searchResults', 'calculator', 'editor', 'spreadsheet'].includes(v) ||
        !brief.task ||
        (brief.state !== 'running' && brief.state !== 'finished')
      )
        return false
      continue
    }
    if (!['task', 'prior', 'result', 'progress', 'work'].includes(key) || !safeSummary(v)) return false
    if (
      brief.state === 'empty' ||
      brief.state === 'stopped' ||
      brief.state === 'unavailable' ||
      !brief.task ||
      ((key === 'result' || key === 'work') && brief.state !== 'finished') ||
      (key === 'progress' && brief.state !== 'running')
    )
      return false
  }
  return (
    typeof speech === 'string' &&
    !!speech.trim() &&
    speech.length <= 480 &&
    !/[\p{Cc}\p{Cf}]/u.test(speech) &&
    !sensitive(speech)
  )
}

export function safePending(value: unknown): value is PendingIntent {
  return (
    isRecord(value) &&
    Object.keys(value).length === 2 &&
    (value.missing === 'intent' || value.missing === 'target' || value.missing === 'detail') &&
    typeof value.speech === 'string' &&
    value.speech.length <= 120 &&
    safeSummary(value.speech)
  )
}
function excerpt(value: unknown, source?: string): value is string {
  return (
    typeof value === 'string' &&
    (value === '' ||
      (!!source &&
        value === value.trim() &&
        value.length <= 80 &&
        /[\p{L}\p{N}]/u.test(value) &&
        source.includes(value)))
  )
}
/** Check the wire format on both sides of the plugin route. A previous
 * action is eligible only in response to a specific missing-detail question.
 * The quotes attest to the origin of words. They are never run as commands. */
export function meaning(value: unknown, input: IntentInput): Meaning | undefined {
  if (!isRecord(value) || !safeInput(input)) return
  if (
    Object.keys(value).some(
      (k) => !['label', 'target', 'action', 'detail', 'link', 'missing', 'steps'].includes(k),
    )
  )
    return
  const { target, action, detail, link, missing } = value
  const label = routeLabel(value.label)
  if (
    !label ||
    (target !== 'current' && target !== 'session' && target !== 'new' && target !== 'none') ||
    (link !== 'none' && link !== 'action' && link !== 'detail') ||
    (missing !== 'none' && missing !== 'intent' && missing !== 'target' && missing !== 'detail')
  )
    return
  const { pending, speech } = input
  if (
    !excerpt(action, link === 'action' ? pending?.speech : speech) ||
    !excerpt(detail, link === 'detail' ? pending?.speech : speech)
  )
    return
  // A session edit identifies its own subject. Never import it from a previous
  // fragment or allow the model to supply a file, command or destination.
  if (label === 'status' || label === 'cancel') {
    if (
      target !== 'current' ||
      link !== 'none' ||
      missing !== 'none' ||
      !action ||
      !detail ||
      action === detail
    )
      return
  } else if (target === 'session') {
    if (
      label !== 'edit' ||
      link !== 'none' ||
      missing !== 'none' ||
      !action ||
      !detail ||
      detail === action
    )
      return
  } else if (label === 'chat') {
    if (target !== 'none' || link !== 'none' || missing !== 'none' || action || detail) return
  } else if (label === 'unclear') {
    if (missing === 'none' || link !== 'none') return
  } else {
    if (!action || missing !== 'none' || target !== (label === 'task' ? 'new' : 'current')) return
    if (label === 'task' && (!detail || detail === action)) return
    if (link !== 'none') {
      if (!pending || !detail || label === 'ask') return
      if (link === 'action' && pending.missing === 'intent') return
      if (link === 'detail' && pending.missing !== 'intent') return
    }
  }
  const result: Meaning = { label, target, action, detail, link, missing }
  if ('steps' in value) {
    // Suggestions only. The session bridge selects the actual operation at
    // dispatch and receives ONE original utterance, never model-written text.
    if (
      !Array.isArray(value.steps) ||
      value.steps.length < 1 ||
      value.steps.length > 4 ||
      !['task', 'edit', 'ask'].includes(label) ||
      link !== 'none' ||
      missing !== 'none'
    )
      return
    const steps: IntentStep[] = []
    for (const item of value.steps) {
      if (!isRecord(item) || Object.keys(item).length !== 4) return
      const { goal, object, constraint, candidate } = item
      if (
        !excerpt(goal, speech) ||
        !goal ||
        !excerpt(object, speech) ||
        !object ||
        object === goal ||
        !excerpt(constraint, speech) ||
        (candidate !== 'dsh_chat' && candidate !== 'dsh_steer') ||
        (candidate === 'dsh_steer' && input.brief.state !== 'running')
      )
        return
      steps.push({ goal, object, constraint, candidate })
    }
    result.steps = steps
  }
  return result
}
export function parseClassification(raw: unknown, input: IntentInput): Classification | undefined {
  if (typeof raw !== 'string') return meaning(raw, input)
  // A bare label from an older or custom adapter has no grounded target.
  // Only a no-op or a request for clarification is safe without evidence.
  const compact = routeLabel(raw)
  if (compact) return compact === 'chat' || compact === 'unclear' ? compact : undefined
  if (raw.length > 1200) return
  const value = /^```(?:json)?\s*(\{[\s\S]*\})\s*```$/iu.exec(raw)?.[1] ?? raw
  if (!value.startsWith('{') || !value.endsWith('}')) return
  try {
    return meaning(JSON.parse(value), input)
  } catch {
    return
  }
}
