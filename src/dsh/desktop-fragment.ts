// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { explicitHandoff, vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { callControl } from '../tasks/dsh/speech.ts'
import { browserPrefix, opener, requestBody, siteSearch } from './desktop-intent.ts'
import { desktopRequest } from './desktop-request.ts'
import { page, restartSearch, search, searchGuard, searchTopicGuard } from './search-safety.ts'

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
    const follow =
      /^(.+?) *(?:[,、] *)?(?:然后|接着|再|并)? *(搜.*|查找|查一下|查一查|找一下|找一找|找)$/u.exec(rest)
    if (follow && page.test(follow[1]) && search.exec(follow[2])?.[0] === follow[2]) return 'lead'
    return 'other'
  }
  const site = siteSearch(body)
  if (site) return site.query ? 'other' : 'lead'
}

export function desktopLead(raw: string) {
  return slot(raw) === 'lead'
}

// A named calculator can pause before the expression or after an operator.
// Keep these fragments inside one microphone turn. In particular they are
// never a cross-turn desktopLead and cannot supply an app for a later number.
function calculationPart(raw: string) {
  if (raw.length > 120 || /[?？\p{C}]/u.test(raw)) return false
  const body = requestBody(stem(raw)).replaceAll(' ', '')
  return /^(?:用|使用|在|通过)(?:(?:电脑|系统)(?:上)?的?)?(?:刚才(?:打开)?的)?(?:计算器|Calculator)(?:上面?|里面?|中)?[,、]?(?:帮我|给我|替我)?(?:再)?(?:算算|计算|算|输入)?(?:一下|下)?(?:[负-]?[0-9零〇一二两三四五六七八九十百千点.]{1,9}(?:加上?|减去?|乘以?|除以?|[+×÷*x-])?)?$/iu.test(
    body,
  )
}

// The first apparently complete caption can still be a site name or the
// start of a search topic. Only settle within this microphone turn. Never
// promote a complete "open site" command into a cross-turn noun slot.
function inspectCaption(text: string) {
  const body = payload(text)
  const state = slot(body)
  if (state === 'lead') return { state, ms: 680 } as const
  const request = desktopRequest(body)
  if (request) {
    const ms =
      request.kind === 'open' && page.test(request.target ?? '')
        ? 560
        : request.kind === 'search' && !request.pages
          ? 380
          : 135
    return { state: 'ready', ms } as const
  }
  if (calculationPart(body)) return { state: 'other', ms: 680 } as const
  if (state) return { state, ms: 135 } as const
}

export function desktopCaption(text: string) {
  return inspectCaption(text)?.state
}

export function desktopSettleMs(text: string) {
  return inspectCaption(text)?.ms
}

// Comparison keys are never submitted. Keep offsets into the original STT
// so a changed spelling cannot mask a trailing correction or withdrawal.
function aligned(text: string) {
  let key = ''
  const offsets: number[] = []
  let index = 0
  for (const character of text) {
    const part = character
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[,、。 …]/gu, '')
    for (let n = 0; n < part.length; n++) offsets.push(index)
    key += part
    index += character.length
  }
  offsets.push(index)
  return { key, offsets }
}

// A partial may repeat a whole command or just the last words of a topic.
// Only overlap an existing search slot, never two different applications.
function searchRevision(first: string, raw: string) {
  if (first.length > 120 || raw.length > 120) return
  const old = aligned(first)
  let next = aligned(raw)
  if (!old.key || !next.key) return
  if (next.key.startsWith(old.key)) {
    const revised = desktopRequest(payload(raw))
    if (revised?.kind !== 'search' || revised.pages) return
    return { text: raw, rest: raw.slice(next.offsets[old.key.length]) }
  }
  const request = desktopRequest(payload(first))
  if (request?.kind !== 'search' || request.pages || !request.query || desktopCaption(raw)) return
  const topic = aligned(request.query).key
  if (!old.key.endsWith(topic)) return
  // A repeated search verb marks a restated topic. Do not turn a different
  // topic into extra search terms or a second command.
  const restart = restartSearch.exec(raw)
  if (restart) {
    raw = raw.slice(restart[0].length)
    next = aligned(raw)
    if (!next.key.startsWith(topic)) return false
  }
  // Do not collapse single-character repetitions in names such as 人人.
  for (let size = Math.min(topic.length, next.key.length); size >= (restart ? 1 : 2); size--) {
    if (!next.key.startsWith(topic.slice(-size))) continue
    const text = first.slice(0, old.offsets[old.key.length - size]) + raw
    const revised = desktopRequest(payload(text))
    if (revised?.kind !== 'search' || revised.target !== request.target || revised.pages) return
    return { text, rest: raw.slice(next.offsets[size]) }
  }
}

// undefined means this is a different kind of conversation. An empty
// result discards a withdrawn or conflicting desktop caption for this turn.
export function joinDesktop(before: string, incoming: string, fromPanel = false) {
  const kind = desktopCaption(before)
  if (!kind) return
  const first = stem(before)
  const raw = incoming.trim()
  const next = stem(raw)
  if (calculationPart(payload(first)) || desktopRequest(payload(first))?.action === 'calculate') {
    if (!next || first.endsWith(next)) return before
    const whole = raw.startsWith(first) ? raw : first + raw.replace(/^[，,、。….\s]+/u, '')
    const body = payload(whole)
    return desktopRequest(body)?.action === 'calculate' || calculationPart(body) ? whole : ''
  }
  if (searchGuard(raw) || (/[?？]/u.test(raw) && !desktopRequest(raw))) return ''
  if (!next || next.replace(/…+/gu, '') === first || first.endsWith(next)) return before
  const cumulative = raw.startsWith(first)
  const revision = !cumulative ? searchRevision(first, raw) : undefined
  if (revision === false) return ''
  const tail = revision?.rest ?? (cumulative ? raw.slice(first.length) : raw)
  const suffix = tail.replace(/^[，,、。….\s]+/u, '')
  if (revision && !suffix) return revision.text
  if (
    !suffix ||
    searchTopicGuard(suffix) ||
    vetoAutomatic(suffix) ||
    callControl(suffix).kind !== 'draft' ||
    /^(?:[?？]|不|别|先别|我?说错|撤回|收回|改口|改成|换成|还是|或[者是]|批准|确认|拒绝|no\b|wait\b|cancel\b|never mind\b)/iu.test(
      suffix,
    ) ||
    (!cumulative && !revision && explicitHandoff(suffix))
  )
    return ''
  if (revision) return revision.text
  if (!cumulative && kind === 'lead' && restartSearch.test(suffix)) {
    const restarted = first + '，' + suffix
    if (desktopRequest(payload(restarted))?.kind === 'search') return restarted
  }
  const space = fromPanel ? /^ +/u.test(incoming) : /[a-z]$/iu.test(first) && /^[a-z]/iu.test(suffix)
  const whole =
    kind !== 'lead' && cumulative ? raw : first + (space ? ' ' : '') + (kind === 'lead' ? suffix : raw)
  if (searchGuard(whole)) return ''
  if (!cumulative && desktopCaption(suffix)) {
    const combined = desktopCaption(whole)
    if (combined !== 'lead' && combined !== 'ready') return ''
  }
  // Unknown apps and longer sequences still need the ordinary semantic
  // route. Never dispatch just the recognized first part of the sentence.
  return whole
}
