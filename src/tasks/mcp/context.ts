// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { isRecord } from '../voice-contract.ts'

export type TurnContext = {
  session: 'first' | 'same' | 'switched' | 'unavailable'
  current: 'idle' | 'running' | 'approval' | 'sending' | 'complete' | 'failed' | 'cancelled' | 'unavailable'
  previous: 'none' | 'complete' | 'failed' | 'cancelled' | 'unknown'
  changed: boolean
}

const sessions = {
  first: '首次关联',
  same: '同一会话',
  switched: '会话已切换，勿沿用旧对象',
  unavailable: '会话不可用',
}
const states = {
  idle: '空闲',
  running: '执行中',
  approval: '等待用户确认',
  sending: '提交中',
  complete: '已完成',
  failed: '未完成',
  cancelled: '已取消',
  unavailable: '状态不可用',
}
const previous = { none: '无', complete: '已完成', failed: '未完成', cancelled: '已取消', unknown: '未知' }
const next: Record<TurnContext['current'], string> = {
  idle: '先问目标',
  running: '查进度或补充要求',
  approval: '请用户在电脑确认',
  sending: '等回执，不重发',
  complete: '看结果或续改',
  failed: '查原因，不重试',
  cancelled: '等新指令',
  unavailable: '请核对会话',
}

export function isTurnContext(raw: unknown): raw is TurnContext {
  return (
    isRecord(raw) &&
    Object.keys(raw).length === 4 &&
    ['session', 'current', 'previous', 'changed'].every((key) => Object.hasOwn(raw, key)) &&
    typeof raw.session === 'string' &&
    Object.hasOwn(sessions, raw.session) &&
    typeof raw.current === 'string' &&
    Object.hasOwn(states, raw.current) &&
    typeof raw.previous === 'string' &&
    Object.hasOwn(previous, raw.previous) &&
    typeof raw.changed === 'boolean'
  )
}

// This response can reach the device before transcription. Never interpolate
// renderer text or treat a previous task's state as a receipt for this turn.
export function contextReply(raw: unknown): string {
  const guidance =
    '仅指定或须用电脑才转交。其余先查自身能力。平时不播报状态。状态含摘要用 dsh_status，摘要或结果用 dsh_result。'
  if (!isTurnContext(raw) || raw.session === 'unavailable') return '当前会话不可用。' + guidance
  const last = (raw.session === 'switched' ? '，新会话上一轮' : '，上轮') + previous[raw.previous]
  return (
    sessions[raw.session] +
    '，当前' +
    states[raw.current] +
    last +
    (raw.changed ? '，状态有变化。' : '。') +
    '若问下一步，' +
    next[raw.current] +
    '。' +
    guidance
  )
}
