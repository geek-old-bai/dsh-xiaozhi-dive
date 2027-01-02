// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { Outcome, Report } from '../tasks/mcp/contract.ts'
import { answerFor } from '../tasks/mcp/contract.ts'
import { spokenSummary } from '../tasks/dsh/summary.ts'
import type { lastTurn } from './last-turn.ts'
import { progressExcerpt } from './progress.ts'

export type Excerpt = { text: string; history: boolean; progress?: boolean }
type Last = ReturnType<typeof lastTurn>

export function resultNote(outcome: Outcome) {
  switch (outcome) {
    case 'complete':
      return '当前任务已结束。可以问“刚才的结果是什么？”'
    case 'running':
      return '当前 DSH 任务正在执行。'
    case 'approval':
      return 'DSH 正在等待你处理请求。'
    case 'unavailable':
      return '无法确认本轮结果，请在当前 DSH 会话核对。'
    default:
      return answerFor('current', outcome)
  }
}

/** One explicit request. No session identifier or history is passed to MCP.
 * Wait only for a follow-up submitted by this request, and only once. */
export class Lookup {
  raw: string
  request?: string
  end?: number
  taken = false
  #finish?: () => void
  #done = false
  #report: Report = 'running'
  constructor(raw: string) {
    this.raw = raw
  }
  get done() {
    return this.#done
  }
  get report() {
    return this.#report
  }
  settle(last: Last) {
    if (this.#done) return
    this.end = last.end
    if (last.outcome !== 'complete') return this.close(last.outcome)
    if (this.request && (last.rpcId !== this.request || last.usedTool)) return this.close('unavailable')
    if (!last.text) return this.close('noResult')
    // Match the sidebar's filename redaction and instruction filter when
    // reading a task summary. A history follow-up has its own answer.
    const summarize = !this.request && this.raw.includes('摘要') ? progressExcerpt : spokenSummary
    const summary = !last.privatePrompt && summarize(last.text)
    if (!summary) return this.close('privateResult')
    this.close({ outcome: 'complete', summary })
  }
  close(report: Report = 'blocked') {
    this.#report = report
    this.#done = true
    this.#finish?.()
  }
  async wait() {
    if (!this.#done)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => finish(), 2600)
        const finish = (this.#finish = () => {
          clearTimeout(timer)
          this.#finish = undefined
          resolve()
        })
      })
  }
}
