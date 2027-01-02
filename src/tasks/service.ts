// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { progressRequest } from '../localization.ts'
import { OfficialCall, type CallEvents } from './device/live-call.ts'
import { DevicePort } from './device/port.ts'
import type { BrowserEvent } from './native.ts'
import type { XiaozhiService as Core } from '#core/service.ts'
import { compatibleClient } from './voice-contract.ts'
export type { AudioSettings, AppliedAudio, VoiceGate, WakeState, Monitor, Preview } from '#core/service.ts'

export function bindClient(core: Core, lifetime: AbortSignal) {
  if (!compatibleClient(core)) throw Error('请一起更新小智基础插件和 XiaozhiDive。')
  const createPort = (emit: (event: BrowserEvent) => void) =>
    new DevicePort(core.createPort, emit, lifetime, () => progressRequest(core), core.taskReports)
  return {
    ...core,
    createPort,
    callCurrent(events: CallEvents) {
      lifetime.throwIfAborted()
      // Standalone clients before 0.6.10 only support foreground calls.
      const desktop = core.createDesktopVoice?.()
      const call = new OfficialCall(desktop?.open ?? core.openVoice, events, createPort, desktop?.surface)
      const stop = () => call.close('', false, 'unloaded')
      lifetime.addEventListener('abort', stop, { once: true })
      call.signal.addEventListener('abort', () => lifetime.removeEventListener('abort', stop), {
        once: true,
      })
      return call
    },
  }
}
export type XiaozhiService = ReturnType<typeof bindClient>
