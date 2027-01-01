// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { desktopIntent } from './desktop-intent.ts'
import { personalDisclosure } from '../tasks/dsh/speech.ts'
import { sensitive } from '../tasks/dsh/summary.ts'

// A tag selects DSH-side planning hints. It does not authorize a tool.
export const desktopId = (value: unknown): value is string =>
  typeof value === 'string' && /^xz-desktop-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value)

export const missingPage = '未确认当前网页，请先说要打开哪个网站。'
export function desktopRequest(text: string) {
  const intent = desktopIntent(text)
  if (!intent || personalDisclosure(text)) return
  // A polite opening verb is sensitive for sharing in a summary. Here we
  // only match an exact user request locally, without rewriting its payload.
  if (sensitive(text.replace(/^请(?:你)?(?=打开|访问)/u, ''))) return
  return intent
}
