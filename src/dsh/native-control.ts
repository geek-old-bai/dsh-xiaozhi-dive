// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { Narrator } from '../audio/narrator.ts'
import { AnswerReader } from './reader.ts'
import { NativeDialogue } from './native-dialogue.ts'
import { SessionMic } from './listen.ts'
import { available, type SessionApi } from './api.ts'

export type LiveView = { phase: SessionMic['phase']; label: string; read: boolean }
export function liveControl(
  core: XiaozhiDiveUI['xiaozhiClient'],
  api: Partial<SessionApi>,
  sessionId: string,
  visible: () => boolean,
  render: (view?: LiveView) => void,
  notice: (message: string) => void,
) {
  let connection: NativeDialogue | undefined
  let playback = false
  let current = ''
  let ready = false
  let timer = 0
  let opening = 0
  let wakeState = ''
  let monitor: AbortController | undefined
  const update = () => {
    if (!connection) return
    const phase = mic.phase === 'off' ? 'pending' : mic.phase
    const label =
      phase === 'pending'
        ? '正在连接当前会话…'
        : phase === 'hearing'
          ? '我在听，说完自动发送'
          : phase === 'recognizing'
            ? '正在本机识别…'
            : current ||
              wakeState ||
              (playback ? '正在朗读，直接说话可打断' : '实时对话 · 自动发送到当前会话')
    render({ phase, label, read: !connection.muted })
  }
  function note(message: string) {
    if (!connection) return
    current = message
    update()
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      current = ''
      update()
    }, 3200)
  }
  const narrator = new Narrator(note, core.speech, undefined, () => core.readSettings().localVoice)
  const reader = new AnswerReader(
    (text, signal) => narrator.speak({ text, reading: true }, signal),
    () => {
      playback = reader.speaking
      if (playback) current = ''
      update()
    },
  )
  function close(reason?: string) {
    const lease = connection
    connection = undefined
    monitor?.abort()
    monitor = undefined
    wakeState = ''
    ready = false
    window.clearTimeout(opening)
    window.clearTimeout(timer)
    current = ''
    lease?.dispose()
    mic.stop()
    narrator.dispose()
    if (lease) {
      render()
      if (reason && visible()) notice(reason)
    }
  }
  const mic: SessionMic = new SessionMic(core, {
    realtime: () => true,
    review: () => undefined,
    blocked: () => !ready || !visible() || !!connection?.busy,
    begin: () => connection?.begin(),
    interrupt: () => connection?.interrupt(),
    heard: (text) => {
      void connection?.heard(text).catch(() => close('未确认发送，请检查当前会话。'))
    },
    change: (phase, reason) => {
      if (phase === 'off') close(reason)
      else if (reason) note(reason)
      else update()
    },
  })
  async function toggle() {
    if (connection) return close('已关麦，DSH 任务继续。')
    if (!visible()) return
    if (!available(api)) return notice('当前宿主暂时不能连接会话，请打开小智客户端。')
    const lease = (connection = new NativeDialogue(api, sessionId, reader, { visible, note, close }))
    update()
    opening = window.setTimeout(() => close('连接超时，未开始收音。'), 15000)
    const ok = await lease.connect()
    if (connection !== lease) return
    window.clearTimeout(opening)
    if (!ok || !visible()) return close('会话暂时不可用，请稍后重试。')
    ready = true
    try {
      monitor = new AbortController()
      core.observe(({ wake, word }) => {
        wakeState =
          wake === 'armed' ? '待唤醒 · 请说“' + word + '”' : wake === 'checking' ? '匹配唤醒词…' : ''
        update()
      }, monitor.signal)
      await mic.start()
    } catch {
      if (connection === lease) close('没有启动收音，请检查语音设置。')
    }
  }
  return {
    toggle,
    close,
    read() {
      if (connection) note(connection.toggleRead() ? '已开启随答随读。' : '已关闭朗读。')
    },
    get active() {
      return !!connection
    },
  }
}
