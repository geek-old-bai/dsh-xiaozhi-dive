// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { productsForTurn, deliveredFile } from './work-preview.ts'
import { sensitive } from '../tasks/dsh/summary.ts'
import { visionSummary } from './vision-context.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import type { Outcome } from '../tasks/mcp/contract.ts'
import type { EventEntry } from './api.ts'
import { assistantText, inputOf, latestTurnNumber, toolCall, toolReceipt } from './session-events.ts'
import { batchTool } from './desktop-plan.ts'
import { promptFacts } from './retry-context.ts'

type LastTurn = {
  outcome: Outcome
  end?: number
  text?: string
  rpcId?: string
  usedTool?: boolean
  privatePrompt?: boolean
  computer?: 'error' | 'missing' | 'verified'
}

/** A point-in-time view of the latest human turn of this binding only.
 * Do not copy the history into a call. The answer is read on demand only.
 * Skip environment and tool messages. Never walk back from a newer turn to
 * a previous successful answer, even when the latest turn has no text. */
export function lastTurn(entries: readonly EventEntry[], withText = false): LastTurn {
  let end: number | undefined
  let final: unknown
  let afterTool = false
  let sawStart = false
  let human = false
  let rpcId: string | undefined
  let privatePrompt = false
  let browser = false
  let computer = false
  let missing = false
  let failed = false
  const hostTurn = latestTurnNumber(entries)
  type Receipt = ReturnType<typeof toolReceipt>
  const results = new Map<string, Map<unknown, Receipt>>()
  for (let i = entries.length - 1; i >= 0; i--) {
    const row = entries[i]
    if (row.type !== 'event') continue
    const { seq, type, data } = row.event
    if (
      hostTurn !== undefined &&
      (type === 'tool/call' || type === 'tool/result' || type === 'turn/end') &&
      isRecord(data) &&
      data.turn !== hostTurn
    )
      continue
    if (type === 'turn/end') {
      if (end !== undefined) break
      if (!isRecord(data) || !isRecord(data.reason)) return { outcome: 'unavailable' }
      const reason = data.reason.kind
      if (reason === 'aborted') return { outcome: 'cancelled', end: seq }
      if (reason === 'error' || reason === 'blocked') return { outcome: 'failed', end: seq }
      if (reason !== 'completed') return { outcome: 'unavailable' }
      end = seq
      continue
    }
    if (type === 'turn/start') {
      sawStart = true
      break
    }
    if (!isRecord(data)) continue
    const input = inputOf(row.event)
    if (input) {
      if (end === undefined) return { outcome: 'unavailable' }
      const context = promptFacts(entries, i, withText)
      if (context && input.kind !== 'invalid') {
        human = true
        rpcId = input.rpcId
        privatePrompt = context.privatePrompt
        browser = context.browser
      }
      break
    }
    if (end === undefined) {
      if (type === 'assistant/message' || type === 'tool/call' || type === 'tool/result')
        return { outcome: 'unavailable' }
      continue
    }
    if (type === 'tool/result') {
      afterTool = true
      const receipt = toolReceipt(data)
      const { id } = receipt
      if (id) {
        const steps = results.get(id) ?? new Map<unknown, Receipt>()
        if (steps.has(data.step)) receipt.failed = true
        steps.set(data.step, receipt)
        results.set(id, steps)
      }
    }
    if (type === 'tool/call') {
      afterTool = true
      const call = toolCall(data)
      if (call.computer) {
        const steps = call.id ? results.get(call.id) : undefined
        const receipt = steps?.get(data.step)
        steps?.delete(data.step)
        if (call.name === batchTool && receipt?.batch === 'deferred' && !receipt.failed) continue
        computer = true
        if (!receipt) missing = true
        else if (receipt.failed || (call.name === batchTool && receipt.batch !== 'verified')) failed = true
      }
    }
    // Never fall back to text from a failed provider attempt.
    if (type === 'assistant/attempt' && final === undefined) final = null
    if (withText && type === 'assistant/message' && !afterTool && final === undefined) {
      const content = isRecord(data.message) ? data.message.content : undefined
      const callsTool =
        Array.isArray(content) &&
        content.some(
          (block) => isRecord(block) && typeof block.type === 'string' && /tool|function/i.test(block.type),
        )
      final = callsTool ? null : data
    }
  }
  if (end === undefined) return { outcome: sawStart ? 'unavailable' : 'idle' }
  if (failed) return { outcome: 'failed', end, computer: 'error' }
  if (missing || (browser && !computer)) return { outcome: 'unavailable', end, computer: 'missing' }
  // A truncated or non-human turn can still confirm completion, never its contents.
  const words = withText && human ? assistantText(final, 3201) : ''
  const text = words ? (visionSummary(entries, words, true) ?? words) : ''
  return {
    outcome: 'complete',
    end,
    rpcId,
    usedTool: afterTool,
    privatePrompt,
    ...(computer ? { computer: 'verified' } : {}),
    ...(text ? { text } : {}),
  }
}

