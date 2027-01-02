// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { sightRequest, type WindowSight } from '../tasks/dsh/sight.ts'

export const controlLabels = {
  next: '下一页按钮',
  save: '保存按钮',
  search: '搜索框',
} as const
export type ControlQuery = keyof typeof controlLabels

// Only answer an existence question. State, location, colour and whether a
// control works are different questions, as are requests to take a screenshot.
export function controlQuery(text: string, target: WindowSight): ControlQuery | undefined {
  if (
    target.edit ||
    target.title ||
    /截图|截取|截个|截一|截下|截屏|视觉|画面|操作|点击|打开|修改|然后|并且/u.test(text)
  )
    return
  const parsed = sightRequest(text)
  if (parsed?.kind !== 'window' || parsed.edit || parsed.title || parsed.app !== target.app) return
  const clean = (s: string) => s.normalize('NFKC').replace(/\s+/gu, '').toLowerCase()
  const body = clean(text).replace(
    /^(?:(?:你好小智|小智|请你|请|麻烦你|麻烦|帮我|现在),?){0,5}(?:看看|查看|看一下|看下|检查|核对|观察|确认一下)(?:一下)?/u,
    '',
  )
  const app = clean(target.app)
  if (!app || !body.startsWith(app)) return
  const match =
    /^(?:的)?窗口(?:里|里面|中|内|上)?,?(?:有没有|是否有|有)(下一页按钮|保存按钮|搜索框)(?:吗|呢)?[。.!?]?$/u.exec(
      body.slice(app.length),
    )
  return (Object.keys(controlLabels) as ControlQuery[]).find((key) => controlLabels[key] === match?.[1])
}
