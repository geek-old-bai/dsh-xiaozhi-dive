// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { callPreferences } from '#core/call-preferences.ts'
import { recordCall, type CallReason } from '#core/call-history.ts'
import type { CallWindow, ComputerActivity } from '#core/call-window.ts'
import type { ReadoutOptions, ReadoutResult } from './readout.ts'
import type { DevicePort } from './port.ts'
import { CallTurn, callEndFrames } from './call-turn.ts'
import { Downlink, Uplink } from '#core/audio/codec.ts'
import type { VoiceGate, VoiceSessionHooks } from '#core/audio/gate.ts'
import type { AudioFormat } from '#core/device/session.ts'
import type { BrowserEvent } from '../native.ts'
import type { Action, Outcome, Report } from '../mcp/contract.ts'
import type { TurnContext } from '../mcp/context.ts'
import { recallQuery } from '../dsh/recall.ts'
import { AudioSetupError } from '#core/audio/settings.ts'

export type CallPhase = 'connecting' | 'permission' | 'ready' | 'hearing' | 'waiting' | 'speaking'
export type CallEvents = {
  live(): boolean
  context?(): TurnContext | undefined
  waitForDecision?: boolean
  /** A filtered answer or a text-only clarification is ready for this silent turn. */
  hasLocalReply?(): boolean
  reportNotice?(text: string): void
  interrupted?(timedOut?: boolean): void
  recovered?(): void
  localOnly?(text: string): boolean
  statusQuery?(text: string): boolean
  resultQuery?(text: string): boolean
  state(phase: CallPhase): void
  begin(fragment?: string): void
  caption(speaker: 'child' | 'device', text: string): void
  // Exactly one accepted device transcript per utterance. Neither assistant
  // captions nor the optional MCP prompt can create an additional instruction.
  heard(text: string): Promise<Outcome | undefined>
  report(action: Action, transcript: string, outcome: Outcome | undefined): Report | Promise<Report>
  shared?(accepted: boolean): void
  /** A non-silent decoded reply, independent of tool delivery and TTS markers. */
  audible?(): void
  unverified?(): void
  missing?(): void
  retry?: VoiceSessionHooks['retry']
  deniedClaim?(): void
  localReady?(): boolean
  localTranscript?(clip: Int16Array, signal: AbortSignal): Promise<string | undefined>
  ended(message: string, activation: boolean): void
}
type Input = (signal: AbortSignal, hooks: VoiceSessionHooks) => Promise<VoiceGate>
/** A bound official device conversation for a current DSH session.
 * The optional read-only report turn transmits a fixed synthetic cue. It
 * has no path from microphone capture or synthetic STT to a task. */
export class OfficialCall {
  #events: CallEvents
  #open: Input
  #port: DevicePort
  #gate?: VoiceGate
  #capture = new AbortController()
  #encoder?: Uplink
  #player?: Downlink
  #phase: CallPhase = 'connecting'
  #format?: AudioFormat
  #epoch = 0
  #timeout?: ReturnType<typeof setTimeout>
  #localDeadline?: ReturnType<typeof setTimeout>
  #turn?: CallTurn
  #finishAck?: Promise<unknown>
  #interrupted = false
  #connected = false
  #recovering = false
  #lastRecovery = -Infinity
  #wasReporting = false
  #task = false
  #linkedTask = false

