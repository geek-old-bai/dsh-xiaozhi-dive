// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { officialControl, type CallView } from './official-control.ts'
import type { SessionApi } from './api.ts'

type View = {
  live: () => boolean
  render: (value?: CallView) => void
  notice: (text: string, activation: boolean) => void
}
type SessionCall = {
  id: string
  phone: ReturnType<typeof officialControl>
  view?: View
  last?: CallView
}

/** Own the phone at the conversation, not at the replaceable input.
 * A React commit may retire one composer and mount another synchronously.
 * No timer, microphone permission or detached controller survives a real
 * page change. Two different sessions never adopt one another's call. */
export function sessionPhones(
  core: XiaozhiDiveUI['xiaozhiClient'],
  api: Partial<SessionApi>,
  create = officialControl,
) {
  const calls = new WeakMap<HTMLElement, SessionCall>()
  return function attach(chat: HTMLElement, id: string, view: View) {
    let slot = calls.get(chat)
    const same = () => chat.isConnected && chat.dataset.conversationSession === id
    if (slot && (slot.id !== id || !same() || slot.view)) {
      slot.phone.close('', false, 'session')
      slot = undefined
    }
    if (!slot) {
      const current: SessionCall = {
        id,
        phone: create(
          core,
          api,
          id,
          () => !!current.view?.live(),
          (value) => {
            current.last = value
            current.view?.render(value)
          },
          (text, activation) => current.view?.notice(text, activation),
        ),
      }
      slot = current
      calls.set(chat, current)
    }
    const owner = slot
    owner.view = view
    view.render(owner.last)
    return {
      phone: owner.phone,
      detach() {
        if (owner.view !== view) return
        owner.view = undefined
        const release = () => {
          if (owner.view || calls.get(chat) !== owner) return
          calls.delete(chat)
          owner.phone.close('', false, 'session')
        }
        if (!same() || !owner.phone.active) release()
        else queueMicrotask(release)
      },
    }
  }
}
