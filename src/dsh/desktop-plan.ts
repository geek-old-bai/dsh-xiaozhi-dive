// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { isRecord } from '../tasks/voice-contract.ts'

export const openTool = 'xiaozhi_dive_open_app'
export const openVerified = '已核实指定应用有可见窗口。未向窗口发送输入。'
export const batchTool = 'xiaozhi_dive_control_batch'
type LocalAction = typeof openTool | typeof batchTool
export type LoopRequest = {
  sessionId?: string
  purpose?: string
  signal?: AbortSignal
  messages: readonly unknown[]
  tools?: readonly { name: string }[]
}
type Step = { signal: AbortSignal; step: number }
type Match = { id: string; rpcId: string; text: string }
type Ticket = { name: 'skill' | LocalAction; id: string; verified?: boolean }
type Dispatch = { name: string; callId?: string; parent?: unknown; arguments: unknown }
type Outcome = { isError: boolean; value?: unknown }
type Decision = Ticket | string

// Only emit a proposal in the DSH loop. DSH records it and applies its own
// tool registry, pre-execution policy, approvals and cancellation signal.
export async function* localStream(decision: Decision) {
  if (typeof decision === 'string') {
    yield { type: 'block-start', blockType: 'text', index: 0 }
    yield { type: 'text-delta', index: 0, text: decision }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: decision } }
    yield { type: 'finish', reason: { kind: 'stop' } }
    return
  }
  const { name, id } = decision
  const args = name === 'skill' ? '{"name":"computer-use"}' : '{}'
  yield { type: 'block-start', blockType: 'tool-call', index: 0 }
  yield { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: args }
  yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: args } }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

export function lastInput(messages: readonly unknown[], expected: Match) {
  const user = messages.findLast(
    (m) =>
      isRecord(m) &&
      m.role === 'user' &&
      (!isRecord(m.source) || m.source.kind === 'user' || m.source.kind === 'retry'),
  )
  if (
    !isRecord(user) ||
    user.id !== expected.id ||
    !isRecord(user.source) ||
    user.source.kind !== 'user' ||
    user.source.rpcId !== expected.rpcId ||
    !Array.isArray(user.content) ||
    user.content.length !== 1
  )
    return false
  const part = user.content[0]
  return isRecord(part) && part.type === 'text' && part.text === expected.text
}

function toolReceipt(last: unknown, id: string) {
  return (
    isRecord(last) &&
    last.role === 'tool' &&
    last.toolCallId === id &&
    last.isError === false &&
    isRecord(last.source) &&
    last.source.kind === 'tool' &&
    last.source.callId === id
  )
}

function persisted(messages: readonly unknown[], ticket: Ticket) {
  const last = messages.findLast((m) => isRecord(m) && (m.role === 'tool' || m.role === 'assistant'))
  return toolReceipt(last, ticket.id)
}

function retained(messages: readonly unknown[], id: string) {
  return messages.some(
    (m) =>
      isRecord(m) &&
      toolReceipt(m, id) &&
      Array.isArray(m.content) &&
      m.content.some(
        (part: unknown) =>
          isRecord(part) && part.type === 'text' && typeof part.text === 'string' && !!part.text.trim(),
      ),
  )
}

const unverified = '本地未能核实应用窗口，已停止操作。请查看 DSH 的工具回执。'
const missingSkill = '未能确认 DSH 的电脑操作规则，本轮已停止。'

// One plan per admitted message, never a general model replacement. The only
// mutating candidate is the predeclared, argument-free application tool.
export class DesktopPlan {
  #step: Step
  #input: Match
  #reply?: string
  #action: LocalAction
  #ticket?: Ticket
  #handled = 0
  #finished?: { text?: string }
  constructor(step: Step, input: Match, reply?: string, action: LocalAction = openTool) {
    this.#step = step
    this.#input = input
    this.#reply = reply
    this.#action = action
  }
  // An undefined reply hands an unsupported, untouched request back to DSH.
  // This still requires both the live and persisted receipts in decide().
  batchResult(text: string | undefined) {
    if (this.#action === batchTool && this.#ticket?.name === batchTool && !this.#finished)
      this.#reply = text
  }
  advance(step: Step) {
    if (this.#finished) return
    if (this.#step.signal !== step.signal || step.step !== this.#step.step + 1) this.#stop()
    this.#step = step
  }
  receipt(exec: Dispatch, result: Outcome, visible: boolean) {
    const ticket = this.#ticket
    if (
      this.#finished ||
      !ticket ||
      exec.parent ||
      exec.name !== ticket.name ||
      exec.callId !== ticket.id ||
      ticket.verified !== undefined
    )
      return
    const value = result.value
    ticket.verified =
      result.isError === false &&
      isRecord(exec.arguments) &&
      (ticket.name === 'skill'
        ? exec.arguments.name === 'computer-use' &&
          isRecord(value) &&
          value.name === 'computer-use' &&
          value.provider === 'dsh-cua' &&
          typeof value.content === 'string' &&
          !!value.content.trim()
        : Object.keys(exec.arguments).length === 0 && visible)
  }
  #issue(name: Ticket['name']): Ticket {
    const ticket = { name, id: 'call_' + crypto.randomUUID().replaceAll('-', '') }
    this.#ticket = ticket
    return ticket
  }
  #end(text?: string) {
    this.#finished = { text }
    return text
  }
  #stop() {
    return this.#end(
      this.#ticket ? (this.#ticket.name === this.#action ? this.#unverified() : missingSkill) : undefined,
    )
  }
  #unverified() {
    return this.#action === batchTool ? '没有收到完整的控件操作回执，已停止，未重试。' : unverified
  }
  allowsOpen(callId?: string) {
    if (this.#step.signal.aborted) return false
    if (this.#finished) return this.#action === openTool && this.#finished.text === undefined
    const ticket = this.#ticket
    return ticket?.name === this.#action && ticket.id === callId && ticket.verified === undefined
  }
  decide(request: LoopRequest, live: boolean, available: boolean, loaded?: string): Decision | undefined {
    if (
      request.purpose !== undefined ||
      !Object.isFrozen(request) ||
      request.signal !== this.#step.signal ||
      this.#step.signal.aborted ||
      !Array.isArray(request.messages)
    )
      return
    const ticket = this.#ticket
    const matches = lastInput(request.messages, this.#input)
    // Rebuilt requests must not ask a second planner to repeat an attempted action.
    if (this.#finished) return matches ? this.#finished.text : undefined
    if (this.#handled === this.#step.step || !matches) return this.#stop()
    this.#handled = this.#step.step
    if (ticket?.name === this.#action)
      return this.#end(
        ticket.verified && persisted(request.messages, ticket) ? this.#reply : this.#unverified(),
      )
    if (ticket && (!ticket.verified || !persisted(request.messages, ticket))) return this.#stop()
    const has = (key: string) => request.tools?.some((t) => t.name === key)
    if (!live || !available || !has('cua_run_code') || (this.#reply && !has(this.#action)))
      return this.#end()
    if (!ticket) {
      if (!has('skill') || (!this.#reply && loaded && retained(request.messages, loaded)))
        return this.#end()
      return this.#issue('skill')
    }
    // Tasks outside the bounded local plans use the model after skill loading.
    if (!this.#reply) return this.#end()
    return this.#issue(this.#action)
  }
  get skillReceipt() {
    return this.#ticket?.name === 'skill' && this.#ticket.verified ? this.#ticket.id : undefined
  }
}
