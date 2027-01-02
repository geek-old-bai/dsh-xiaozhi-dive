// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { ClientHost } from '#core/index.ts'
import { voiceHandler } from './handler.ts'
import { MCP_TAG, isRecord } from './voice-contract.ts'
import { Disclosure } from './mcp/device.ts'
import { parseAction, toolsFor, type Reply, type ToolEvent, type Mode } from './mcp/contract.ts'

type Registry = Parameters<ClientHost['provide']>[1]['mcp']
const refused = '当前请求未获确认，不能声称已经执行。'

/** Register before tools/list. Only the renderer holding the ephemeral lease
 * may consume a request. Ending a turn invalidates all outstanding tickets. */
function bind(mcp: Registry, mode: Mode) {
  const disposers: (() => void)[] = []
  let wake: (() => void) | undefined
  let policy: Disclosure | undefined
  let turn = 0,
    counter = 0
  const used = new Set<string>()
  const pending = new Map<number, { event: ToolEvent; sent: boolean; resolve: (text: string) => void }>()
  function end() {
    policy = undefined
    for (const item of pending.values()) item.resolve(refused)
    used.clear()
    wake?.()
  }
  function close() {
    end()
    for (const dispose of disposers.splice(0)) dispose()
  }
  try {
    for (const tool of toolsFor(mode)) {
      const { name } = tool
      disposers.push(
        mcp.registerTool(tool, (args, { signal }) => {
          const action = parseAction(mode, name, args)
          if (!action || signal.aborted || !policy?.allows(name) || used.has(name)) return refused
          used.add(name)
          // No ticket, no renderer round trip and no consumption of the
          // transcript or the one permitted summary on this turn.
          if (name === 'dsh_context') return policy.preflight
          const ticket = ++counter
          return new Promise<string>((resolve) => {
            const cancel = () => finish(refused)
            const timer = setTimeout(cancel, 4700)
            function finish(text: string) {
              clearTimeout(timer)
              signal.removeEventListener('abort', cancel)
              pending.delete(ticket)
              resolve(text)
            }
            signal.addEventListener('abort', cancel, { once: true })
            pending.set(ticket, { event: { type: 'tool', ticket, action }, sent: false, resolve: finish })
            wake?.()
          })
        }),
      )
    }
  } catch (error) {
    close()
    throw error
  }
  const next = () => [...pending.values()].find((p) => !p.sent)
  async function handle(input: Record<string, unknown>, signal: AbortSignal) {
    if (input.op === 'next') {
      if (wake) return { ok: false }
      if (!next())
        await new Promise<void>((resolve) => {
          const timer = setTimeout(done, 2500)
          function done() {
            clearTimeout(timer)
            signal.removeEventListener('abort', done)
            wake = undefined
            resolve()
          }
          wake = done
          signal.addEventListener('abort', done, { once: true })
        })
      const item = next()
      if (item && !signal.aborted) item.sent = true
      return { ok: true, turn, event: item?.event }
    }
    if (
      input.op === 'listen' &&
      typeof input.turn === 'number' &&
      Number.isSafeInteger(input.turn) &&
      input.turn > turn
    ) {
      end()
      turn = input.turn
      policy = new Disclosure(mode, input.report === true)
      return { ok: true }
    }
    if (input.turn !== turn || !policy) return { ok: false }
    if (input.op === 'finish') policy.finish(input.context)
    else if (input.op === 'end') end()
    else if (input.op === 'transcript' && typeof input.text === 'string' && input.text.length <= 512)
      policy.transcript(input.text)
    else if (input.op === 'reply' && typeof input.ticket === 'number' && isRecord(input.value)) {
      const item = pending.get(input.ticket)
      if (!item?.sent) return { ok: false }
      const text = policy.reply(item.event.action.name, input.value as Reply)
      if (!text) return { ok: false }
      item.resolve(text)
    } else return { ok: false }
    return { ok: true }
  }
  return { close, handle }
}

export function toolHandler(mcp: Registry, lifetime: AbortSignal) {
  let session: (ReturnType<typeof bind> & { key: string }) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  function close() {
    clearTimeout(timer)
    session?.close()
    session = undefined
  }
  lifetime.addEventListener('abort', close, { once: true })
  return voiceHandler(
    MCP_TAG,
    8192,
    async (input, signal) => {
      const { key, op, mode } = input
      if (lifetime.aborted || typeof key !== 'string' || !/^[a-f0-9-]{36}$/.test(key)) return
      if (op === 'open') {
        if (session || (mode !== 'current' && mode !== 'dsh')) return { ok: false }
        session = { key, ...bind(mcp, mode) }
      }
      if (!session || key !== session.key) return { ok: false }
      clearTimeout(timer)
      timer = setTimeout(close, 30000)
      if (op === 'close') close()
      else if (op !== 'open') return session.handle(input, signal)
      return { ok: true }
    },
    lifetime,
  )
}
