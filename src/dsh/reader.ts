// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

/** Speak only a bounded prefix of the public answer. A partial sentence, a code
 * block or a URL is never sent to a voice while still under construction. */
export function speechParts(raw: string, final: boolean) {
  const parts: string[] = []
  // Strip links and inline code before splitting sentences. A question mark
  // inside a query string must never make the rest of the URL audible.
  const visible = raw
    .slice(0, 600)
    .split('\u0060\u0060\u0060', 1)[0]
    .replace(/\u0060[^\u0060]*(?:\u0060|$)/gu, ' ')
    .replace(/\[([^\]\n]{1,100})\]\([^)\n]*(?:\)|$)/gu, '$1')
    .replace(/(?:https?:\/\/|www\.)[^\s。！？，；]+|[^\s，。！？]+@[^\s，。！？]+/giu, ' ')
  let offset = 0
  function add(s: string) {
    const clean = s
      .replace(/[\w-]{28,}|[0-9]{8,}/gu, ' ')
      .replace(/[#*_>~|\u0060]/gu, ' ')
      .replace(/\s+/gu, ' ')
      .trim()
    if (!clean || !/[a-z0-9\p{Script=Han}]/iu.test(clean)) return
    for (let i = 0; i < clean.length; i += 110) parts.push(clean.slice(i, i + 110))
  }
  for (const boundary of visible.matchAll(/[。？！\n!?]|[.](?=\s)/gu)) {
    const end = boundary.index + 1
    add(visible.slice(offset, end))
    offset = end
  }
  if (final) add(visible.slice(offset))
  return parts
}

type Play = (text: string, signal: AbortSignal) => Promise<void>
export class AnswerReader {
  #recent: { text: string; until: number }[] = []
  // AEC is the primary defence. Also ignore recognisable playback tails
  // from speakers when voice is being forwarded without a confirmation.
  echo(raw: string) {
    const phrase = speechKey(raw)
    return (
      !!phrase &&
      this.#recent.some(
        ({ text, until }) =>
          until >= performance.now() && (text === phrase || (phrase.length >= 4 && text.includes(phrase))),
      )
    )
  }
  #job?: AbortController
  #play: Play
  #notify: () => void
  #queue: string[] = []
  #emitted: string[] = []
  #speaking = false
  constructor(play: Play, notify: () => void) {
    this.#play = play
    this.#notify = notify
  }
  get speaking() {
    return this.#speaking
  }
  get enabled() {
    return !!this.#job
  }
  start() {
    this.stop()
    this.#job = new AbortController()
  }
  stop() {
    this.#job?.abort()
    this.#job = undefined
    this.#queue = []
    this.#emitted = []
    if (this.#speaking) {
      this.#speaking = false
      this.#notify()
    }
  }
  accept(text: string, final: boolean) {
    const job = this.#job
    if (!job) return
    const parts = speechParts(text, final)
    // A replacement attempt must not keep speaking the superseded tail.
    if (this.#emitted.some((s, i) => parts[i] !== s)) {
      this.stop()
      return
    }
    this.#queue.push(...parts.slice(this.#emitted.length))
    this.#emitted = final ? [] : parts
    if (!this.#speaking && this.#queue.length) void this.#run(job)
  }
  async #run(job: AbortController) {
    this.#speaking = true
    this.#notify()
    try {
      while (!job.signal.aborted && this.#queue.length) {
        const phrase = this.#queue.shift()!
        const entry = { text: speechKey(phrase), until: Infinity }
        this.#recent = [...this.#recent.slice(-2), entry]
        try {
          await this.#play(phrase, job.signal)
        } finally {
          entry.until = performance.now() + 2600
        }
      }
    } catch {
      if (job === this.#job) this.stop()
    } finally {
      if (job === this.#job) {
        this.#speaking = false
        this.#notify()
      }
    }
  }
}

function speechKey(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]/gu, '')
}
