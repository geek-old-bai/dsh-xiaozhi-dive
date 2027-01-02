// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { setTimeout as wait } from 'node:timers/promises'
import type { WindowSight } from '../tasks/dsh/sight.ts'
import {
  decodeLocations,
  locateProgram,
  type LocateTarget,
  type Photo,
  type PhotoError,
  type Zone,
} from './window-photo.ts'
import type { Agent, Services } from './vision-host.ts'
import { locateTexts, type TextLocation } from './local-ocr.ts'
import { maxWatchSeconds } from './vision-watch.ts'

export type AttachmentReader = {
  readImage(ref: Record<string, unknown>, signal?: AbortSignal): Promise<{ data: Uint8Array }>
}

function zone(point: TextLocation, width: number, height: number): string {
  if (typeof point === 'string') return point
  if (point.imageWidth !== width || point.imageHeight !== height) return 'unavailable'
  const y = Math.floor(((point.y + point.height / 2) * 3) / height)
  const x = Math.floor(((point.x + point.width / 2) * 3) / width)
  const position = ('tmb'[y] + 'lcr'[x]) as Zone
  return 'ocr-' + position
}

// The cache is a local variable inside one read-only request. Keep a content
// reference + answers, never a pixel buffer or a transcript of the window.
// Even a hit requires a fresh, successful DSH observation of the same window.
type Observation = { key: string; at: number; results: readonly string[] }
type Result = { ok: true; value: string } | { ok: false; error: PhotoError | 'watchLimit' | 'watchExpired' }
type Options = {
  ctx: Services
  agent: Agent
  signal: AbortSignal
  current: () => boolean
  target: WindowSight
  items: readonly LocateTarget[]
  allowPhoto: boolean
  watch: boolean
  watchMs?: number
}

async function recognize(opts: Options, image: Photo, indexes: number[], engine: typeof locateTexts) {
  const { signal, ctx, items, current } = opts
  const { attachmentId, width, height, bytes, mediaType } = image.attachment
  const fallback = indexes.map(() => 'unavailable')
  if (
    typeof attachmentId !== 'string' ||
    !/^sha256:[a-f0-9]{64}$/u.test(attachmentId) ||
    (mediaType !== 'image/png' && mediaType !== 'image/jpeg') ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    width * height > 16777216 ||
    typeof bytes !== 'number' ||
    bytes > 12 * 1024 * 1024 ||
    !current()
  )
    return fallback
  try {
    const attachments = ctx.get?.('attachments')
    if (!attachments) return fallback
    const stored = await attachments.readImage({ attachmentId, width, height, bytes, mediaType }, signal)
    if (!current() || !(stored.data instanceof Uint8Array) || stored.data.byteLength !== bytes)
      return fallback
    const result = await engine(
      stored.data,
      indexes.map((i) => items[i].label),
      signal,
    )
    return result.length === indexes.length ? result.map((p) => zone(p, width, height)) : fallback
  } catch {
    return fallback
  }
}

export async function inspectLocations(opts: Options, engine = locateTexts): Promise<Result> {
  const { watchMs } = opts
  if (watchMs === undefined) return observe(opts, engine)
  if (!opts.watch || watchMs % 1000 !== 0 || watchMs < 1000 || watchMs > maxWatchSeconds * 1000)
    return { ok: false, error: 'watchLimit' }
  if (opts.signal.aborted || !opts.current()) return { ok: false, error: 'changed' }

  // The user's limit includes authorization, reading and local OCR. A stalled
  // provider cannot hold the turn open, nor can a late result start more work.
  const start = Date.now()
  const timer = new AbortController()
  const signal = AbortSignal.any([opts.signal, timer.signal])
  const timeout = setTimeout(() => timer.abort(), watchMs)
  const remaining = () => {
    const elapsed = Date.now() - start
    return elapsed < 0 ? 0 : watchMs - elapsed
  }
  const current = () => !signal.aborted && remaining() > 0 && opts.current()
  const stopped = Promise.withResolvers<Result>()
  const stop = () => stopped.resolve({ ok: false, error: 'changed' })
  signal.addEventListener('abort', stop, { once: true })
  try {
    const result = await Promise.race([
      observe({ ...opts, signal, current }, engine, remaining),
      stopped.promise,
    ])
    if (opts.signal.aborted || !opts.current()) return { ok: false, error: 'changed' }
    if (timer.signal.aborted || remaining() <= 0) return { ok: false, error: 'watchExpired' }
    return result
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', stop)
  }
}

