// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { isRecord } from '../tasks/voice-contract.ts'
import { inputOf } from './session-events.ts'
import { pictureEdit, type PicturePin } from './picture.ts'
import { deliveredFile } from './work-preview.ts'
import { imageBlock } from './window-photo.ts'
import type { Agent, Services } from './vision-host.ts'

type BoundFile = { path: string; turn: number; pin: PicturePin; id: string }
export type PictureState = BoundFile & {
  original: string
  pending: boolean
  presentations: number
  reads: number
  expires: number
  selection: { provider: string; model: string }
}

const raster = /\.(?:png|jpe?g|webp|gif)$/iu
export const canRead = (path: string) => raster.test(path)

/** Resolve the ordinal again in this exact host log. The renderer supplies
 * neither the path nor the content. A new prompt invalidates a stale pin even
 * if it left a similarly named file in the working directory. */
export async function bindPicture(
  agent: Agent,
  pin: PicturePin,
  turn: number,
  id: string,
  text: string,
): Promise<BoundFile | undefined> {
  const session = agent.session
  if (
    !session.readEvents ||
    !Number.isSafeInteger(session.seq) ||
    session.seq! <= pin.latest ||
    session.seq! - pin.end > 4096
  )
    return
  const log = await session.readEvents(Math.max(0, pin.end - 4096), session.seq)
  const at = log.findLastIndex((e) => e.seq === pin.latest)
  if (at < 0 || log[at].type !== 'turn/end') return
  for (const e of log.slice(at + 1)) {
    const input = inputOf(e)
    if (
      (input && (input.kind !== 'user' || input.rpcId !== id)) ||
      e.type === 'turn/end' ||
      e.type === 'deliverables/presented' ||
      (e.type === 'turn/start' && (!isRecord(e.data) || e.data.turn !== turn))
    )
      return
  }
  const edit = pictureEdit(
    log.slice(0, at + 1).map((event) => ({ type: 'event', event })),
    text,
  )
  if (
    !edit ||
    edit.kind === 'mismatch' ||
    edit.work.latest !== pin.latest ||
    edit.work.end !== pin.end ||
    (edit.kind === 'edit' && edit.pin?.number !== pin.number)
  )
    return
  const file = edit.work.files[pin.number - 1]
  return file ? { path: file.path, pin, turn, id } : undefined
}

/** The original may have been edited in place. A new path is accepted only
 * from a successful native delivery in this same turn. No directory scan or
 * parsing of assistant messages, shell arguments or tool text. */
export async function revisedPath(agent: Agent, state: PictureState) {
  const session = agent.session
  if (
    !session.readEvents ||
    !Number.isSafeInteger(session.seq) ||
    session.seq! <= state.pin.latest ||
    session.seq! - state.pin.latest > 4096
  )
    return
  const log = await session.readEvents(state.pin.latest + 1, session.seq)
  let found = false
  const delivered = new Set<string>()
  for (const e of log) {
    const input = inputOf(e)
    if (input) {
      if (found || input.kind !== 'user' || input.rpcId !== state.id) return
      found = true
    }
    if (
      e.type === 'turn/end' ||
      (e.type === 'turn/start' && (!isRecord(e.data) || e.data.turn !== state.turn))
    )
      return
    if (e.type !== 'deliverables/presented') continue
    if (
      !found ||
      !isRecord(e.data) ||
      e.data.turn !== state.turn ||
      !Array.isArray(e.data.files) ||
      !e.data.files.length
    )
      return
    for (const f of e.data.files) {
      const file = isRecord(f) && deliveredFile(f.path)
      if (!file || file.kind !== 'image' || !canRead(file.path)) return
      delivered.add(file.path)
    }
  }
  if (!found || delivered.size > 1 || (state.presentations && !delivered.size)) return
  return [...delivered][0] ?? state.path
}

/** Use the existing DSH permissions, image validation and attachment store.
 * Tools execute in the original agent, never against a local filesystem API. */
export async function readPicture(ctx: Services, agent: Agent, path: string, signal: AbortSignal) {
  if (
    !canRead(path) ||
    signal.aborted ||
    ctx.agents.get(agent.id) !== agent ||
    agent.session.id !== agent.id
  )
    return
  const id = 'xiaozhi-dive-' + crypto.randomUUID()
  const batch = await ctx.tools.execute({
    agent,
    signal,
    calls: [{ type: 'tool-call', name: 'read_image', id, arguments: JSON.stringify({ file_path: path }) }],
  })
  if (signal.aborted || batch.results?.length !== 1 || batch.results[0].callId !== id) return
  const result = batch.results[0].result
  if (!isRecord(result) || result.isError !== false || !Array.isArray(result.content)) return
  const images = result.content.filter(imageBlock)
  return images.length === 1 ? images[0] : undefined
}
