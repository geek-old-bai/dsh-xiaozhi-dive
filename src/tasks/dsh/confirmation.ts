// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

/** Never match a cloud transcript for local draft confirmation. */
export const confirmWords = ['确认发送任务', '放弃这条任务'] as const
export function localRecognition(text: string, score: number) {
  const confirm = confirmWords.some((w) => text === w)
  return Number.isFinite(score) && score >= (confirm ? 0.9 : 0.68) ? text : ''
}
export type Confirmation = { started: number; text: string; steer: boolean }
export function decision(
  review: Confirmation,
  heard: string,
  now: number,
  current: string,
  running: boolean,
) {
  if (heard === '停止' || heard === '停' || heard === '关闭语音') return 'stop'
  if (heard === confirmWords[1]) return 'discard'
  if (
    heard !== confirmWords[0] ||
    now - review.started > 30000 ||
    now - review.started < 900 ||
    current !== review.text ||
    running !== review.steer
  )
    return 'retry'
  return 'submit'
}
