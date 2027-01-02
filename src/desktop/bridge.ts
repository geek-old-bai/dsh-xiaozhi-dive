// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { voicePost } from '#core/voice-client.ts'
import { petPath, petTag, type Pet, type Command } from './protocol.ts'

// This transport owns a display only. Losing the helper, hiding the pet
// or remounting the overlay must never release the call.
export function connectRobot(ready: (native: boolean) => void, act: (command: Command) => void) {
  if (
    location.protocol !== 'dsh-app:' ||
    location.hostname !== 'app' ||
    !/^(?:Win|Mac)/i.test(navigator.platform)
  )
    return
  const owner = new AbortController()
  const key = crypto.randomUUID()
  let latest: Pet | undefined
  let last = ''
  let drawing = false
  let revision = 0
  let polling = false
  const signal = owner.signal
  const leave = () =>
    void voicePost(petPath, petTag, { op: 'leave', key }, undefined, 1500, true).catch(() => {})
  const stop = () => {
    if (signal.aborted) return
    owner.abort()
    leave()
  }
  const fail = () => {
    if (signal.aborted) return
    stop()
    ready(false)
  }
  async function listen() {
    try {
      const start = Date.now()
      while (!signal.aborted) {
        const next = await voicePost(petPath, petTag, { op: 'next', key }, signal, 8000)
        if (signal.aborted) return
        if (!next.ok || (!next.ready && Date.now() - start > 30000)) return fail()
        if (next.ready) ready(true)
        if (
          next.event === 'hangup' ||
          next.event === 'hide' ||
          (next.event === 'primary' && next.rev === revision && !latest)
        )
          act(next.event)
      }
    } catch {
      fail()
    }
  }
  async function flush() {
    if (drawing) return
    drawing = true
    try {
      while (latest && !signal.aborted) {
        const pet = latest
        latest = undefined
        const reply = await voicePost(
          petPath,
          petTag,
          { op: 'paint', key, pet, rev: ++revision },
          signal,
          6500,
        )
        if (signal.aborted) {
          leave()
          return
        }
        if (!reply.ok) return fail()
        if (reply.ready) ready(true)
        if (!polling) {
          polling = true
          void listen()
        }
      }
    } catch {
      fail()
    } finally {
      drawing = false
    }
  }
  return {
    paint(pet: Pet) {
      const frame = JSON.stringify(pet)
      if (signal.aborted || last === frame) return
      last = frame
      latest = pet
      void flush()
    },
    stop,
  }
}
