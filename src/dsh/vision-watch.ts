// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { WindowSight } from '../tasks/dsh/sight.ts'
import { locationQuery, watching } from './control-request.ts'

export const maxWatchSeconds = 10

// Only an explicit bounded observation may extend the usual three checks.
// Strip the time clause, never the app name, label or a second instruction.
// Use the same parse for execution and for validating the spoken receipt.
export function locateRequest(raw: string, target: WindowSight) {
  let text = raw
    .normalize('NFKC')
    .trim()
    .replace(/[。.!? ]+$/u, '')
  const watch = watching(text)
  let watchMs: number | undefined
  if (watch && /(?:\d|[零一二两三四五六七八九十百半几]) *(?:秒|分钟|小时)/u.test(text)) {
    if (text.match(/持续观察|等一等/u)?.[0] !== '持续观察') return 'watchLimit'
    const tail =
      /(?:, *|(?<=是否出现|出现了没|在哪里|在哪儿|在哪) *)(?:最多|持续|观察)? *([1-9]|10|[一二两三四五六七八九十]) *秒(?:钟)?$/u
    const middle =
      /(?<=窗口) *,? *(?:最多)? *([1-9]|10|[一二两三四五六七八九十]) *秒(?:钟)? *(?:, *(?:(?:看看|看一下|检查) *)?|(?:看看|看一下|检查) *)/u
    const duration = tail.exec(text) ?? middle.exec(text)
    if (!duration) return 'watchLimit'
    const numeral = duration[1].replace('两', '二')
    const seconds = Number(numeral) || '零一二三四五六七八九十'.indexOf(numeral)
    if (seconds < 1 || seconds > maxWatchSeconds) return 'watchLimit'
    text = text.slice(0, duration.index) + text.slice(duration.index + duration[0].length)
    if (/(?:秒|分钟|小时)/u.test(text)) return 'watchLimit'
    watchMs = seconds * 1000
  }
  const items = locationQuery(text, target)
  if (items) return { items, watch, watchMs }
}