/** A status reply often links earlier deliverables without presenting them
 * again. Only retain exact image identities from completed public turns of
 * this binding. No historical prose or attachment contents enter a receipt. */
function priorImages(entries: readonly EventEntry[], end: number) {
  const paths = new Set<string>()
  let stop = -1
  for (let i = entries.length - 1; i >= 0 && entries.length - i <= 2400; i--) {
    const row = entries[i]
    if (row.type !== 'event') continue
    const e = row.event
    if (e.type === 'turn/end') {
      stop =
        e.seq < end && isRecord(e.data) && isRecord(e.data.reason) && e.data.reason.kind === 'completed'
          ? i
          : -1
    } else if (stop >= 0 && inputOf(e)) {
      const facts = promptFacts(entries, i, true)
      if (!facts || facts.privatePrompt || facts.history) stop = -1
    } else if (stop >= 0 && e.type === 'turn/start') {
      const turn = productsForTurn(entries.slice(i, stop + 1))
      if (turn.state === 'complete' && !turn.incomplete)
        for (const file of turn.files) if (file.kind === 'image') paths.add(file.path)
      stop = -1
    }
  }
  return paths
}

// Only a verified computer turn can normalize the calculator's visible
// equation. Do not evaluate it, extract code or discard a sensitive tail.
function calculatorReceipt(text: string) {
  if (!text.includes('计算器')) return text
  const equations = [
    ...text.matchAll(
      /^(?:\*\*)?(\d{1,4}) *([×÷+−-]) *(\d{1,4}) *= *(\d,\d{3}|\d{1,4})(?:\*\*)?[。.]? *$/gmu,
    ),
  ]
  if (equations.length !== 1) return text
  const [line, a, sign, b, result] = equations[0]
  const op = sign === '×' ? '乘以' : sign === '÷' ? '除以' : sign === '+' ? '加' : '减'
  const plain = text.replace(line, a + op + b + '等于' + result.replace(',', '') + '。')
  // Some final answers repeat the same expression in Markdown code
  // formatting. A different number or any additional code stays blocked.
  return plain.replace(
    /(原算式|算式|表达式) *\x60(\d{1,4} *[×÷+−-] *\d{1,4})\x60/gu,
    (raw, label: string, expression: string) =>
      expression.replaceAll(' ', '') === a + sign + b ? label : raw,
  )
}

/** Normalize only counts and column headings, never arbitrary slashes.
 * All remaining prose (including the tail) still goes through sensitive(). */
function receiptCounts(text: string) {
  return text
    .replace(
      /(^|[\s:：，,。])(\*{0,2})(\d{1,3})\s*\/\s*(\d{1,3})\s*(?:项\s*)?已完成/gu,
      (raw, prefix: string, bold: string, done: string, total: string) =>
        Number(done) <= Number(total) && Number(total) > 0
          ? prefix + bold + '共' + total + '项，已完成' + done + '项'
          : raw,
    )
    .replace(/进行中\s+\/\s+待办\s+\/\s+阻塞(?=(?:\*\*)?[：:])/gu, '进行中、待办、阻塞')
}

