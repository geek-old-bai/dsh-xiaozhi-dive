// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { mergeSpeech } from '../tasks/device/call-turn.ts'
import { partialCommand } from '../tasks/dsh/current-task.ts'
import { drawingSubject } from '../tasks/dsh/drawing-request.ts'
import { explicitHandoff, vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { sensitive } from '../tasks/dsh/summary.ts'
import { callControl } from '../tasks/dsh/speech.ts'
import { VoiceTurn } from './dispatch.ts'
import { desktopSettleMs, desktopLead, joinDesktop } from './desktop-fragment.ts'
import { desktopRequest } from './desktop-request.ts'
import { searchGuard } from './search-safety.ts'

export const continuationMs = 1100
type Fragment = {
  text: string
  next: number
  revision: number
  until: number
  feedback: boolean
  explicit: boolean
  listening: boolean
}

// Measure the pause up to the next microphone onset. ASR may deliver the noun
// seconds later. Nothing in this buffer can dispatch a task on a timer.
export class VoiceClauses {
  #part?: Fragment
  #timer?: ReturnType<typeof setTimeout>
  clear() {
    clearTimeout(this.#timer)
    this.#part = undefined
  }
  hold(
    text: string,
    turn: number,
    revision: number,
    options: {
      feedback?: boolean
      explicit?: boolean
      expired?: () => void
    } = {},
  ) {
    this.clear()
    if (text.length > 120 || sensitive(text) || vetoAutomatic(text)) return
    const wait = options.feedback ? 6500 : continuationMs
    const part = (this.#part = {
      text: text.trim().replace(/[，,、。…!！.\s]+$/u, ''),
      next: turn + 1,
      revision,
      until: performance.now() + wait,
      feedback: !!options.feedback,
      explicit: !!options.explicit,
      listening: false,
    })
    this.#timer = setTimeout(() => {
      if (part !== this.#part) return
      this.clear()
      options.expired?.()
    }, wait)
  }
  begin(turn: number, revision: number) {
    const part = this.#part
    if (!part) return
    if (part.next !== turn || part.revision !== revision || performance.now() >= part.until)
      return this.clear()
    clearTimeout(this.#timer)
    part.listening = true
    part.until = performance.now() + 6000
    this.#timer = setTimeout(() => this.clear(), 6000)
  }
  take(raw: string, turn: number, revision: number) {
    const part = this.#part
    this.clear()
    if (
      !part?.listening ||
      part.next !== turn ||
      part.revision !== revision ||
      performance.now() >= part.until ||
      !raw.trim()
    )
      return
    // An expired/mismatched prefix must not consume a new turn. With a
    // live search prefix the rejected suffix must not fall into the model.
    const desktop = desktopLead(part.text)
    if (desktop && searchGuard(part.text + '，' + raw)) return { withdrawn: true } as const
    if (/[?？]/u.test(raw) || sensitive(raw) || vetoAutomatic(raw)) return
    // Cross-turn joins are narrower than incremental ASR captions. In
    // particular, an approval, a new verb or a control is never a noun slot.
    if (desktop) {
      if (
        /^(?:谢谢|好的|好吧|你好|小智|知道了|不用|算了|先别|同意|可以|允许|确认|取消|打断|停止|等一下|我想问)/u.test(
          raw.trim(),
        )
      )
        return
      const joined = joinDesktop(part.text, raw)
      if (!joined || !desktopRequest(joined)) return
      return { text: joined, explicit: part.explicit }
    }
    if (!part.feedback && !raw.startsWith(part.text) && !drawingSubject(raw)) return
    const merged = mergeSpeech(part.text, raw)
    if (merged !== part.text && merged.startsWith(part.text))
      return { text: merged, explicit: part.explicit }
    if (part.feedback && merged !== part.text) return { text: merged, explicit: false }
  }
}

export function unfinishedClause(text: string) {
  return !/[?？]/u.test(text) && (partialCommand(text.trim().replace(/[…]+$/u, '')) || desktopLead(text))
}

// A sidebar snapshot can change several times while the server is still
// transcribing. Allow a correction before committing a desktop action.
type PanelVoice = Parameters<VoiceTurn['update']>[0]
export class SidebarSpeech {
  #turn: VoiceTurn
  #pending?: { text: string; cancel: boolean; desktop: boolean }
  #caption?: { snapshot: string; text: string }
  #timer?: ReturnType<typeof setTimeout>
  constructor(phase: PanelVoice['phase']) {
    this.#turn = new VoiceTurn(phase)
  }
  clear() {
    this.#caption = undefined
    clearTimeout(this.#timer)
    this.#pending = undefined
  }
  // Client 0.6.9 exposes display snapshots. A non-verbatim revision is
  // appended to the previous snapshot, even when it repeats the full STT.
  // Recover just that update, including ones received before speech ends.
  #read(snapshot: string) {
    const prev = this.#caption
    if (prev?.snapshot === snapshot || prev?.text === '') return prev.text
    let text = snapshot.trim()
    if (prev) {
      const appended = snapshot.startsWith(prev.snapshot)
      const part = appended ? snapshot.slice(prev.snapshot.length) : snapshot
      text = joinDesktop(prev.text, part, appended) ?? text
    }
    this.#caption = { snapshot, text }
    return text
  }
  update(s: PanelVoice, begin: (fragment?: string) => void, dispatch: (text: string) => void) {
    const prior = this.#pending
    if (s.typed || ['idle', 'connecting', 'permission', 'preparing'].includes(s.phase)) this.clear()
    const first = this.#turn.update(s, () => {
      this.clear()
      if (prior && !prior.cancel && !prior.desktop) dispatch(prior.text)
      begin(prior?.desktop && desktopLead(prior.text) ? prior.text : undefined)
    })
    if (!s.typed && s.phase === 'hearing') {
      if (s.userText.trim()) this.#read(s.userText)
      return
    }
    if (!first && !this.#pending) return
    const text = this.#read(s.userText)
    if (!text) return this.clear()
    if (this.#pending?.text === text) return
    clearTimeout(this.#timer)
    this.#pending = undefined
    const cancel = callControl(text).kind === 'cancel'
    const desktop = desktopSettleMs(text)
    const handoff = explicitHandoff(text)
    const partial = unfinishedClause(handoff?.kind === 'send' ? handoff.text : text)
    if (!cancel && !partial && !desktop) {
      this.clear()
      return dispatch(text)
    }
    const held = (this.#pending = { text, cancel, desktop: !!desktop })
    this.#timer = setTimeout(
      () => {
        if (this.#pending !== held) return
        this.clear()
        dispatch(text)
      },
      cancel ? 680 : (desktop ?? 180),
    )
  }
}
