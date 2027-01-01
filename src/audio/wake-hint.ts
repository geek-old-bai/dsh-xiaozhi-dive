// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { Monitor } from '../tasks/service.ts'

/** No partial transcript or raw mic level leaves the local detector. */
export function wakeHint(word: string, result: Monitor['feedback']) {
  const say = '请单独说“' + word + '”'
  switch (result?.kind) {
    case 'hearing':
      return '听到声音了，正在等你说完。'
    case 'silent':
      return '暂未听到声音，请检查麦克风。' + say + '。'
    case 'weak':
      return '声音不够清晰，靠近麦克风说“' + word + '”。'
    case 'different':
      return '听到说话了，没认出唤醒词。' + say + '。'
    case 'short':
      return '声音太短了。' + say + '。'
    case 'long':
      return '这段声音太长了。' + say + '。'
    case 'miss':
      return (
        (result.percent ? '匹配 ' + result.percent + '%，需 ' + result.required + '%。' : '没有匹配到。') +
        say +
        '。'
      )
    default:
      return say + '，等“已唤醒”再说。'
  }
}
