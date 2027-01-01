// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { VoiceGate } from '../tasks/service.ts'
import { toBase64 } from '../tasks/native.ts'
import type { Confirmation } from '../tasks/dsh/confirmation.ts'

type Phase = 'off' | 'pending' | 'ready' | 'hearing' | 'recognizing'
type Hooks = {
  single?: boolean
  realtime?: () => boolean
  begin?: () => void
  change: (state: Phase, reason?: string) => void
  review: () => Confirmation | undefined
  blocked: () => boolean
  interrupt: () => void
  heard: (text: string, review: Confirmation | undefined) => void
}

/** DSH chat keeps audio on Windows. Dictation and a local acceptance
 * grammar use separate calls, never the official device's uplink. */
export class SessionMic {
  #controller?: AbortController
  #segments?: VoiceGate
  #core: XiaozhiDiveUI['xiaozhiClient']
  #epoch = 0
  #timer = 0
  #hooks: Hooks
  #state: Phase = 'off'
  constructor(core: XiaozhiDiveUI['xiaozhiClient'], hooks: Hooks) {
    this.#core = core
    this.#hooks = hooks
  }
  get phase() {
    return this.#state
  }
  get enabled() {
    return !!this.#controller
  }
  #change(phase: Phase, note?: string) {
    this.#state = phase
    this.#hooks.change(phase, note)
  }
  #idle(ms = 90000) {
    window.clearTimeout(this.#timer)
    this.#timer = window.setTimeout(() => this.stop('等待时间过长，已关闭本机麦克风。'), ms)
  }
  reset(rearm = true) {
    ++this.#epoch
    this.#segments?.reset(rearm)
    if (this.enabled && this.phase !== 'pending') {
      this.#idle()
      this.#change('ready')
    }
  }
  stop(note?: string) {
    if (!this.enabled) return
    ++this.#epoch
    window.clearTimeout(this.#timer)
    this.#controller?.abort()
    this.#controller = undefined
    this.#segments?.reset()
    this.#segments = undefined
    this.#change('off', note)
  }
  async start() {
    if (this.enabled) return
    const controller = (this.#controller = new AbortController())
    const signal = controller.signal
    this.#idle(30000)
    this.#change('pending')
    const info = await this.#core.speech({ op: 'info' }, signal).catch(() => undefined)
    if (signal.aborted) return
    if (!info) return this.stop('无法连接本机听写，请在小智客户端检查语音设置。')
    if (!info.ok || !info.recognition) {
      this.stop(info.message || '没有找到 Windows 普通话识别引擎，可改为打字或在小智官方中给助手下达任务。')
      return
    }
    let preflight: Confirmation | undefined
    const lost = (reason?: string) => {
      if (!signal.aborted) this.stop(reason ?? '没有取得麦克风，请检查 Windows 授权，或直接打字。')
    }
    const hooks = this.#hooks
    const current = () => !signal.aborted && !hooks.blocked() && !document.hidden
    try {
      const capture = hooks.single ? new AbortController() : undefined
      const inputSignal = capture ? AbortSignal.any([signal, capture.signal]) : signal
      const gate = await this.#core.openVoice(
        inputSignal,
        {
          lost,
          preparing: () => {
            if (!signal.aborted) this.#idle(150000)
          },
          blocked: () => !current(),
          busy: () => this.#state === 'recognizing',
          wake: (state) => {
            if (state === 'open' && !hooks.single) this.#idle()
          },
          start: () => {
            preflight = hooks.review()
            hooks.begin?.()
            this.#idle(hooks.single ? 20000 : 90000)
            this.#change('hearing')
          },
          maxFrames: 730,
          endFrames: hooks.realtime?.() ? 18 : 32,
          sustained: () => {
            if (current()) hooks.interrupt()
          },
          noise: () => this.#change('ready'),
          utterance: (pcm) => {
            const review = preflight
            const stamp = ++this.#epoch
            if (
              !current() ||
              review !== hooks.review() ||
              pcm.length >= 730 * 320 ||
              (review && pcm.byteLength > 160000)
            ) {
              pcm.fill(0)
              if (hooks.single) this.stop('请说短一些，或直接打字。')
              else if (!signal.aborted) this.#change('ready', '请说短一些，或直接打字。')
              return
            }
            this.#change('recognizing')
            if (hooks.single) this.#idle(30000)
            const data = toBase64(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength))
            pcm.fill(0)
            capture?.abort()
            if (capture) this.#segments = undefined
            void this.#core
              .speech({ op: review ? 'recognize' : 'dictate', data }, signal)
              .then((result) => {
                if (stamp !== this.#epoch || signal.aborted) return
                const allowed = current() && hooks.review() === review
                if (!hooks.single) this.#change('ready')
                if (!allowed) {
                  if (hooks.single) this.stop()
                  return
                }
                if (!result.ok) {
                  this.stop(result.message || '本机听写不可用，请完全退出并重开 DSH，或改用打字。')
                  return
                }
                if (hooks.single) this.stop()
                hooks.heard(result.text ?? '', review)
              })
              .catch(() => {
                if (stamp === this.#epoch && !signal.aborted) this.stop('听写中断，请重试。')
              })
          },
        },
        hooks.single ? 'dictation' : undefined,
      )
      if (!inputSignal.aborted) {
        this.#segments = gate
        this.#idle(hooks.single ? 16000 : 90000)
        this.#change('ready')
      }
    } catch (error) {
      lost(this.#core.message(error))
    }
  }
}
