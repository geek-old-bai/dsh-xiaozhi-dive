// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { Playback } from '#core/audio/playback.ts'
import type { speech } from '#core/voice-client.ts'
type Step = { text: string; english?: boolean; slow?: boolean; reading?: boolean }
/** A remote reader may take ownership of the whole step. Returning false keeps
 * the local Windows/Web Speech path; true means the caller must not fall back,
 * even when one remote channel failed. */
export type NarratorRemote = (text: string, signal: AbortSignal) => Promise<boolean>

/** No cloud fallback. Use only installed local voices and degrade to paced captions. */
export class Narrator {
  enabled = true
  #silence?: () => void
  #cache = new Map<string, string>()
  #playback?: () => Playback | undefined
  #requireReference: boolean
  #notify: (value: string) => void
  #speech: typeof speech
  #remote?: NarratorRemote
  #localVoice?: () => 'system' | 'kokoro'
  constructor(
    notify: (value: string) => void,
    speak: typeof speech,
    remote?: NarratorRemote,
    localVoice?: () => 'system' | 'kokoro',
    playback?: () => Playback | undefined,
    requireReference = false,
  ) {
    this.#requireReference = requireReference
    this.#playback = playback
    this.#speech = speak
    this.#notify = notify
    this.#remote = remote
    this.#localVoice = localVoice
  }
  setEnabled(on: boolean) {
    this.enabled = on
    if (!on) this.#silence?.()
  }
  async speak(step: Step, signal: AbortSignal) {
    if (signal.aborted) return
    if (this.enabled && this.#remote) {
      let handled = false
      try {
        handled = await this.#remote(step.text, signal)
      } catch {}
      if (signal.aborted) return
      if (handled) return
    }
    if (step.reading && this.enabled && /[a-z]/i.test(step.text)) {
      // Use local voices for the English snippets and the Chinese instructions.
      for (const part of step.text.split(/([A-Za-z][A-Za-z ',!?\.]*[A-Za-z.!?])/g)) {
        const text = part.trim()
        if (signal.aborted || !this.enabled) return
        if (/[a-z\p{Script=Han}]/iu.test(text))
          await this.speak({ text, english: /^[A-Za-z]/.test(text) }, signal)
      }
      return
    }
    const lang = step.english ? 'en-US' : 'zh-CN'
    let engine: 'kokoro' | undefined
    try {
      if (this.#localVoice?.() === 'kokoro') engine = 'kokoro'
    } catch {}
    const key = lang + (step.slow ? '-' : '') + (engine ?? 'system') + '\0' + step.text
    let data = this.#cache.get(key)
    let failure: string | undefined
    if (this.enabled && !data) {
      const result = await this.#speech(
        {
          op: 'speak',
          text: step.text,
          language: lang,
          slow: step.slow,
          ...(engine ? { engine } : {}),
        },
        signal,
      )
      if (signal.aborted) return
      if (result.ok && result.data) {
        data = result.data
        if (this.#cache.size >= 16) this.#cache.delete(this.#cache.keys().next().value!)
        this.#cache.set(key, data)
      } else if (!result.ok && result.message) failure = result.message
    }
    if (signal.aborted) return
    return await new Promise<void>((resolve) => {
      let complete = false,
        clip: HTMLAudioElement | undefined,
        source: MediaElementAudioSourceNode | undefined,
        reading = false,
        timer = 0
      const cleanup = () => {
        source?.disconnect()
        source = undefined
        if (clip) {
          clip.onended = clip.onerror = null
          clip.pause()
          clip.removeAttribute('src')
          clip = undefined
        }
        if (reading) {
          reading = false
          window.speechSynthesis?.cancel()
        }
        window.clearTimeout(timer)
      }
      const done = () => {
        if (complete) return
        complete = true
        this.#silence = undefined
        cleanup()
        signal.removeEventListener('abort', done)
        resolve()
      }
      const caption = () => {
        if (complete) return
        cleanup()
        timer = window.setTimeout(
          done,
          Math.max(900, Math.min(step.english ? 2200 : 4000, step.text.length * (step.english ? 90 : 143))),
        )
      }
      const failed = () => {
        if (complete) return
        this.#notify(failure ?? '当前使用字幕讲解')
        caption()
      }
      signal.addEventListener('abort', done, { once: true })
      this.#silence = caption
      if (!this.enabled) {
        caption()
        return
      }
      timer = window.setTimeout(done, 18000)
      if (data) {
        clip = new Audio('data:audio/wav;base64,' + data)
        // Give local AEC the same samples that reach the speakers.
        const playback = this.#playback?.()
        if (playback?.context.state === 'running') {
          try {
            source = playback.context.createMediaElementSource(clip)
            source.connect(playback.bus)
          } catch {
            failed()
            return
          }
        }
        clip.onended = done
        clip.onerror = failed
        void clip.play().catch(failed)
        return
      }
      // Browser speech synthesis cannot provide an echo reference for an
      // open official microphone. Keep the text local when no WAV is ready.
      if (this.#requireReference && this.#playback?.()?.context.state === 'running') {
        failed()
        return
      }
      const synth = window.speechSynthesis
      const voice = synth
        ?.getVoices()
        .find((v) => v.localService && v.lang.toLowerCase().startsWith(lang.split('-')[0]))
      if (!voice) {
        failed()
        return
      }
      try {
        const utterance = new SpeechSynthesisUtterance(step.text)
        utterance.voice = voice
        utterance.lang = lang
        utterance.rate = step.slow ? 0.68 : 0.93
        utterance.onend = done
        utterance.onerror = () => {
          if (reading) failed()
        }
        reading = true
        synth.speak(utterance)
      } catch {
        failed()
      }
    })
  }
  clear() {
    this.#cache.clear()
  }
  dispose() {
    this.#silence?.()
    this.#cache.clear()
  }
}
