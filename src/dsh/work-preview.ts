// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { EventEntry } from './api.ts'
import type { PreviewRequest } from '../tasks/dsh/follow-up.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import { inputOf, toolCall, toolReceipt } from './session-events.ts'
import { promptFacts } from './retry-context.ts'

export interface PreviewPane {
  mounted?: { getSnapshot(): string | undefined }
  openResource(address: string): void
  active?(): { contentId: string; title: string } | undefined
  isExpanded?(): boolean
}
export type PreviewCard = { text: string; edit?: boolean; items?: { name: string; select: () => void }[] }
type Product = { kind: Exclude<PreviewRequest['kind'], 'main'>; path: string; name: string }
export type ProductTurn = {
  state: 'working' | 'complete' | 'failed' | 'cancelled' | 'empty'
  input: number
  end: number
  files: Product[]
  incomplete?: boolean
}
const extensions = {
  web: ['html', 'htm'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp'],
  document: ['pdf', 'docx', 'pptx', 'xlsx', 'xls', 'csv', 'txt', 'md', 'mdx', 'rtf', 'odt', 'ods', 'odp'],
  media: ['mp4', 'wav', 'webm', 'mp3', 'ogg', 'mov', 'm4a', 'glb', 'gltf', 'obj'],
} as const
const types = new Map<string, Product['kind']>()
for (const [kind, exts] of Object.entries(extensions))
  for (const ext of exts) types.set(ext, kind as Product['kind'])

// One vector work is often delivered alongside a raster preview. Compare
// full normalized paths, including the directory and exact stem case. Keep
// the original two entries for an explicit ordinal or preview selection.
export function renderedPair(paths: readonly string[]) {
  if (paths.length !== 2) return false
  const source = paths.find((path) => /\.svg$/iu.test(path))
  const image = paths.find((path) => /\.(?:png|webp|jpe?g)$/iu.test(path))
  if (!source || !image) return false
  const base = source.slice(0, -4)
  const stem = image.slice(0, image.lastIndexOf('.'))
  return !!base && !base.endsWith('/') && (stem === base || stem === base + '-preview')
}

/** Only DSH's declared files and successful native file mutation receipts
 * qualify. Do not parse prose, markup, command strings or cloud arguments. */
export function deliveredFile(path: unknown): Product | undefined {
  if (typeof path !== 'string' || !path || path.length > 2048 || /[\p{Cc}\p{Cf}<>|?"*]/u.test(path)) return
  const normalized = path.replaceAll('\\', '/').replace(/^(?:\.\/)+/u, '')
  if (normalized.startsWith('//') || /:/.test(normalized.replace(/^[a-z]:\//iu, ''))) return
  const parts = normalized.replace(/^(?:[a-z]:)?\//iu, '').split('/')
  if (
    parts.some(
      (s) =>
        !s ||
        s === '.' ||
        s === '..' ||
        /[. ]$/u.test(s) ||
        /^(?:\.git|\.ssh|\.aws|\.env(?:\..*)?|CON|NUL|PRN|AUX|COM\d|LPT\d)$/iu.test(s),
    )
  )
    return
  const name = parts[parts.length - 1]
  if (name.startsWith('.') || !name.includes('.')) return
  const kind = types.get(name.split('.').pop()!.toLowerCase())
  if (!kind) return
  return { name, kind, path: normalized }
}
function unique(values: Product[]) {
  const files = new Map<string, Product>()
  for (const f of values) {
    const key = /^[A-Za-z]:\//u.test(f.path) ? f.path.toLowerCase() : f.path
    files.set(key, f)
  }
  return [...files.values()]
}

export function productsForTurn(entries: readonly EventEntry[]): ProductTurn {
  const empty: ProductTurn = { state: 'empty', input: -1, end: -1, files: [] }
  let i = entries.length - 1
  // A recent answer to a plug-in history question is not a new deliverable.
  // Never step behind a cancelled/failed turn, another task or a partial window.
  for (let tries = 0; tries < 5 && i >= 0; tries++) {
    let end = -1,
      input = -1,
      history = false
    let completed = false,
      started = false
    let turn: unknown
    const declared: Product[] = []
    const written: Product[] = []
    const calls = new Map<string, Product | undefined>()
    let presented = false,
      incomplete = false
    for (; i >= 0; i--) {
      const row = entries[i]
      if (row.type !== 'event') continue
      const { seq, type, data } = row.event
      if (!isRecord(data)) continue
      if (type === 'turn/end') {
        if (end >= 0 || input >= 0) break
        if (!isRecord(data.reason)) return empty
        if (data.reason.kind !== 'completed')
          return { ...empty, state: data.reason.kind === 'aborted' ? 'cancelled' : 'failed', end: seq }
        completed = true
        end = seq
        turn = data.turn
      } else if (type === 'turn/start') {
        started = true
        i--
        break
      } else if (inputOf(row.event)) {
        if (input < 0) {
          const context = promptFacts(entries, i)
          if (!context) return empty
          input = seq
          history = context.history
        }
      } else if (completed && (turn === undefined || data.turn === undefined || turn === data.turn)) {
        if (type === 'deliverables/presented' && Array.isArray(data.files)) {
          presented = true
          const group = data.files.map((item) => (isRecord(item) ? deliveredFile(item.path) : undefined))
          if (!group.length || group.some((file) => !file)) incomplete = true
          declared.unshift(...group.filter((f): f is Product => !!f))
        } else if (type === 'tool/result') {
          const { id, failed } = toolReceipt(data)
          if (id) {
            const file = deliveredFile(isRecord(data.meta) ? data.meta.path : undefined)
            calls.set(id, failed || calls.has(id) ? undefined : file)
          }
        } else if (type === 'tool/call') {
          const { id, name } = toolCall(data)
          if (!id) continue
          const file = calls.get(id)
          calls.delete(id)
          if (file && name && ['write', 'edit', 'str_replace_editor'].includes(name)) written.unshift(file)
        }
      }
    }
    if (!completed) return started || input >= 0 ? { ...empty, state: 'working', input } : empty
    if (input < 0) return empty
    if (history && !presented && !written.length) continue
    return {
      state: 'complete',
      input,
      end,
      files: unique(presented ? declared : written),
      ...(incomplete ? { incomplete: true } : {}),
    }
  }
  return empty
}

/** One HTML exhibit with image assets is the main work. Never guess between
 * two equally plausible outputs. A spoken ordinal refers to the shown order. */
export function candidates(files: Product[], request: PreviewRequest): Product[] {
  let pool = request.kind === 'main' ? files : files.filter((file) => file.kind === request.kind)
  if (request.number !== undefined) return pool.slice(request.number - 1, request.number)
  if (request.kind === 'main' && pool.length > 1) {
    const primary = pool.filter(
      (f) => f.kind === 'web' || (f.kind === 'document' && !/\.(?:txt|md|mdx)$/iu.test(f.name)),
    )
    if (
      primary.length === 1 &&
      (primary[0].kind === 'web' || pool.every((f) => f.kind === 'document' || f.kind === 'image'))
    )
      pool = primary
  }
  return pool
}

export function productAddress(sessionId: string, file: Product) {
  const part = (s: string) => encodeURIComponent(s).replace(/%3A/giu, ':')
  return 'dsh-resource://file/session/' + part(sessionId) + '/' + file.path.split('/').map(part).join('/')
}

export function showProduct(pane: PreviewPane, sessionId: string, file: Product) {
  if (!sessionId || !deliveredFile(file.path) || (pane.mounted && pane.mounted.getSnapshot() !== sessionId))
    return false
  const address = productAddress(sessionId, file)
  pane.openResource(address)
  const active = pane.active?.()
  return active?.contentId === address || (active?.title === file.name && pane.isExpanded?.())
    ? 'opened'
    : 'requested'
}