const interval = 500
async function observe(
  opts: Options,
  engine: typeof locateTexts,
  remaining?: () => number,
): Promise<Result> {
  const { ctx, agent, signal, current, target, items, allowPhoto, watch } = opts
  const limit = opts.watchMs ? opts.watchMs / interval : watch ? 3 : 1
  const scope = opts.watchMs
    ? '观察指定窗口，最多 ' + opts.watchMs / 1000 + ' 秒。'
    : watch
      ? '短时观察指定窗口（最多三次）。'
      : '只读定位指定窗口中的控件。'
  const changed = { ok: false, error: 'changed' } as const
  let pin: string | undefined, cache: Observation | undefined
  let start = 0
  try {
    // One observation by default. Only an explicit wait can keep checking.
    for (let step = 1; step <= limit; step++) {
      if (!current() || signal.aborted) return changed
      const id = 'xz-locate-' + crypto.randomUUID()
      const args = {
        code: locateProgram(target, items, allowPhoto, pin),
        timeoutMs: remaining?.() ?? (step === 1 ? 80000 : 5000),
        description: scope + (allowPhoto ? '位置缺失时仅在本机识别该窗口截图。' : '只读系统控件，不截图。'),
      }
      if (args.timeoutMs < 1 || !current()) return changed
      const batch = await ctx.tools.execute({
        agent,
        signal,
        calls: [{ type: 'tool-call', name: 'cua_run_code', id, arguments: JSON.stringify(args) }],
      })
      if (!current() || signal.aborted) return changed
      if (batch.results?.length !== 1 || batch.results[0].callId !== id)
        return { ok: false, error: 'empty' }
      const got = decodeLocations(batch.results[0].result, items, allowPhoto)
      if (!got.ok) return got
      if (pin && pin !== got.pin) return changed
      pin = got.pin
      if (!start) start = Date.now()
      const locations: string[] = [...got.locations]
      if (got.image) {
        const { attachmentId, width, height, bytes, mediaType } = got.image.attachment
        const indexes = locations.flatMap((v, i) => (v === 'missing' || v === 'found' ? [i] : []))
        const key = JSON.stringify([pin, attachmentId, width, height, bytes, mediaType, indexes])
        const now = Date.now()
        if (!cache || cache.key !== key || now < cache.at || now - cache.at > 8000) {
          const results = await recognize(opts, got.image, indexes, engine)
          if (!current() || signal.aborted) return changed
          cache = { key, at: now, results }
        }
        for (const [i, index] of indexes.entries()) {
          const value = cache.results[i]
          if (locations[index] !== 'found' || value.startsWith('ocr-')) locations[index] = value
        }
      } else cache = undefined
      const elapsed = Date.now() - start
      if (
        !watch ||
        step === limit ||
        batch.concluded ||
        elapsed < 0 ||
        (remaining ? remaining() <= interval : elapsed > 7000) ||
        locations.includes('ambiguous') ||
        locations.includes('unavailable') ||
        !locations.includes('missing')
      )
        return { ok: true, value: locations.join(',') }
      await wait(interval, undefined, { signal })
      if (!remaining && (Date.now() - start > 8000 || Date.now() < start))
        return { ok: true, value: locations.join(',') }
    }
  } catch {
    return signal.aborted ? changed : { ok: false, error: 'unavailable' }
  }
  return changed
}
