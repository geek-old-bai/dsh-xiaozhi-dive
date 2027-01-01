// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { appAliases, type WindowSight } from '../tasks/dsh/sight.ts'
import { isRecord } from '../tasks/voice-contract.ts'

type AppRow = { id: string; displayName?: string; isRunning?: boolean }
type View = { windowId: string; title: string; isOnScreen: boolean; onCurrentSpace?: boolean | null }
type Cua = {
  getCapabilities(): Promise<{ sessionLocked?: boolean | null; methods?: string[] }>
  listApps(): Promise<AppRow[]>
  getApp(id: string): Promise<{
    getWindows(): Promise<View[]>
    getWindow(id: string): Promise<{ getScreenshot(): Promise<unknown> }>
  }>
}
type PickWindow = { names: string[]; title?: string; pin?: string }
export type PhotoError =
  | 'model'
  | 'unavailable'
  | 'missing'
  | 'choose'
  | 'denied'
  | 'changed'
  | 'locked'
  | 'empty'
  | 'timeout'
export type Photo = { type: 'image'; attachment: Record<string, unknown> }
export type Capture = { ok: true; image: Photo; pin: string } | { ok: false; error: PhotoError }

/** Compiled as TypeScript, passed to DSH's own cua_run_code. Keep this
 * function self contained: it may only select a running app and read a
 * uniquely identified window. Never activate, launch, click or list titles
 * to the LLM. Check identity again after awaiting the native screenshot. */
export async function photograph(cua: Cua, inspect: (v: unknown) => void, pick: PickWindow) {
  const fail = (why: string) => inspect('XZPHOTO_' + why + '_END')
  const clean = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, '').toLowerCase()
  const caps = await cua.getCapabilities()
  if (caps.sessionLocked === true) return fail('locked')
  if (!caps.methods?.includes('screenshot') || !caps.methods.includes('listApps'))
    return fail('unavailable')
  const found = (await cua.listApps()).filter(
    (a) =>
      a.isRunning &&
      [a.id, a.displayName].some(
        (n) =>
          typeof n === 'string' &&
          pick.names.includes(clean(n.split(/[\\/]/u).at(-1) ?? n).replace(/\.exe$/u, '')),
      ),
  )
  if (found.length !== 1) return fail(found.length ? 'choose' : 'missing')
  const app = await cua.getApp(found[0].id)
  const choose = async () =>
    (await app.getWindows()).filter(
      (w) =>
        w.isOnScreen === true &&
        w.onCurrentSpace !== false &&
        !!w.windowId &&
        typeof w.title === 'string' &&
        (!pick.title || clean(w.title).includes(clean(pick.title))),
    )
  const rows = await choose()
  if (rows.length !== 1) return fail(rows.length ? 'choose' : 'missing')
  const target = rows[0]
  // Detect ordinary tab/document changes in the same native window. Only an
  // opaque change detector crosses the program boundary, never a window title.
  const fingerprint = (row: View) => {
    const value = JSON.stringify([found[0].id, row.windowId, row.title.replace(/^[*• ]+|[*• ]+$/gu, '')])
    let one = 17,
      two = 31
    for (let i = 0; i < value.length; i++) {
      one = (Math.imul(one, 31) + value.charCodeAt(i)) >>> 0
      two = (Math.imul(two, 65599) + value.charCodeAt(i)) >>> 0
    }
    return one.toString(36) + '-' + two.toString(36)
  }
  const pin = fingerprint(target)
  if (pick.pin && pick.pin !== pin) return fail('changed')
  const read = async () => (await app.getWindow(target.windowId)).getScreenshot()
  let image: unknown
  try {
    image = await read()
  } catch (error) {
    const detail = String(error) + ' ' + String((error as { code?: string } | null)?.code ?? '')
    // Only recover from the native first-capture race. During a review any
    // reported window change ends the check, even if the title changes back.
    if (pick.pin || !/\bWINDOW_CHANGED\b/iu.test(detail)) throw error
    await new Promise((resolve) => setTimeout(resolve, 320))
    const again = await choose()
    if (again.length !== 1 || again[0].windowId !== target.windowId || fingerprint(again[0]) !== pin)
      return fail('changed')
    image = await read()
  }
  const check = await choose()
  if (check.length !== 1 || check[0].windowId !== target.windowId || fingerprint(check[0]) !== pin)
    return fail('changed')
  inspect('XZPHOTO_ok_' + pin + '_END')
  inspect(image)
}

