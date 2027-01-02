// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { voicePost } from '#core/voice-client.ts'
import { OTA_CHANNEL } from '#core/official-contract.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import { preferencePrefix } from '../settings-storage.ts'

export const visionPath = OTA_CHANNEL + '/dive-vision-models'
export const visionTag = 'xiaozhi-dive-vision-v1'
export const choiceKey = preferencePrefix + 'windowVision'
export const modelKey = (choice: unknown): choice is string =>
  typeof choice === 'string' && /^[a-f0-9]{32}$/u.test(choice)
const valid = (choice: string) =>
  ['auto', 'controls', 'ocr', 'dialogue'].includes(choice) || modelKey(choice)

// One atomic value binds opt-in to a specific primary model. Previous plain
// settings remain single-model choices and never inherit review permission.
function preference(): { choice: string; consent?: string } {
  try {
    const choice = globalThis.localStorage.getItem(choiceKey) ?? 'controls'
    if (valid(choice)) return { choice }
    const stored = /^review:([a-f0-9]{32}):([a-f0-9]{32})$/u.exec(choice)
    if (stored) return { choice: stored[1], consent: stored[2] }
  } catch {
    /* Do not guess a model when the preference is unavailable. */
  }
  return { choice: 'controls' }
}
export const readChoice = () => preference().choice
export function fallbackAllowed(choice: string) {
  const saved = preference()
  return saved.choice === choice && !!saved.consent
}
function persist(value: string) {
  const previous = preference()
  try {
    globalThis.localStorage.setItem(choiceKey, value)
    if (previous.consent)
      void voicePost(
        visionPath,
        visionTag,
        { op: 'revoke', consent: previous.consent },
        undefined,
        2000,
      ).catch(() => undefined)
    return globalThis.localStorage.getItem(choiceKey) === value
  } catch {
    return false
  }
}
export function saveChoice(choice: string) {
  return valid(choice) && persist(choice)
}
export function setFallback(choice: string, enabled: boolean) {
  if (!modelKey(choice) || choice !== readChoice()) return false
  const id = enabled ? crypto.randomUUID().replaceAll('-', '') : ''
  return persist(enabled ? 'review:' + choice + ':' + id : choice)
}

// Registration is local to the DSH host. A queued or copied RPC id alone
// must never be enough to opt a screenshot into a second model.
export function registerReview(id: string, session: string, text: string) {
  const choice = inspectionChoice(id)
  if (!modelKey(choice)) return
  const saved = preference()
  if (!saved.consent || saved.choice !== choice) return
  const msg = { op: 'review', id, session, text, consent: saved.consent }
  return voicePost(visionPath, visionTag, msg, undefined, 1500)
    .catch(() => undefined)
    .then(() => preference().consent === saved.consent)
}
export async function choices(signal: AbortSignal): Promise<readonly { key: string; label: string }[]> {
  const reply = await voicePost(visionPath, visionTag, { op: 'models' }, signal, 11000)
  if (!reply.ok || !Array.isArray(reply.items)) throw Error('Vision model list unavailable')
  return reply.items
    .slice(0, 512)
    .flatMap((row) =>
      isRecord(row) &&
      modelKey(row.key) &&
      typeof row.label === 'string' &&
      row.label.length <= 256 &&
      !/[\p{Cc}\p{Cf}]/u.test(row.label)
        ? [{ key: row.key, label: row.label }]
        : [],
    )
}

// An opaque catalog key can only select a configured model. Never put
// credentials, provider URLs, file paths or a screenshot into an RPC id.
export function inspectionChoice(id: unknown) {
  if (typeof id !== 'string') return
  return /^xz-look-(auto|controls|ocr|[a-f0-9]{32})-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.exec(
    id,
  )?.[1]
}