  #idleUntil = 0
  get reconnecting() {
    return this.#recovering
  }
  /** Only actual changes to the bound DSH running flag affect idle time.
   * A render, a transport retry or a progress notification is not speech. */
  taskRunning(active: boolean) {
    this.#linkedTask = active
    this.#syncTasks()
  }
  #syncTasks() {
    const active = this.#linkedTask
    if (this.closed || active === this.#task) return
    this.#task = active
    this.#idleUntil = 0
    if (this.#phase === 'ready') this.#idle()
  }
  #idle() {
    clearTimeout(this.#timeout)
    if (this.#task || this.closed) return
    const seconds = callPreferences().idleSeconds
    if (!seconds) return
    this.#idleUntil ||= Date.now() + seconds * 1000
    this.#timeout = setTimeout(
      () => {
        if (!this.closed && this.#phase === 'ready' && !this.#task)
          this.close('一段时间没有说话，已挂断小智。', false, 'idle')
      },
      Math.max(0, this.#idleUntil - Date.now()),
    )
  }
  #localReading = false
  #readingId = 0
  get playback() {
    return this.#gate?.playback
  }
  get canTalkOverReading() {
    return (
      this.playback?.context.state === 'running' &&
      this.#gate?.state !== 'armed' &&
      this.#gate?.state !== 'checking'
    )
  }
  #surface?: Pick<CallWindow, 'retained' | 'verified' | 'computer' | 'warm'>
  get retainsWindow() {
    return !!this.#surface?.retained
  }
  get verifiedWindow() {
    return !!this.#surface?.verified
  }
  computer(event: ComputerActivity) {
    if (!this.closed && this.#gate) this.#surface?.computer(event)
  }
  #factory: (emit: (event: BrowserEvent) => void) => DevicePort
  constructor(
    open: Input,
    events: CallEvents,
    factory: (emit: (event: BrowserEvent) => void) => DevicePort,
    surface?: Pick<CallWindow, 'retained' | 'verified' | 'computer' | 'warm'>,
  ) {
    this.#factory = factory
    this.#surface = surface
    this.#events = events
    this.#open = open
    this.#port = this.#newPort()
  }
  #newPort() {
    const port = this.#factory((event) => {
      if (this.#port === port) this.#receive(event)
    })
    port.configureReports?.({
      ready: () =>
        this.#port === port &&
        this.#valid() &&
        this.#phase === 'ready' &&
        !this.#localReading &&
        !this.#recovering &&
        !this.#gate?.speaking &&
        this.#gate?.state !== 'checking' &&
        this.playback?.context.state === 'running',
      playback: () => this.playback,
      reading: (active) => {
        if (this.#port === port && this.#valid()) {
          this.#localReading = active
          this.#gate?.setEngaged(active)
        }
      },
      message: (text) => {
        if (this.#port === port && this.#valid()) this.#events.reportNotice?.(text)
      },
    })
    return port
  }
  get signal() {
    return this.#capture.signal
  }
  get closed() {
    return this.#capture.signal.aborted
  }
  #valid(epoch = this.#epoch) {
    return !this.closed && epoch === this.#epoch && this.#events.live()
  }
  #state(phase: CallPhase, resume = false) {
    if (this.closed) return
    // A device can repeat its TTS start marker while the turn is waiting
    // for a tool. Those markers are not progress and must not renew the wait.
    if (phase === this.#phase && (phase === 'waiting' || phase === 'speaking')) return
    clearTimeout(this.#timeout)
    this.#phase = phase
    this.#gate?.setEngaged(this.#localReading || phase === 'waiting' || phase === 'speaking')
    this.#events.state(phase)
    if (phase === 'ready') {
      if (!resume) this.#idleUntil = 0
      this.#idle()
      return
    }
    const seconds = { connecting: 31, permission: 32, hearing: 19, waiting: 28, speaking: 70 }[phase]
    const token = this.#epoch
    this.#timeout = setTimeout(() => {
      if (this.closed || this.#epoch !== token || this.#phase !== phase) return
      if (
        (phase === 'waiting' || phase === 'speaking') &&
        this.#valid() &&
        !this.#port.closed &&
        this.#gate
      ) {
        // No task cancellation and no replay of audio, transcripts or tool results.
        // A healthy socket can accept another listen after this turn's abort.
        recordCall('timeout')
        this.#interrupt(false, true)
        if (!this.closed) this.#events.recovered?.()
        return
      }
      this.close(
        phase === 'permission' ? '未能取得麦克风，请检查录音权限。' : '小智通话超时，请重试。',
        false,
        this.#recovering ? 'reconnectFailed' : 'expired',
      )
    }, seconds * 1000)
  }
  #reset() {
    this.#epoch++
    clearTimeout(this.#localDeadline)
    this.#localDeadline = undefined
    this.#turn?.close()
    this.#turn = undefined
    this.#finishAck = undefined
    this.#encoder?.close()
    this.#encoder = undefined
    this.#player?.close()
    this.#player = undefined
  }
  #preferLocal(token: number, text: string, outcome?: Outcome) {
    if (!this.#valid(token) || !this.#events.waitForDecision || !this.#events.hasLocalReply?.()) return
    const clarification = outcome === 'clarify' || outcome === 'searchTerm' || outcome === 'searchAction'
    if (
      !clarification &&
      !this.#events.statusQuery?.(text) &&
      !this.#events.resultQuery?.(text) &&
      !recallQuery(text)
    )
      return
    // Clarifications deliberately suppress device output. Give an in-flight
    // tool reply a short grace period. Real queries give Xiaozhi first choice.
    this.#localDeadline = setTimeout(() => {
      if (
        !this.#valid(token) ||
        !this.#events.hasLocalReply?.() ||
        !this.#turn ||
        (this.#phase !== 'waiting' && this.#phase !== 'speaking') ||
        this.#port.closed
      )
        return
      if (this.#turn.needsReceipt) this.#events.unverified?.()
      // Release only this device turn. Preserve the binding, wake window,
      // clarification and local playback lease. Never cancel or replay DSH.
      this.#reset()
      // This turn has a settled transcript. The port serializes abort before
      // the next listen and filters old turn IDs. As after a normal drain,
      // accept a new utterance's STT even if it precedes listen:stop.
      this.#interrupted = false
      const next = this.#epoch
      void this.#port.send('abort').then((result) => {
        if (!result.ok && this.#valid(next)) this.#error(next)
      })
      this.#state('ready')
    }, clarification ? 350 : 8000)
  }
  /** Local readout uses the same echo reference as device Opus. A release
   * after an interruption must never clear the new utterance's pre-roll. */
  holdForReading() {
    if (!this.canReport || !this.#gate || this.#gate.speaking) return
    this.#localReading = true
    const id = ++this.#readingId
    this.#gate.setEngaged(true)
    if (!this.canTalkOverReading) this.#gate.reset(false)
    let released = false
    return async () => {
      if (released) return
      released = true
      if (!this.canTalkOverReading) await new Promise<void>((done) => setTimeout(done, 280))
      if (this.#readingId !== id) return
      if (!this.canTalkOverReading) this.#gate?.reset(false)
      this.#localReading = false
      this.#gate?.setEngaged(false)
    }
  }
  get reports() {
    return this.#recovering ? this.#wasReporting : this.#port.supportsReport
  }
  get clientReports() {
    return this.#port.clientReports
  }
  get canReport() {
    return this.#valid() && this.#phase === 'ready' && !this.#localReading && this.#port.canReport
  }
  async reportProgress(options: ReadoutOptions): Promise<ReadoutResult> {
    if (!this.canReport) return 'interrupted'
    const token = this.#epoch
    this.#state('waiting')
    const result = await this.#port.readout({
      ...options,
      playback: this.#gate?.playback,
      playing: () => {
        if (this.#valid(token)) this.#state('speaking')
      },
    })
    if (this.#valid(token)) this.#state('ready')
    return result
  }
  wakeNow() {
    return this.#valid() && this.#phase === 'ready' && !!this.#gate?.wakeNow()
  }
  interrupt(woken = false) {
    this.#interrupt(woken, false)
  }
  #interrupt(woken: boolean, rearm: boolean) {
    if (this.#localReading && this.#port.cancelReport()) return
    if (!rearm && this.#port.cancelWake()) return
    if (!this.#valid() || !['hearing', 'waiting', 'speaking'].includes(this.#phase)) return
    this.#events.interrupted?.(rearm)
    const reporting = this.#port.cancelReport()
    this.#reset()
    this.#gate?.reset(rearm)
    this.#interrupted = true
    if (!reporting) {
      const sent = this.#port.send('abort', woken === true ? 'wake_word_detected' : undefined)
      const token = this.#epoch
      if (rearm)
        void sent.then((result) => {
          if (!result.ok && this.#valid(token)) this.#error(token)
        })
    }
    this.#state('ready')
  }
  close(message = '', activation = false, reason: CallReason = message ? 'setup' : 'session') {
    if (this.closed) return
    recordCall(reason)
    clearTimeout(this.#timeout)
    this.#capture.abort()
    this.#gate = undefined
    this.#reset()
    void this.#port.disconnect()
    this.#events.ended(message, activation)
  }
  #error(token: number) {
    if (!this.closed && token === this.#epoch)
      this.close('小智通话中断，请检查网络后再拨。', false, 'transport')
  }
  async start() {
    if (this.#connected || !this.#valid()) return
    this.#connected = true
    this.#surface?.warm()
    this.#state('connecting')
    try {
      if (!window.AudioEncoder || !window.AudioDecoder || !window.AudioWorkletNode) {
        return this.close('当前 DSH 缺少 Opus 音频支持。请升级桌面端。')
      }
      const res = await this.#port.connect({ kind: 'official' }, 'current')
      if (!this.#valid()) return this.close()
      if (!res.ok || !this.#format) {
        return this.close(
          res.activationRequired ? '小智设备需要激活。' : res.message || '无法连接小智官方服务。',
          !!res.activationRequired,
        )
      }
      this.#state('permission')
      const gate = await this.#open(this.#capture.signal, {
        blocked: () => this.#recovering || !this.#valid(),
        busy: () => this.#localReading && !this.canTalkOverReading,
        preserveBargeIn: true,
        lost: (message, reason) =>
          this.close(message ?? '麦克风不可用，已结束通话。', false, reason ?? 'audio'),
        checkWindow: () => {
          if (this.#phase === 'hearing') this.interrupt()
        },
        wake: (state, detected) => {
          if (state === 'open') {
            if (this.#phase === 'speaking' || this.#phase === 'waiting') this.interrupt(detected)
            else if (this.#phase === 'ready') this.#state('ready')
          } else this.#port.cancelWake()
        },
        detect: (word, progress) =>
          this.#valid() &&
          this.#phase === 'ready' &&
          !this.#localReading &&
          this.#port.detect(
            word,
            this.#gate?.playback,
            progress,
            () => this.#valid() && !this.#localReading,
          ),
        retry: (hint) => {
          if (
            !this.#valid() ||
            this.#phase !== 'ready' ||
            this.#localReading ||
            !this.#gate ||
            this.#gate.state === 'armed' ||
            this.#gate.state === 'checking'
          )
            return
          this.#events.retry?.(hint)
        },
        start: () => this.#begin(),
        maxFrames: 735,
        endFrames: callEndFrames,
        stream: (pcm) => this.#encoder?.write(pcm),
        utterance: (pcm) => {
          if (this.#turn) this.#turn.evidence(pcm)
          else pcm.fill(0)
          void this.#finish()
        },
        noise: () => this.interrupt(),
      })
      if (!this.#valid()) return this.close()
      this.#gate = gate
      this.#state('ready')
      if (this.#valid()) gate.connected?.()
    } catch (error) {
      if (!this.closed)
        this.close(
          error instanceof AudioSetupError
            ? error.message
            : this.#phase === 'permission'
              ? '没有取得麦克风，请检查 DSH 录音权限。'
              : '连接失败，请在侧栏小智客户端检查设备和网络。',
        )
    }
  }
  #begin() {
    if (this.#recovering || !this.#valid() || !this.#format) return
    if (this.#localReading) {
      if (!this.canTalkOverReading) return
      this.#readingId++
      this.#localReading = false
      this.#events.interrupted?.()
    }
    // Closing the old playback is local and synchronous. DevicePort serialises
    // the old server abort before the next listen, never a DSH cancellation.
    this.#port.cancelReport()
    const fragment = this.#phase === 'waiting' ? this.#turn?.takeUnfinishedRequest() : undefined
    this.#interrupted ||= this.#phase === 'waiting' || this.#phase === 'speaking'
    this.#reset()
    const token = this.#epoch
    this.#turn = new CallTurn({
      live: () => this.#valid(token),
      waitForDecision: this.#events.waitForDecision,
      localOnly: (text) => !!this.#events.localOnly?.(text),
      statusQuery: (text) => !!this.#events.statusQuery?.(text),
      resultQuery: (text) => !!this.#events.resultQuery?.(text),
      caption: (text) => this.#events.caption('child', text),
      heard: async (text) => {
        const result = await this.#events.heard(text)
        this.#preferLocal(token, text, result)
        return result
      },
      report: (action, text, result) => this.#events.report(action, text, result),
      reply: async (ticket, outcome, summary) => {
        // A running desktop can retain the old host after a renderer update.
        // Keep summaries local until the new host explicitly supports them.
        const capable = this.#port.currentResult
        const fallback = outcome === 'privateResult' || outcome === 'noResult' ? 'complete' : outcome
        const accepted = await this.#port.reply(
          ticket,
          capable ? { outcome, summary } : { outcome: fallback },
        )
        if (summary && this.#valid(token)) this.#events.shared?.(capable && accepted)
        return accepted && (capable || (!summary && fallback === outcome))
      },
      interrupted: () => this.interrupt(),
      missing: () => this.#events.missing?.(),
      deniedClaim: () => {
        this.#player?.close()
        this.#player = undefined
        this.#events.deniedClaim?.()
      },
      localReady: this.#events.localReady,
      localTranscript: this.#events.localTranscript,
    })
    this.#events.begin(fragment)
    this.#state('hearing')
    const listening = this.#port.send('listen')
    void listening.then((result) => {
      if (!result.ok) this.#error(token)
    })
    try {
      this.#encoder = new Uplink(
        async (data) => {
          if (!(await listening).ok || !this.#valid(token)) return
          if (!(await this.#port.send('opus', data)).ok) throw Error()
        },
        () => this.#error(token),
      )
    } catch {
      this.#error(token)
    }
  }
  async #finish() {
    if (!this.#encoder || this.#phase !== 'hearing') return
    const token = this.#epoch
    try {
      await this.#encoder.finish()
      if (!this.#valid(token)) return
      this.#encoder = undefined
      this.#state('waiting')
      // The snapshot travels on the existing local finish request. A read-only
      // MCP call never delays or authorizes the transcript router.
      this.#finishAck = this.#port.send('finish', undefined, this.#events.context?.()).then((result) => {
        if (!this.#valid(token)) return
        if (!result.ok) return this.#error(token)
        this.#turn?.finish()
      })
      await this.#finishAck
    } catch {
      this.#error(token)
    }
  }
  async #drain(token: number) {
    try {
      const turn = this.#turn
      await this.#finishAck
      if (!this.#valid(token)) return
      await turn?.drain()
      if (!this.#valid(token)) return
      if (turn?.needsReceipt) this.#events.unverified?.()
      await this.#player?.drain()
      if (!this.#valid(token)) return
      this.#port.drained()
      this.#interrupted = false
      this.#reset()
      this.#state('ready')
    } catch {
      this.#error(token)
    }
  }
  /** Replace only the transport. Retain the original capture lifetime and
   * DSH binding. Never retry an utterance, a tool reply or a readout. */
  async #recover(reason: 'socket' | 'bridge') {
    const previous = this.#port
    this.#lastRecovery = performance.now()
    this.#recovering = true
    this.#wasReporting = previous.supportsReport
    recordCall(reason)
    if (this.#phase !== 'ready') this.#events.interrupted?.()
    this.#reset()
    this.#interrupted = false
    this.#format = undefined
    this.#state('connecting')
    this.#gate?.reset()
    const token = this.#epoch
    try {
      await previous.disconnect()
      // Let the old host release its exclusive device lease.
      await new Promise<void>((done) => setTimeout(done, 600))
      if (!this.#valid(token)) return this.close()
      const next = (this.#port = this.#newPort())
      const result = await next.connect({ kind: 'official' }, 'current')
      if (!this.#valid(token)) return this.close()
      if (!result.ok || !this.#format || next.closed)
        return this.close(
          result.message || '无法恢复语音，请重新连接。',
          !!result.activationRequired,
          'reconnectFailed',
        )
      this.#recovering = false
      recordCall('restored')
      this.#state('ready', true)
    } catch {
      this.close('无法恢复语音，请重新连接。', false, 'reconnectFailed')
    }
  }
  #receive(event: BrowserEvent) {
    if (this.closed) return
    if (!this.#events.live()) return this.close()
    if (event.type === 'state') {
      if (event.phase === 'ready') this.#format = event.format
      else if (event.phase === 'error' || event.phase === 'offline') {
        // A goodbye, rejected handshake, invalid message or intentional
        // disconnect must not trigger a redial. Stop on a flapping link.
        if (
          event.phase === 'error' &&
          event.failure &&
          this.#gate &&
          !this.#recovering &&
          performance.now() - this.#lastRecovery > 30000
        ) {
          void this.#recover(event.failure)
        } else this.close(event.message, false, this.#recovering ? 'reconnectFailed' : 'transport')
      }
      return
    }
    if (event.type === 'ended') return this.close('小智已结束通话。', false, 'ended')
    if (event.type === 'caption' && event.speaker === 'child' && this.#phase === 'hearing') {
      // During barge-in the previous device may still emit STT while recording.
      if (!this.#interrupted) this.#turn?.caption(event.text)
      return
    }
    if (!this.#format || !['waiting', 'speaking'].includes(this.#phase)) return
    const token = this.#epoch
    try {
      if (event.type === 'caption') {
        const text = event.text.trim()
        if (!text) return
        if (event.speaker === 'child') this.#turn?.caption(text)
        else this.#turn?.deviceCaption(text, () => this.#events.caption('device', text))
      } else if (event.type === 'tool') {
        this.#turn?.tool(event.ticket, event.action)
      } else if (event.type === 'speaking') {
        if (event.active) {
          this.#player?.close()
          this.#player = new Downlink(
            this.#format.sampleRate,
            this.#format.frameMs,
            () => this.#error(token),
            this.#gate?.playback,
            () => {
              if (this.#valid(token)) this.#events.audible?.()
            },
          )
          this.#state(this.#turn?.needsReceipt || this.#turn?.localOnly ? 'waiting' : 'speaking')
        } else void this.#drain(token)
      } else if (event.type === 'audio') {
        const player = this.#player
        this.#turn?.playback(() => {
          if (player && this.#player === player && this.#valid(token)) {
            if (this.#phase === 'waiting') this.#state('speaking')
            player.read(event.data)
          }
        })
      }
    } catch {
      this.#error(token)
    }
  }
}