/** Dynamic material is a JSON value, never program source or MCP arguments. */
export function cameraProgram(target: WindowSight, pin?: string) {
  const data: PickWindow = {
    names: appAliases(target.app),
    ...(target.title ? { title: target.title } : {}),
    ...(pin ? { pin } : {}),
  }
  return (
    'await (' +
    photograph.toString() +
    ')(cua,inspect,' +
    JSON.stringify(data).replace(/[\u2028\u2029]/gu, (s) => (s === '\u2028' ? '\\u2028' : '\\u2029')) +
    ')'
  )
}

export function imageBlock(block: unknown): block is Photo {
  return (
    isRecord(block) &&
    block.type === 'image' &&
    isRecord(block.attachment) &&
    typeof block.attachment.attachmentId === 'string' &&
    block.attachment.attachmentId.length > 0 &&
    /^(?:image\/(?:png|jpeg|webp|gif))$/u.test(String(block.attachment.mediaType)) &&
    ['bytes', 'width', 'height'].every(
      (k) =>
        typeof (block.attachment as Record<string, unknown>)[k] === 'number' &&
        Number.isSafeInteger((block.attachment as Record<string, unknown>)[k]) &&
        Number((block.attachment as Record<string, unknown>)[k]) > 0,
    )
  )
}
export function decodePhoto(result: unknown, expected?: string): Capture {
  if (!isRecord(result) || !Array.isArray(result.content)) return { ok: false, error: 'unavailable' }
  const text = result.content
    .filter((b) => isRecord(b) && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join(' ')
  if (result.isError !== false) {
    const detail =
      text +
      ' ' +
      (isRecord(result.error) ? String(result.error.code) + ' ' + String(result.error.message) : '')
    if (/MODEL_DOES_NOT_SUPPORT_IMAGES/iu.test(detail)) return { ok: false, error: 'model' }
    if (/WINDOW_CHANGED|STALE_SNAPSHOT|WINDOW_OBSCURED|WINDOW_NOT_FOUND/iu.test(detail))
      return { ok: false, error: 'changed' }
    if (/SESSION_LOCKED/iu.test(detail)) return { ok: false, error: 'locked' }
    if (/SCREENSHOT_(?:TIMEOUT|IMAGE_FAILED)|ATTACHMENT_/iu.test(detail))
      return { ok: false, error: 'empty' }
    if (/APP_ACCESS_TIMED_OUT|APP_ACCESS_TIMEOUT/iu.test(detail)) return { ok: false, error: 'timeout' }
    if (
      /PERMISSION_DENIED|APP_ACCESS_(?:DENIED|REVOKED|CANCELLED)|ACCESS_DENIED|permission denied|access (?:was )?(?:denied|refused)|user (?:denied|declined)|未授权|拒绝了访问/iu.test(
        detail,
      )
    )
      return { ok: false, error: 'denied' }
    return { ok: false, error: 'unavailable' }
  }
  const token = Array.from(
    text.matchAll(
      /XZPHOTO_(ok_([a-z0-9]{1,7}-[a-z0-9]{1,7})|missing|choose|changed|locked|unavailable)_END/gu,
    ),
  )
  const images = result.content.filter(imageBlock)
  if (token.length !== 1) return { ok: false, error: 'empty' }
  const [, why, pin] = token[0]
  if (!pin) return { ok: false, error: why as PhotoError }
  if (expected && expected !== pin) return { ok: false, error: 'changed' }
  if (images.length !== 1) return { ok: false, error: 'empty' }
  return { ok: true, pin, image: images[0] }
}
