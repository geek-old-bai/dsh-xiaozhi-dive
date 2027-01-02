// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { explicitHandoff, vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { callControl } from '../tasks/dsh/speech.ts'
import { browserPrefix, opener, page, requestBody, search, siteSearch } from './desktop-intent.ts'
import { desktopRequest } from './desktop-request.ts'

const stem = (text: string) => text.trim().replace(/[，,、。…!！.\s]+$/u, '')
function payload(text: string) {
  const handoff = explicitHandoff(text)
  return handoff?.kind === 'send' ? handoff.text : text
}

// Recognize an empty object slot, never a target. The completed sentence
// still passes through the normal desktop parser and DSH permission checks.
function slot(raw: string) {
  if (!raw || raw.length > 120 || /[?？\p{C}]/u.test(raw) || vetoAutomatic(raw)) return
  const body = requestBody(stem(raw))
  const via = browserPrefix.exec(body)
  const action = body.slice(via?.[0].length ?? 0)
  if (via && !action) return 'lead'
  const opening = opener.exec(action + ' ')
  if (opening) {
    const rest = action.slice(opening[0].length)
    if (!rest) return 'lead'
    const follow = /^(.+?) *(?:[,、] *)?(?:然后|接着|再|并)? *(搜.*|查找|查一下|查一查)$/u.exec(rest)
    if (follow && page.test(follow[1]) && search.exec(follow[2])?.[0] === follow[2]) return 'lead'
    return 'other'
  }
  const site = siteSearch(body)
  if (site) return site.query ? 'other' : 'lead'
}

export function desktopLead(raw: string) {
  return slot(raw) === 'lead'
}

export function desktopCaption(text: string) {
  const body = payload(text)
  const state = slot(body)
  if (state === 'lead') return state
  if (desktopRequest(body)) return 'ready'
  return state
}

// undefined means this is a different kind of conversation. An empty
// result discards a withdrawn or conflicting desktop caption for this turn.
export function joinDesktop(before: string, incoming: string) {
  const kind = desktopCaption(before)
  if (!kind) return
  const first = stem(before)
  const raw = incoming.trim()
  const next = stem(raw)
  if (!next || next.replace(/…+/gu, '') === first || first.endsWith(next)) return before
  const cumulative = raw.startsWith(first)
  const suffix = (cumulative ? raw.slice(first.length) : raw).replace(/^[，,、。….\s]+/u, '')
  const space = /[a-z]$/iu.test(first) && /^[a-z]/iu.test(suffix) ? ' ' : ''
  const whole = kind !== 'lead' && cumulative ? raw : first + space + (kind === 'lead' ? suffix : raw)
  if (
    !suffix ||
    vetoAutomatic(suffix) ||
    callControl(suffix).kind !== 'draft' ||
    /^(?:[?？]|不|别|先别|我?说错|撤回|收回|改口|改成|换成|还是|或[者是]|批准|确认|拒绝|no\b|wait\b|cancel\b|never mind\b)/iu.test(
      suffix,
    ) ||
    (!cumulative && explicitHandoff(suffix))
  )
    return ''
  if (!cumulative && desktopCaption(suffix)) {
    const combined = desktopCaption(whole)
    if (combined !== 'lead' && combined !== 'ready') return ''
  }
  // Unknown apps and longer sequences still need the ordinary semantic
  // route. Never dispatch just the recognized first part of the sentence.
  return whole
}
