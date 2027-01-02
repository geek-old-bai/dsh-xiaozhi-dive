// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { createHash } from 'node:crypto'
import { sightRequest } from '../tasks/dsh/sight.ts'
import { inspectionChoice, modelKey } from './vision-choice.ts'
import type { Agent } from './vision-host.ts'

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const ttl = 300_000 // Includes the native per-application approval window.
type Permit = {
  agent: WeakRef<Agent>
  question: string
  provider: string
  model: string
  consent: string
  issued: number
  abort: AbortController
  used: boolean
}

/** One host instance per plugin. The RPC id identifies the primary reader
 * only. A separate authenticated request authorizes one matching review. */
export class VisionReviews {
  readonly #pending = new Map<string, Permit>()
  readonly #revoked = new Map<string, number>()

  #prune(now: number) {
    for (const [token, at] of this.#revoked) if (now - at > ttl) this.#revoked.delete(token)
    for (const [id, permit] of this.#pending) {
      if (now < permit.issued || now - permit.issued >= ttl || !permit.agent.deref()) {
        this.#pending.delete(id)
        permit.abort.abort()
      }
    }
  }
  register(msg: Record<string, unknown>, agents?: { get(id: string): Agent | undefined }) {
    const { op, consent, id, session, text } = msg
    if (!modelKey(consent)) return
    const now = Date.now()
    this.#prune(now)
    if (op === 'revoke' && Object.keys(msg).length === 2) {
      for (const [key, permit] of this.#pending) {
        if (consent === permit.consent) {
          this.#pending.delete(key)
          permit.abort.abort()
        }
      }
      if (this.#revoked.size >= 256) this.#revoked.delete(this.#revoked.keys().next().value!)
      this.#revoked.set(consent, now)
      return { ok: true }
    }
    if (
      op !== 'review' ||
      Object.keys(msg).length !== 5 ||
      typeof id !== 'string' ||
      !modelKey(inspectionChoice(id)) ||
      typeof session !== 'string' ||
      !session ||
      session.length > 256 ||
      typeof text !== 'string'
    )
      return
    const target = sightRequest(text)
    if (target?.kind !== 'window' || target.edit) return
    if (this.#revoked.has(consent) || this.#pending.has(id) || this.#pending.size >= 128)
      return { ok: false }
    const agent = agents?.get(session)
    if (!agent || agent.id !== session || agent.session.id !== session) return { ok: false }
    const selected = agent.model.current()
    if (!selected?.provider || !selected.model) return { ok: false }
    this.#pending.set(id, {
      agent: new WeakRef(agent),
      question: digest(text),
      provider: selected.provider,
      model: selected.model,
      consent,
      issued: now,
      abort: new AbortController(),
      used: false,
    })
    return { ok: true }
  }

  take(id: string, agent: Agent, text: string) {
    this.#prune(Date.now())
    const permit = this.#pending.get(id)
    if (!permit || permit.used) return
    permit.used = true
    const current = agent.model.current()
    if (
      permit.agent.deref() !== agent ||
      permit.question !== digest(text) ||
      current?.provider !== permit.provider ||
      current.model !== permit.model
    ) {
      this.#pending.delete(id)
      return
    }
    return {
      signal: AbortSignal.any([
        permit.abort.signal,
        AbortSignal.timeout(Math.max(0, ttl - (Date.now() - permit.issued))),
      ]),
      release: () => {
        if (this.#pending.get(id) === permit) this.#pending.delete(id)
        permit.abort.abort()
      },
    }
  }
  clear() {
    for (const permit of this.#pending.values()) permit.abort.abort()
    this.#pending.clear()
    this.#revoked.clear()
  }
}
