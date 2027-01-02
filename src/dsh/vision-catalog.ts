// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { createHash } from 'node:crypto'
import { voiceHandler } from '../tasks/handler.ts'
import { visionTag, modelKey } from './vision-choice.ts'
import type { ReaderRoute } from './vision-reader.ts'

export type Catalog = {
  listProviders?(): readonly { id: string }[]
  listModels?(
    provider: string,
  ): Promise<readonly { id: string; name?: string; inputModalities?: readonly string[] }[]>
}

const idFor = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 16)
const safeId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= 125 && !/[\p{Cc}\p{Cf}]|:\/\/|[?#&=@]/u.test(id)

async function models(llm: Catalog, signal: AbortSignal, key?: string) {
  if (!llm.listProviders || !llm.listModels) throw Error('No model catalog')
  const providers = llm
    .listProviders()
    .map((p) => p.id)
    .filter(safeId)
    .filter((provider) => !key || key.startsWith(idFor(provider)))
  const lists = await Promise.all(
    providers.map(async (provider) => {
      if (signal.aborted) return []
      try {
        const rows = await llm.listModels!(provider)
        return rows.flatMap(({ id, inputModalities }) => {
          if (!safeId(id) || !inputModalities?.includes('image')) return []
          const token = idFor(provider) + idFor(id)
          if (key && token !== key) return []
          return [{ key: token, provider, model: id }]
        })
      } catch {
        return []
      }
    }),
  )
  signal.throwIfAborted()
  return lists.flat()
}
async function bounded(llm: Catalog, signal: AbortSignal, key?: string) {
  const scope = AbortSignal.any([signal, AbortSignal.timeout(9000)])
  scope.throwIfAborted()
  let stop!: () => void
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(Error('Vision catalog cancelled'))
    scope.addEventListener('abort', stop, { once: true })
  })
  try {
    return await Promise.race([models(llm, scope, key), aborted])
  } finally {
    scope.removeEventListener('abort', stop)
  }
}
export async function resolveReader(
  llm: Catalog,
  key: string,
  signal: AbortSignal,
): Promise<ReaderRoute | undefined> {
  if (!modelKey(key)) return
  const matches = await bounded(llm, signal, key)
  if (matches.length !== 1 || signal.aborted) return
  const { provider, model } = matches[0]
  return { provider, model }
}
export function catalogHandler(
  current: () => Catalog | undefined,
  lifetime: AbortSignal,
  review?: (msg: Record<string, unknown>) => { ok: boolean } | undefined,
) {
  return voiceHandler(
    visionTag,
    2048,
    async (msg, signal) => {
      if (lifetime.aborted) return
      if (msg.op === 'review' || msg.op === 'revoke') return review?.(msg)
      if (msg.op !== 'models' || Object.keys(msg).length !== 1) return
      const api = current()
      if (!api) return { ok: false }
      const rows = await bounded(api, AbortSignal.any([lifetime, signal]))
      if (current() !== api || lifetime.aborted || signal.aborted) return { ok: false }
      return {
        ok: true,
        items: rows
          .slice(0, 512)
          .map(({ key, provider, model }) => ({ key, label: provider + ' / ' + model })),
      }
    },
    lifetime,
  )
}
