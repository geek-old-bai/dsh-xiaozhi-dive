// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { sightRequest } from '../tasks/dsh/sight.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import type { PicturePin } from './picture.ts'
import type { EventEntry } from './api.ts'
import type { PhotoError } from './window-photo.ts'
import { imageBlock } from './window-photo.ts'
import { inputOf, toolCall, toolReceipt } from './session-events.ts'

// Persisted DSH observations identify their source by this exact value.
export const visualSource = 'skydive-vision'
export const observationWindowMs = 180_000
// RPC ids carry only a receipt sequence, latest turn and a 1-based ordinal.
// The host resolves the path again from its own conversation event log.
export function picturePin(id: unknown): PicturePin | undefined {
  if (typeof id !== 'string') return
  const m = /^xz-pic-(\d{1,16})-(\d{1,16})-(\d{1,6})-[0-9a-f]{8}-[0-9a-f-]{27}$/u.exec(id)
  if (!m) return
  const [end, latest, number] = m.slice(1).map(Number)
  if (end > latest || !Number.isSafeInteger(latest) || !number) return
  return { end, latest, number }
}
export const visionId = (id: unknown): id is string =>
  typeof id === 'string' && (/^xz-view-[0-9a-f]{8}-[0-9a-f-]{27}$/u.test(id) || !!picturePin(id))
export const requestId = (text: string, pin?: PicturePin) =>
  (pin ? ['xz-pic', pin.end, pin.latest, pin.number, ''].join('-') : sightRequest(text) ? 'xz-view-' : '') +
  crypto.randomUUID()
export type Observation = {
  request: string
  step: number
  capturedAt: number
  appliedAt?: number
  callId?: string
}
export const reasons: Record<
  | PhotoError
  | 'target'
  | 'stalePicture'
  | 'noOriginal'
  | 'noRevision'
  | 'unconfirmed'
  | 'expired'
  | 'unchanged',
  string
> = {
  unconfirmed: '没有取得本次操作的有效回执，尚未核实结果。',
  stalePicture: '会话或作品已变化，未能确认要改的图片。',
  noOriginal: '没有读到上轮的原图，暂时无法核实修改。',
  noRevision: '没有读到唯一的新版图片，暂时无法核实修改结果。',
  target: '请先说明具体应用和窗口，本次没有截图。',
  model: '当前 DSH 模型不支持看图，请切换到支持图片的模型。',
  unavailable: '当前 DSH 的窗口截图工具不可用，未核实画面。',
  choose: '找到多个窗口，请指定应用和窗口标题。',
  missing: '没有找到指定的可见窗口，请先把它打开并保持可见。',
  changed: '窗口已变化，本次未核实，请重新指定窗口。',
  expired: '上次截图已过期，已暂停窗口操作。请重新指定窗口。',
  unchanged: '复核画面仍与落笔前相同，暂时无法确认效果。已暂停重复操作。',
  locked: '电脑已锁定，已暂停窗口操作，尚未核实结果。',
  timeout: '等待 DSH 应用授权超时，已暂停窗口操作，尚未核实结果。',
  denied: '窗口访问权限不可用，已停止本次窗口操作，尚未核实结果。',
  empty: '没有收到可用的窗口截图，本次未核实。',
}
export const verdicts = {
  符合: '画面符合要求。',
  偏左: '位置偏左，建议往右移。',
  偏右: '位置偏右，建议往左移。',
  偏上: '位置偏高，建议往下移。',
  偏下: '位置偏低，建议往上移。',
  过大: '图形偏大。',
  过小: '图形偏小。',
  空隙: '边缘还有空隙。',
  越界: '笔迹超出了边界。',
  重叠: '图形有重叠。',
  颜色: '颜色还不符合要求。',
  待调整: '画面还需要调整。',
  不确定: '暂时无法从画面确认。',
}
export type ViewPhase =
  | 'original'
  | 'revised'
  | 'samePicture'
  | keyof typeof reasons
  | 'before'
  | 'look'
  | 'after'
  | 'art'
export const verdictGuide =
  '请在 DSH 内说明依据、位置和下一步。最后单独一行写「视觉结论：符合」，其中符合可替换成 ' +
  Object.keys(verdicts).slice(1).join('、') +
  '。不能判断就选不确定。'
const blocked = '这次还没有可核实的画面。'
function fixed(report: string, phase: ViewPhase, image: boolean, done: boolean) {
  if (Object.hasOwn(reasons, phase)) return reasons[phase as keyof typeof reasons]
  if (phase === 'samePicture') return '当前图片与原图相同，尚未确认修改生效。'
  if (!image) return blocked
  if (phase === 'original')
    return done ? '只读到了原图，尚未核实修改结果。' : '已读取原图，等待核对修改结果。'
  if (phase === 'revised' && !done) return '已读取新版图片，正在与原图对比。'
  if (phase === 'before')
    return done ? '只收到了落笔前的截图，尚未核实修改结果。' : '已获取落笔前的截图，等待核对修改结果。'
  if (!done) return phase === 'after' ? '已取得操作后的截图，正在核对。' : '已取得画面，正在检查。'
  const verdict = report
    .trim()
    .match(/(?:^|\n)\s*视觉结论\s*[：:]\s*([\u4e00-\u9fff]{1,6})[。.!！]?\s*$/u)?.[1]
  const checked =
    verdict && Object.hasOwn(verdicts, verdict)
      ? verdicts[verdict as keyof typeof verdicts]
      : verdicts.不确定
  if (phase === 'revised') return '已复核修改后的作品。' + checked
  return (phase === 'after' ? '已复核操作后的画面。' : '已检查画面。') + checked
}