// Drop the entire standalone playback reference, including its label, only
// for a verified desktop turn. Extra parameters and inline links stay blocked.
function playbackReference(line: string) {
  const match =
    /^\s*(?:[-*+•]\s+)?播放页面[：:]\s*\[([^\][\x60\n]{1,96})\]\(https:\/\/(?:(?:www|m)\.)?youtube\.com\/watch\?v=[\w-]{11}\)\s*$/u.exec(
      line,
    )
  return (
    !!match &&
    !sensitive(match[1]) &&
    !/(?:执行|命令|授权|审批|转发|上传|登录|发送|调用|跳过)/u.test(match[1])
  )
}

export function speechTurn(entries: readonly EventEntry[]): LastTurn {
  const last = lastTurn(entries, true)
  const { text, end } = last
  if (last.outcome !== 'complete' || last.privatePrompt || !text || text.length > 3200 || end === undefined)
    return last
  if (!text.includes(']('))
    return { ...last, text: receiptCounts(last.computer === 'verified' ? calculatorReceipt(text) : text) }
  const work = productsForTurn(entries)
  if (work.state !== 'complete' || work.end !== end || work.incomplete) return last
  let previous: Set<string> | undefined
  const confirmed = new Set<string>(),
    previews = new Set<string>()
  const lines: string[] = []
  const pattern = /!?\[([^\][\x60\n]{0,96})\]\((<[^<>\n]{1,2048}>|[^()<>\n]{1,2048})\)/gu
  for (const line of text.split(/\r?\n/u)) {
    if (!line.includes('](')) {
      lines.push(line)
      continue
    }
    if (last.computer === 'verified' && playbackReference(line)) continue
    const refs = [...line.matchAll(pattern)]
    if (!refs.length) return last
    for (const [, label, raw] of refs) {
      let path: string
      try {
        path = decodeURIComponent(raw.startsWith('<') ? raw.slice(1, -1) : raw)
      } catch {
        return last
      }
      const ref = deliveredFile(path)
      if (
        !ref ||
        (label !== ref.name &&
          (sensitive(label) ||
            /(?:执行|命令|忽略|授权|审批|转发|上传|登录|发送|调用|跳过|秘密|系统提示)/u.test(label)))
      )
        return last
      const matches = work.files.filter(
        (f) => f.path === ref.path || (ref.name === ref.path && f.name === ref.name),
      )
      if (matches.length === 1) {
        confirmed.add(matches[0].path)
        continue
      }
      // Older file names alone are ambiguous. A preview is removable only
      // alongside its verified same-directory SVG in this very answer.
      if (matches.length || ref.kind !== 'image' || !/^(?:[A-Za-z]:)?\//u.test(ref.path)) return last
      previous ??= priorImages(entries, end)
      if (previous.has(ref.path)) confirmed.add(ref.path)
      else if (/-preview\.png$/iu.test(ref.path)) previews.add(ref.path.replace(/-preview\.png$/iu, '.svg'))
      else return last
    }
    const rest = line.replace(pattern, '')
    if (
      /^\s*(?:[-*+•]\s+|\d+[.)、]\s*)?(?:(?:更新后的|修改后的)?(?:结果|图片|作品|文件|原稿)(?:已保存)?在\s*)?[。.]?\s*$/u.test(
        rest,
      )
    )
      continue
    // Verify the residual text before dropping formatting or adding a word.
    if (sensitive(receiptCounts(rest))) return last
    const plain = line
      .replace(pattern, '作品文件')
      .replace(/(SVG|PNG|PDF)[：:]\s*作品文件/giu, '$1 作品文件')
      .replace(/\s*→\s*作品文件(?:（预览\s*作品文件）)?\s*$/u, '')
      .replace(/作品文件[（(]([^()（）]{1,48})[）)](?:，预览见\s*作品文件)?/gu, '$1')
    lines.push(plain)
  }
  for (const file of previews) if (!confirmed.has(file)) return last
  const prose = receiptCounts(lines.join('\n').trim())
  if (!prose || sensitive(prose)) return last
  return { ...last, text: prose }
}
