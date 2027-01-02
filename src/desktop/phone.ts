// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { SessionApi } from '../dsh/api.ts'
import { officialControl, type CallView } from '../dsh/official-control.ts'

export type DesktopSnapshot = {
  sessionId?: string
  view?: CallView
  notice: string
  activation?: boolean
}
export type DesktopPhone = ReturnType<typeof createDesktopPhone>

// The renderer owns the call. No composer, view or geometry event owns the
// microphone. Navigation changes only the DSH destination for future speech.
export function createDesktopPhone(
  core: XiaozhiDiveUI['xiaozhiClient'],
  api: Partial<SessionApi>,
  lifetime: AbortSignal,
) {
  const listeners = new Set<() => void>()
  let snapshot: DesktopSnapshot = { notice: '' }
  const publish = (change: Partial<DesktopSnapshot>) => {
    if (lifetime.aborted) return
    snapshot = { ...snapshot, ...change }
    for (const listener of [...listeners]) listener()
  }
  const device = officialControl(
    core,
    api,
    '',
    () => !lifetime.aborted,
    (view) => publish({ view, notice: '', activation: false }),
    (notice, activation) => publish({ notice, activation }),
  )
  const hangup = () => device.close('', false, 'manual')
  const interrupt = () => device.interrupt()
  lifetime.addEventListener(
    'abort',
    () => {
      listeners.clear()
      device.close('', false, 'unloaded')
      snapshot = { notice: '' }
    },
    { once: true },
  )
  return {
    get: () => snapshot,
    subscribe(listener: () => void) {
      if (!lifetime.aborted) listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    select(sessionId?: string) {
      if (lifetime.aborted || snapshot.sessionId === sessionId) return
      snapshot = { sessionId, notice: '' }
      device.select(sessionId ?? '')
      publish({})
    },
    async primary() {
      if (lifetime.aborted) return
      const { sessionId, view } = snapshot
      if (view?.wakeNow) return view.wakeNow()
      if (
        view?.stopFeedback ||
        view?.excerpt?.reading ||
        view?.phase === 'waiting' ||
        view?.phase === 'speaking'
      )
        return interrupt()
      if (device.active) return
      if (!sessionId) return publish({ notice: '请先选择一个可用的 DSH 会话。' })
      await device.toggle()
    },
    interrupt,
    hangup,
  }
}
