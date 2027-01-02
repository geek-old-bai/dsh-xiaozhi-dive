// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { toBase64 } from '../native.ts'
import type { CompanionAsr } from '#core/voice-contract.ts'
import type { speech } from '#core/voice-client.ts'

// Scope the existing SenseVoice probe to one linked call. No new microphone,
// model download, command grammar, or fallback to another recognizer.
export function localDrawingCheck(
  core: { readSettings(): { localAsr: CompanionAsr }; speech: typeof speech },
  lifetime: AbortSignal,
  live: () => boolean,
) {
  const selected = () => {
    if (lifetime.aborted || !live()) return false
    try {
      const mode = core.readSettings().localAsr
      return mode === 'auto' || mode === 'sensevoice'
    } catch {
      return false
    }
  }
  let ready = false
  if (selected())
    void core
      .speech({ op: 'companion-info', asr: 'sensevoice' }, lifetime)
      .then((result) => {
        ready = result.ok && result.asr === 'sensevoice' && selected()
      })
      .catch(() => {})
  return {
    localReady: () => ready && selected(),
    async localTranscript(clip: Int16Array, signal: AbortSignal) {
      if (!ready || !selected() || signal.aborted) return
      const data = toBase64(new Uint8Array(clip.buffer, clip.byteOffset, clip.byteLength))
      const local = await core.speech(
        { op: 'transcribe', data, asr: 'sensevoice' },
        AbortSignal.any([signal, lifetime]),
      )
      return local.ok && local.asr === 'sensevoice' && selected() && !signal.aborted
        ? local.text
        : undefined
    },
  }
}
