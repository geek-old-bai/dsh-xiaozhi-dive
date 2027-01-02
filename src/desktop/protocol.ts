// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { OTA_CHANNEL } from '#core/official-contract.ts'
import { isRecord } from '../tasks/voice-contract.ts'

export const petPath = OTA_CHANNEL + '/dive-robot'
export const petTag = 'xiaozhi-dive-robot-v1'
export type Command = 'primary' | 'hangup' | 'hide'
const phases = [
  'off',
  'connecting',
  'armed',
  'listening',
  'thinking',
  'speaking',
  'muted',
  'error',
] as const
export type Pet = {
  state: (typeof phases)[number]
  active: boolean
  enabled: boolean
  dark: boolean
  label: string
  action: string
  hangup: string
  anchorX: number
  anchorY: number
}

// The native helper receives only short UI labels and normalized position.
// No DSH session id, prompt, transcription, window title or tool arguments.
export function isPet(v: unknown): v is Pet {
  return (
    isRecord(v) &&
    Object.keys(v).length === 9 &&
    phases.some((p) => v.state === p) &&
    [v.active, v.enabled, v.dark].every((a) => typeof a === 'boolean') &&
    [v.anchorX, v.anchorY].every((a) => typeof a === 'number' && a >= 0 && a <= 1) &&
    [v.label, v.action, v.hangup].every(
      (a) => typeof a === 'string' && a.length <= 96 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(a),
    )
  )
}
