// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { XiaozhiService } from '#core/service.ts'
import type { AudioFormat } from '#core/device/session.ts'
import { voicePost } from '#core/voice-client.ts'
import { MCP_PATH, MCP_TAG, isRecord, type VoiceTarget, type VoiceOperation } from '../voice-contract.ts'
import type { BrowserEvent, NativeResult } from '../native.ts'
import { toolEvent, type Mode, type Reply } from '../mcp/contract.ts'
import type { TurnContext } from '../mcp/context.ts'
import { Readout, type ReadoutOptions, type ReadoutResult } from './readout.ts'

type Create = XiaozhiService['createPort']
type Port = ReturnType<Create>
import { LocalReadout } from '#core/reports/readout.ts'
type ReportHooks = {
  ready(): boolean
  playback(): import('#core/audio/playback.ts').Playback | undefined
  reading(active: boolean): void
  message?(text: string): void
}
/** The injected client owns the device, credentials and report inbox. */
export class DevicePort {
  #cue?: () => string | undefined
  #raw: Port
  #life = new AbortController()
  #key = crypto.randomUUID()
  #mode?: 'current' | 'dsh'
  #turn = 0
  #active = false
  #report?: Readout
  #format?: AudioFormat
  #settings?: XiaozhiService['taskReports']
  #chain = Promise.resolve(true)
  #emit: (event: BrowserEvent) => void
  constructor(
    create: Create,
    emit: (event: BrowserEvent) => void,
    lifetime: AbortSignal,
    cue?: () => string | undefined,
    settings?: XiaozhiService['taskReports'],
  ) {
    this.#cue = cue
    this.#settings = settings
    lifetime.throwIfAborted()
    this.#emit = emit
    this.#raw = create((event) => this.#receive(event))
    lifetime.addEventListener('abort', () => void this.disconnect(), {
      once: true,
      signal: this.#life.signal,
    })
  }
  get closed() {
    return this.#life.signal.aborted || this.#raw.closed
  }
  get currentResult() {
    return this.#mode === 'current'
  }
  get supportsReport() {
    return !!this.#mode
  }
  get clientReports() {
    return this.#raw.reporting
  }
  #receipts?: LocalReadout
  configureReports(hooks: ReportHooks) {
    let latest = 0
    const settings = this.#settings
    const enabled = () =>
      !this.closed &&
      this.#raw.reporting &&
      (!settings || (settings.mode() === 'client' && settings.localReadout()))
    const reports = (this.#receipts = new LocalReadout(this.#life.signal, {
      server: 'official',
      ready: () =>
        hooks.ready() && this.canReport && enabled() && !this.#raw.waking ? hooks.playback() : undefined,
      reading: hooks.reading,
      // The client's inbox is FIFO and independent from automatic speech.
      // A busy call should not play every missed receipt after a more
      // recent task has completed. Leave those entries available to MCP.
      get: async (after) => {
        const serial = latest
        if (!enabled() || serial <= after) return
        const item = await this.#raw.localReport(serial - 1)
        if (!enabled() || serial !== latest || item?.serial !== serial) return
        return item
      },
      announce: (serial) => {
        if (!enabled()) return false
        void this.#raw.notifyReceipt(serial).then((ok) => {
          if (enabled())
            hooks.message?.(ok ? '官方未确认文字回执，可向小智查询。' : '文字回执未送达，可向小智查询。')
        })
        return true
      },
      notice: (text) => hooks.message?.(text),
    }))
    // The injected client and this bundled readout have different module
    // instances. Listen to the actual client's override, not just storage.
    if (settings) {
      const off = settings.subscribe((mode) => {
        if (mode !== 'client' || !settings.localReadout()) reports.cancel(true)
      })
      this.#life.signal.addEventListener('abort', off, { once: true })
    }
    this.#raw.configureReports({
      serial: (serial) => {
        if (!enabled() || !Number.isSafeInteger(serial) || serial <= latest) return
        if (latest && !reports.playing) reports.cancel(true)
        latest = serial
        reports.pending(serial)
      },
      message: hooks.message,
    })
  }
  get canReport() {
    return this.supportsReport && !this.closed && !this.#active && !this.#report && !this.#raw.waking
  }
  detect(...args: Parameters<Port['detect']>) {
    return this.#raw.detect(...args)
  }
  cancelWake() {
    return this.#raw.cancelWake()
  }
  cancelReport() {
    const playing = this.#receipts?.playing
    // A new utterance retires any queued or half synthesized local speech.
    this.#receipts?.cancel(true)
    if (playing) return true
    if (!this.#report) return false
    this.#report.cancel()
    return true
  }
  readout(options: ReadoutOptions): Promise<ReadoutResult> {
    if (!this.canReport || !this.#format) return Promise.resolve('interrupted')
    const report = (this.#report = new Readout(
      this,
      this.#format,
      options.localReading || options.cue ? options : { ...options, cue: this.#cue?.() },
    ))
    return new Promise((resolve) =>
      report.begin((result, abort) => {
        if (this.#report === report) {
          this.#report = undefined
          if (this.#active) {
            if (abort) void this.send('abort')
            else this.drained()
          }
        }
        resolve(result)
      }),
    )
  }
  startReport() {
    if (!this.#report || this.#active) return Promise.resolve({ ok: false })
    return this.send('listen')
  }
  #receive(event: BrowserEvent) {
    if (this.#life.signal.aborted) return
    if (event.type === 'state' && event.phase === 'ready') this.#format = event.format
    if (event.type !== 'state' && event.type !== 'ended' && this.#report) {
      this.#report.receive(event)
      return
    }
    if (event.type === 'caption' && event.speaker === 'child' && this.#active)
      void this.#control('transcript', { text: event.text })
    this.#emit(event)
  }
  #post(op: string, data: object = {}) {
    return voicePost(MCP_PATH, MCP_TAG, { op, key: this.#key, ...data }, this.#life.signal, 7000)
  }
  #control(op: string, data: object = {}) {
    if (!this.#mode) return Promise.resolve(true)
    const turn = this.#turn
    return (this.#chain = this.#chain
      .then(async (ok) => {
        if (this.closed || (!ok && op !== 'listen' && op !== 'end')) return false
        return (await this.#post(op, { turn, ...data })).ok === true
      })
      .catch(() => false))
  }
  async connect(target: VoiceTarget, mode?: Mode): Promise<NativeResult> {
    if (this.closed || this.#mode) return { ok: false }
    if (mode) {
      if (mode !== 'current' && mode !== 'dsh') return { ok: false, message: '此独立版仅提供 DSH 工具。' }
      this.#mode = mode
      try {
        if (!(await this.#post('open', { mode })).ok) throw Error()
      } catch {
        await this.disconnect()
        return { ok: false, message: '未能注册 DSH 工具，请检查是否已有通话。' }
      }
      void this.#pump(mode)
    }
    const result = await this.#raw.connect(target)
    if (!result.ok) await this.disconnect()
    return result
  }
  async #pump(mode: 'current' | 'dsh') {
    let retries = 0
    while (!this.closed) {
      try {
        const res = await this.#post('next')
        if (!res.ok) break
        retries = 0
        if (res.turn !== this.#turn || !this.#active || !isRecord(res.event)) continue
        const event = toolEvent(res.event, mode)
        if (event) this.#receive(event)
      } catch {
        if (++retries >= 3) break
        await new Promise((r) => setTimeout(r, 250 * retries))
      }
    }
    if (!this.closed) {
      this.#emit({ type: 'ended' })
      await this.disconnect()
    }
  }
  async reply(ticket: number, value: Reply) {
    const turn = this.#turn
    if (!this.#mode || !this.#active || this.closed || !(await this.#chain) || turn !== this.#turn)
      return false
    const result = await this.#post('reply', { turn, ticket, value }).catch(() => undefined)
    return result?.ok === true && turn === this.#turn && this.#active && !this.closed
  }
  async send(op: VoiceOperation, data?: string, context?: TurnContext): Promise<NativeResult> {
    if (this.closed) return { ok: false }
    if (op === 'listen') {
      this.#active = true
      this.#turn++
      void this.#control('listen', { report: !!this.#report })
    } else if (op === 'finish') {
      const turn = this.#turn
      const snapshot = this.#mode === 'current' && !this.#report && context ? { context } : {}
      if (!(await this.#control('finish', snapshot)) || turn !== this.#turn || !this.#active)
        return { ok: false }
    } else if (op === 'abort') this.#end()
    return this.#raw.send(op, data)
  }
  #end() {
    if (this.#active) void this.#control('end')
    this.#active = false
  }
  drained() {
    this.#end()
    this.#raw.drained()
  }
  async disconnect() {
    if (this.#life.signal.aborted) return
    this.#life.abort()
    this.#active = false
    this.cancelReport()
    await Promise.all([
      this.#raw.disconnect(),
      this.#mode &&
        voicePost(MCP_PATH, MCP_TAG, { op: 'close', key: this.#key }, undefined, 4000, true).catch(
          () => {},
        ),
    ])
  }
}