/** Model text, OCR, window titles and raw tool output never turn into a device
 * reply. Only a finite set of spoken conclusions may leave a visual turn. */
export function visionSummary(
  entries: readonly EventEntry[],
  report: string,
  done: boolean,
): string | undefined {
  let photo: { phase: ViewPhase; image: boolean; id?: unknown; laterChange: boolean } | undefined
  let review: Record<string, unknown> | undefined
  let before: Record<string, unknown> | undefined
  let received = false,
    applied = false,
    mismatch = false
  let original: unknown
  const images = new Set<string>()
  let toolImage = false,
    changedAfter = false,
    newWrite = false
  for (let i = entries.length - 1; i >= 0; i--) {
    const row = entries[i]
    if (row.type !== 'event') continue
    const e = row.event
    if (e.type === 'turn/start') break
    if (!isRecord(e.data)) continue
    const data = e.data
    if (e.type === 'user/message' && isRecord(data.source) && data.source.kind === visualSource) {
      const phase = data.source.phase
      const pictures = Array.isArray(data.content) ? data.content.filter(imageBlock) : []
      const id = pictures.length === 1 ? pictures[0].attachment.attachmentId : undefined
      if (phase === 'original') original = id
      if (phase === 'before' && review) {
        if (!id || id === photo?.id || before || !applied) mismatch = true
        if (isRecord(data.source.observation)) before = data.source.observation
      }
      if (!photo && phase === 'after' && isRecord(data.source.observation)) review = data.source.observation
      if (
        !photo &&
        typeof phase === 'string' &&
        (['before', 'look', 'after', 'art', 'original', 'revised', 'samePicture'].includes(phase) ||
          Object.hasOwn(reasons, phase))
      )
        photo = { phase: phase as ViewPhase, image: !!id, id, laterChange: newWrite }
    }
    if (e.type === 'deliverables/presented') newWrite = true
    if (e.type === 'tool/result') {
      const r = toolReceipt(data)
      if (review && !before && r.id && r.id === review.callId) {
        if (received || r.failed) mismatch = true
        received = true
      }
      if (
        r.id &&
        !r.failed &&
        isRecord(data.message) &&
        Array.isArray(data.message.content) &&
        data.message.content.some(imageBlock)
      )
        images.add(r.id)
    }
    if (e.type === 'tool/call') {
      const c = toolCall(data)
      if (review && !before && c.computer && (!applied || c.id === review.callId)) {
        if (!received || !c.id || c.id !== review.callId || applied) mismatch = true
        applied = true
      }
      if (
        !changedAfter &&
        c.id &&
        images.has(c.id) &&
        (c.name === 'read_image' ||
          c.name === 'browser_screenshot' ||
          c.name === 'browser_run_code' ||
          c.name === 'browser_use')
      )
        toolImage = true
      // Scan from the end. An earlier preview cannot attest to a later change.
      if (
        !c.name ||
        !['read_image', 'read_file', 'list_directory', 'glob', 'grep', 'skill'].includes(c.name)
      ) {
        newWrite = true
        if (!toolImage) changedAfter = true
      }
    }
    const input = inputOf(e)
    if (!input) continue
    if (!photo) return input.kind !== 'invalid' && visionId(input.rpcId) ? blocked : undefined
    if (photo.phase === 'after') {
      // Only the same command, an acknowledged CUA operation and a newer
      // frame can attest to a change. A subsequent action voids the verdict.
      if (
        mismatch ||
        photo.laterChange ||
        !photo.image ||
        !before ||
        !review ||
        input.kind !== 'user' ||
        !visionId(input.rpcId) ||
        review.request !== input.rpcId ||
        before.request !== input.rpcId ||
        typeof before.step !== 'number' ||
        typeof review.step !== 'number' ||
        !Number.isSafeInteger(before.step) ||
        !Number.isSafeInteger(review.step) ||
        review.step <= before.step ||
        typeof before.capturedAt !== 'number' ||
        typeof review.appliedAt !== 'number' ||
        typeof review.capturedAt !== 'number' ||
        ![before.capturedAt, review.appliedAt, review.capturedAt].every(Number.isSafeInteger) ||
        review.appliedAt < before.capturedAt ||
        review.capturedAt < review.appliedAt ||
        review.capturedAt - before.capturedAt > observationWindowMs
      )
        return reasons.unconfirmed
      return fixed(report, photo.phase, true, done)
    }
    if (photo.phase === 'revised') {
      if (
        input.kind !== 'user' ||
        !picturePin(input.rpcId) ||
        !original ||
        !photo.image ||
        photo.laterChange
      )
        return reasons.noRevision
      if (original === photo.id) return fixed('', 'samePicture', false, done)
      return fixed(report, 'revised', true, done)
    }
    break
  }
  if (photo?.phase === 'revised') return reasons.noRevision
  if (photo?.phase === 'after' || (photo?.phase === 'look' && photo.laterChange)) return reasons.unconfirmed
  if (photo) return fixed(report, photo.phase, photo.phase === 'art' ? toolImage : photo.image, done)
  return
}
