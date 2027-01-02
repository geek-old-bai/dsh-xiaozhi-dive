// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import type { EventEntry, SessionApi } from '../src/dsh/api.ts'
import { NativeDialogue } from '../src/dsh/native-dialogue.ts'
import type { Classify } from '../src/dsh/intent-contract.ts'
import type { Progress } from '../src/dsh/progress.ts'

const content = (text: string) => [{ type: 'text', text }]
export const prompt = (text: string, rpcId?: string) => ({
  source: { kind: 'user', rpcId },
  content: content(text),
})
export async function conversation(running = true, classify?: Classify) {
  const entries: EventEntry[] = []
  const actions: string[] = []
  const notes: string[] = []
  const progress: (Progress | undefined)[] = []
  const pending = new Map<string, unknown>()
  const sessionId = 'bear'
  const state = {
    running,
    receipt: Promise.resolve(),
    id: '',
    emit: () => {},
    dialog: () => {},
  }
  const append = (type: string, data: unknown) => {
    entries.push({ type: 'event', event: { seq: entries.length, type, data } })
    state.emit()
  }
  const assistant = (text: string) => append('assistant/message', { message: { content: content(text) } })
  const finish = () => {
    state.running = false
    append('turn/end', { reason: { kind: 'completed' } })
  }
  if (running) {
    append('turn/start', {})
    append('user/message', prompt('画一只小熊'))
    assistant('小熊的轮廓已经画好。')
  }
  const subscribe = () => () => {}
  const api: SessionApi = {
    uiWorkspace: { openSession: () => assert.fail('unexpected navigation') },
    sessions: {
      list: { getSnapshot: () => ({ byId: {} }), subscribe },
      create: async () => sessionId,
      retain: () => ({
        ready: Promise.resolve({
          sessionId,
          session: {
            sessionId,
            subscribe,
            getSnapshot: () => ({ sessionId, running: state.running }),
            async prompt(parts, mode, _, id) {
              actions.push(mode + ' ' + parts[0].text)
              state.id = id!
              await state.receipt
              return { ok: true, value: { accepted: true } } as const
            },
            async cancel() {
              actions.push('cancel')
              return { ok: true, value: { accepted: true } } as const
            },
            async updateQueue() {
              throw Error('not allowed')
            },
          },
          eventSource: {
            getSnapshot: () => ({ entries }),
            subscribe(fn) {
              state.emit = fn
              return () => {
                state.emit = () => {}
              }
            },
          },
        }),
        release() {},
      }),
    },
    workspaces: { list: { getSnapshot: () => ({ items: [] }), subscribe } },
    uiSession: {
      pendingInteractions: {
        getSnapshot: () => pending,
        subscribe(fn) {
          state.dialog = fn
          return () => {
            state.dialog = () => {}
          }
        },
      },
    },
    remote: {
      session: {
        async state() {
          return {
            ok: true,
            value: { running: state.running, queue: [], pendingInput: pending.size ? ['permission'] : [] },
          }
        },
      },
    },
  }
  const transitions: string[] = []
  const link: NativeDialogue = new NativeDialogue(api, sessionId, undefined, {
    stateChanged: () => transitions.push(link.status),
    classify,
    visible: () => true,
    note: (text) => notes.push(text),
    progress: (item) => progress.push(item),
    close: () => assert.fail('unexpected hangup'),
  })
  assert.ok(await link.connect())
  function say(text: string) {
    link.begin()
    return link.official(text)
  }
  return {
    link,
    entries,
    actions,
    notes,
    progress,
    pending,
    append,
    state,
    say,
    assistant,
    finish,
    transitions,
  }
}
