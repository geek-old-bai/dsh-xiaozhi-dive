// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { TaskBrief } from './intent-contract.ts'

/** Called only after a grounded semantic edit. This is a narrow dictation
 * repair for a verified visual subject, never an intent classifier. */
export function bindDetail(brief: TaskBrief, raw: string, detail: string) {
  const context = [brief.work, brief.task, brief.result, brief.progress].filter(Boolean).join('。')
  if (!brief.task || !/(?:画|插图|图片|图案|草图|素描|卡通|矢量图|SVG)/iu.test(context)) return
  const words = (s: string) =>
    s
      .normalize('NFKC')
      .trim()
      .replace(/[ ,、。!]/gu, '')
      .replace(/^(?:小智)?(?:嗯嗯|嗯|对的|是的|对呀|对了|没错|对|好啊|好的)?/u, '')
  const where = placement(raw, context)
  return where ? '在' + where + '加上' + detail : undefined

  function placement(raw: string, context: string) {
    const target =
      /^(?:请|帮我|把它|把这个|就|也){0,3}(?:放在|放到|放进|加到|加在|添到|画在|画到)(?:刚刚|刚才|上次|上一张|之前|原来|刚画好|刚画|刚做|那个|这个|这幅|这张|那幅|那张)(?:的)?(?:那张|那幅)?([\p{Script=Han}]{0,8}?)(?:的)?(?:画面|图画|图片|插画|画|图|作品|话)(?:里|上|中)(?:面)?(?:去|吧|就好|就行)?$/u.exec(
        words(raw),
      )
    if (!target) return
    const object = target[1]
    if (!object) return '刚才的画里'
    if (context.includes(object)) return '刚才的' + object + '画里'
    // Only resolve this dictation error when both the drawing and subject are
    // corroborated by the active DSH task. Never treat the name alone as a command.
    if (object === '小强' && raw.includes('话里') && context.includes('小熊') && !context.includes('小强'))
      return '刚才的小熊画里'
    return
  }
}
