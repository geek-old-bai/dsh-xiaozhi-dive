// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

/** Small supervised sentence encoder. Only the read-only status class
 * can short-circuit the router. The other classes protect against topic drift. */
export const dimensions = 12
export const topics = ['status', 'audio', 'art', 'chat'] as const
export type Topic = (typeof topics)[number]
export type Encoder = { features: Record<string, number[]>; head: number[][] }
export function tokens(text: string) {
  const s = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
  const parts = new Set<string>()
  for (let i = 0; i < s.length; i++) {
    parts.add(s[i])
    if (i) parts.add(s.slice(i - 1, i + 1))
  }
  return Array.from(parts)
}
export function encode(net: Encoder, words: string[]) {
  const x = Array<number>(dimensions).fill(0)
  let used = 0
  for (const word of words) {
    const v = net.features[word]
    if (!v) continue
    used++
    for (let j = 0; j < dimensions; j++) x[j] += v[j]
  }
  const scale = 1 / Math.sqrt(1 + words.length)
  const vector = x.map((n) => Math.tanh(n * scale))
  const logits = net.head.map((row) => Math.exp(row.reduce((sum, w, j) => sum + w * vector[j], 0)))
  const total = logits.reduce((s, z) => s + z, 0)
  const scores = logits.map((n) => n / total)
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a])
  const confidence = scores[order[0]]
  return {
    vector,
    scale,
    scores,
    topic: topics[order[0]],
    confidence,
    margin: confidence - scores[order[1]],
    coverage: used / Math.max(1, words.length),
  }
}
