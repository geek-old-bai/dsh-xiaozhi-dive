// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { RouteLabel } from './intent-contract.ts'
import type { DiveRoute } from '../../types/api.d.ts'
import { readSetting } from '../settings-storage.ts'

export const layers = ['rule', 'context', 'model'] as const
export type Layer = (typeof layers)[number]
const titles = { rule: '规则', context: '上下文', model: 'DSH 模型' }
const labels: Record<RouteLabel | string, string> = {
  chat: '聊天',
  task: '提交任务',
  edit: '修改',
  ask: '追问',
  status: '查状态',
  cancel: '请求停止',
  unclear: '需澄清',
  quiet: '打断播报',
  stop: '挂断',
  result: '读结果',
  history: '查历史',
  open: '打开作品',
  fallback: '未判定',
}
const blank = () => ({ n: 0, hits: 0, ms: 0, fallbacks: 0, yes: 0, no: 0 })
type Counts = ReturnType<typeof blank>
type Stats = {
  counts: Record<Layer, Counts>
  last?: { id: string; layer: Layer; label: string; time: number; reviewed: boolean }
}
const empty = (): Stats => ({ counts: { rule: blank(), context: blank(), model: blank() } })
const key = 'dsh-xiaozhi-dive.route-totals.v2'
let memory = empty()
function read(): Stats {
  try {
    const raw = readSetting(localStorage, key)
    if (!raw) return empty()
    const data = JSON.parse(raw) as Stats
    for (const layer of layers) {
      const row = data.counts[layer]
      for (const k of Object.keys(blank()) as (keyof Counts)[])
        if (!Number.isSafeInteger(row[k]) || row[k] < 0) return empty()
    }
    if (data.last && (!layers.includes(data.last.layer) || !Object.hasOwn(labels, data.last.label)))
      return empty()
    return data
  } catch {
    return memory
  }
}
function save(data: Stats) {
  memory = data
  try {
    localStorage.setItem(key, JSON.stringify(data))
  } catch {
    /* ephemeral if storage is disabled */
  }
}
/** Local aggregate only. No transcript, summary, model payload or session identifier. */
export function traceRoute(onDecision?: (decision: DiveRoute) => void) {
  const start = performance.now()
  let finished = false
  return (
    tier: Layer,
    label: RouteLabel | 'open' | 'quiet' | 'stop' | 'result' | 'history' | 'fallback',
  ) => {
    if (finished) return
    finished = true
    const elapsed = Math.max(0, Math.round(performance.now() - start))
    const data = read()
    const row = data.counts[tier]
    row.n++
    row.ms += elapsed
    if (label !== 'fallback') row.hits++
    else row.fallbacks++
    data.last = {
      id: globalThis.crypto?.randomUUID?.() ?? String(performance.now()),
      layer: tier,
      label,
      time: Date.now(),
      reviewed: false,
    }
    save(data)
    onDecision?.({ layer: tier, label, elapsedMs: elapsed })
  }
}
export function routeStats() {
  return structuredClone(read())
}
export function resetStats() {
  save(empty())
}
export function rate(id: string, correct: boolean) {
  const data = read(),
    last = data.last
  if (!last || last.id !== id || last.reviewed || Date.now() - last.time > 300000) return false
  data.counts[last.layer][correct ? 'yes' : 'no']++
  last.reviewed = true
  save(data)
  return true
}
const pct = (n: number, total: number) => (total ? ((100 * n) / total).toFixed(1) + '%' : '—')
export function statsText() {
  const { counts, last } = read()
  const total = layers.reduce((sum, k) => sum + counts[k].n, 0)
  let reached = total
  const lines = layers.map((k) => {
    const { n, hits, ms, yes, no } = counts[k]
    // Each utterance has one final tier. A deeper tier also passed
    // through the preceding tiers without an accepted decision.
    const hitRate = pct(hits, reached)
    reached -= n
    const judged = yes + no
    return (
      titles[k] +
      ' · ' +
      hits +
      ' 次命中，层内命中率 ' +
      hitRate +
      '，占总量 ' +
      pct(hits, total) +
      '，回退 ' +
      counts[k].fallbacks +
      ' 次，平均判定耗时 ' +
      (n ? Math.round(ms / n) + ' ms' : '—') +
      '。已标记 ' +
      judged +
      ' 次，准确率 ' +
      pct(yes, judged) +
      '，误路由率 ' +
      pct(no, judged)
    )
  })
  const recent = last && Date.now() - last.time <= 300000 ? last : undefined
  if (recent)
    lines.push(
      '最近判断 · ' +
        titles[recent.layer] +
        ' · ' +
        labels[recent.label] +
        (recent.reviewed ? '（已标记）' : ''),
    )
  return { text: lines.join('\n'), id: recent && !recent.reviewed ? recent.id : undefined }
}
