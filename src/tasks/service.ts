// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { progressRequest } from '../localization.ts'
import { OfficialCall, type CallEvents } from './device/live-call.ts'
import { DevicePort } from './device/port.ts'
import type { BrowserEvent } from './native.ts'
import type { XiaozhiService as Core } from '#core/service.ts'
import { voiceRevision } from './voice-contract.ts'
export type { AudioSettings, AppliedAudio, VoiceGate, WakeState, Monitor, Preview } from '#core/service.ts'

export function bindClient(core: Core, lifetime: AbortSignal) {
  if (core.revision !== voiceRevision || !['0.6.8', '0.6.9'].includes(core.version))
    throw Error('XiaozhiDive 需要小智客户端 0.6.8 或 0.6.9')
  const createPort = (emit: (event: BrowserEvent) => void) =>
    new DevicePort(core.createPort, emit, lifetime, () => progressRequest(core), core.taskReports)
  return {
    ...core,
    createPort,
    callCurrent(events: CallEvents) {
      lifetime.throwIfAborted()
      const desktop = (
        core as Core & {
          createDesktopVoice?():
            | {
                surface: Pick<
                  import('#core/call-window.ts').CallWindow,
                  'retained' | 'verified' | 'computer' | 'warm'
                >
                open: ConstructorParameters<typeof OfficialCall>[0]
              }
            | undefined
        }
      ).createDesktopVoice?.()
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
