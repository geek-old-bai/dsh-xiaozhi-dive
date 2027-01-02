// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { isRecord } from '../tasks/voice-contract.ts'
import type { EventEntry } from './api.ts'
import { inputOf, latestTurnNumber, toolCall, toolReceipt } from './session-events.ts'
import { imageBlock } from './window-photo.ts'
import { deliveredFile, renderedPair } from './work-preview.ts'

type Call = { id: string; step: unknown; turn: unknown; name: 'read_image' | 'present' }

// A successful present of the image just reviewed publishes it without
// changing its pixels. Match native metadata, not paths in model prose or
// arguments. Only fixed format labels can leave this function.
export function presentedArt(rows: readonly EventEntry[], start: number) {
  let read: string | undefined
  let pending: Call | undefined
  let files: string[] | undefined
  let turn: unknown
  const expected = latestTurnNumber(rows)
  const calls = new Set<string>()
  for (let index = start + 1; index < rows.length; index++) {
    const row = rows[index]
    if (row.type !== 'event') continue
    const event = row.event
    const { type, data } = event
    if (type === 'turn/start' || inputOf(event)) return
    if (type !== 'tool/call' && type !== 'tool/result' && type !== 'deliverables/presented') continue
    if (!isRecord(data)) return
    if (expected !== undefined && data.turn !== expected) return
    if (type === 'tool/call') {
      const { id, name } = toolCall(data)
      if (pending || files || !id || calls.has(id)) return
      calls.add(id)
      if (name !== 'read_image' && name !== 'present') {
        if (!name || !['read_file', 'list_directory', 'glob', 'grep', 'skill'].includes(name))
          read = undefined
        continue
      }
      if (name === 'present' && !read) return
      pending = { id, name, step: data.step, turn: data.turn }
      continue
    }
    if (type === 'deliverables/presented') {
      if (
        files ||
        !read ||
        pending?.name !== 'present' ||
        pending.id !== data.callId ||
        pending.turn !== data.turn ||
        data.turn !== turn ||
        !Array.isArray(data.files) ||
        !data.files.length ||
        data.files.length > 32
      )
        return
      files = []
      for (const item of data.files) {
        const file = isRecord(item) && deliveredFile(item.path)
        if (!file || file.kind !== 'image' || files.includes(file.path)) return
        files.push(file.path)
      }
      if (!files.includes(read)) return
      continue
    }
    if (!pending) {
      if (read || files) return
      continue
    }
    const receipt = toolReceipt(data)
    if (
      receipt.failed ||
      receipt.id !== pending.id ||
      data.step !== pending.step ||
      data.turn !== pending.turn ||
      !isRecord(data.message) ||
      data.message.isError !== false
    )
      return
    if (pending.name === 'read_image') {
      const file = isRecord(data.meta) && deliveredFile(data.meta.path)
      const images = Array.isArray(data.message.content) ? data.message.content.filter(imageBlock) : []
      read = file && file.kind === 'image' && images.length === 1 ? file.path : undefined
      turn = data.turn
    } else if (!files) return
    pending = undefined
  }
  if (!read || !files || pending) return
  if (/\.png$/iu.test(read) && renderedPair(files)) return '已交付 PNG 预览图和 SVG 文件。'
  return '已交付绘图作品。'
}
