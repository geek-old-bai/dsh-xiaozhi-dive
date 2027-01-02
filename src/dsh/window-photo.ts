// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { appAliases, type WindowSight } from '../tasks/dsh/sight.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import { controlLabels, type ControlQuery } from './window-control.ts'

type AppRow = { id: string; displayName?: string; isRunning?: boolean }
type Frame = { x: number; y: number; width: number; height: number }
type View = {
  windowId: string
  title: string
  isOnScreen: boolean
  onCurrentSpace?: boolean | null
  bounds?: Frame
}
type Cua = {
  getCapabilities(): Promise<{
    sessionLocked?: boolean | null
    methods?: string[]
    permissions?: { accessibility?: boolean; screenRecording?: boolean }
  }>
  listApps(): Promise<AppRow[]>
  getApp(id: string): Promise<{
    getWindows(): Promise<View[]>
    getWindow(id: string): Promise<{
      windowId?: string
      getScreenshot(): Promise<unknown>
      getAccessibilityTree?(options: {
        details: boolean
        showDiff: boolean
        includeMenus?: boolean
      }): Promise<string>
    }>
  }>
}
type Check = { control: ControlQuery; allowPhoto: boolean }
export type LocateTarget = { label: string; role: 'button' | 'link' | 'text' | 'field' }
export type Zone = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'
export type Located = Zone | 'found' | 'missing' | 'ambiguous'
type LocateQuery = { items: readonly LocateTarget[]; allowPhoto: boolean; token: string }
type PickWindow = { names: string[]; title?: string; pin?: string; check?: Check; locate?: LocateQuery }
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
export type WindowCapture = Capture | { ok: true; control: ControlQuery; pin: string }

/** Compiled as TypeScript, passed to DSH's own cua_run_code. Keep this
 * function self contained: it may only select a running app and read a
 * uniquely identified window. Never activate, launch, click or list titles
 * to the LLM. Check identity again after awaiting the native screenshot. */
export async function photograph(
  cua: Cua,
  inspect: (v: unknown) => void,
  pick: PickWindow,
  locate?: typeof locateTree,
) {
  const fail = (why: string) => inspect('XZPHOTO_' + why + '_END')
  const clean = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, '').toLowerCase()
  const caps = await cua.getCapabilities()
  if (caps.sessionLocked === true || ((pick.check || pick.locate) && caps.sessionLocked !== false))
    return fail('locked')
  if (
    !caps.methods?.includes('listApps') ||
    (!pick.check && !pick.locate && !caps.methods.includes('screenshot'))
  )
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
    const value = JSON.stringify([
      found[0].id,
      row.windowId,
      row.title.replace(/^[*• ]+|[*• ]+$/gu, ''),
      ...(pick.locate ? [row.bounds] : []),
    ])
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
  const frame = pick.locate && JSON.stringify(target.bounds)
  const same = async () => {
    const rows = await choose()
    return (
      rows.length === 1 &&
      rows[0].windowId === target.windowId &&
      fingerprint(rows[0]) === pin &&
      (!pick.locate || frame === JSON.stringify(rows[0].bounds))
    )
  }
  if (pick.locate) {
    if (!locate) return fail('unavailable')
    const { items, allowPhoto, token } = pick.locate
    if (caps.permissions?.accessibility === false) return fail('denied')
    const win = await app.getWindow(target.windowId)
    if (win.windowId !== undefined && win.windowId !== target.windowId) return fail('changed')
    const unlocked = async () => (await cua.getCapabilities()).sessionLocked === false
    if (!(await unlocked())) return fail('locked')
    const tree = caps.methods.includes('getState')
      ? await win.getAccessibilityTree?.({ details: true, showDiff: false, includeMenus: false })
      : undefined
    if (!(await same())) return fail('changed')
    if (!(await unlocked())) return fail('locked')
    const locations = locate(typeof tree === 'string' ? tree : '', items, target.bounds)
    const needPhoto = allowPhoto === true && locations.some((v) => v === 'missing' || v === 'found')
    let image: unknown
    if (needPhoto) {
      if (!caps.methods.includes('screenshot')) return fail('unavailable')
      if (caps.permissions?.screenRecording === false) return fail('denied')
      // A changed window must not cause another capture or a second authorization.
      image = await win.getScreenshot()
      if (!(await same())) return fail('changed')
      if (!(await unlocked())) return fail('locked')
    }
    inspect('XZLOCATE_' + token + '_' + pin + '_' + locations.join(',') + '_END')
    if (needPhoto) inspect(image)
    return
  }
  if (pick.check) {
    const { control, allowPhoto } = pick.check
    if (caps.methods.includes('getState')) {
      const win = await app.getWindow(target.windowId)
      // A native failure (including permission denial) ends the call. A
      // successful read without a match is inconclusive and may use pixels.
      const tree = await win.getAccessibilityTree?.({ details: true, showDiff: false })
      if (!(await same())) return fail('changed')
      const found =
        typeof tree === 'string' &&
        tree.split('\n').some((line) => {
          // Read only the role and optional accessible name of an addressable
          // UIA / AX element. Values, help text and page text never count.
          const row =
            /^ *- \[-?\d+(?:\/-?\d+)*\] (Button|AXButton|Edit|AXTextField|AXSearchField)((?: (?:subrole=AX\w+|focused|selected|disabled|(?:selected|expanded|valueWritable|selectionWritable)=(?:true|false|unknown)))*)(?: ("(?:[^"\\]|\\u[0-9a-fA-F]{4}){1,32}"))?(?= |$)/u.exec(
              line,
            )
          if (!row || row[2].includes(' disabled')) return false
          const label = row[3] ? clean(JSON.parse(row[3])) : ''
          const button = row[1] === 'Button' || row[1] === 'AXButton'
          if (control === 'save') return button && (label === '保存' || label === 'save')
          if (control === 'next') return button && (label === '下一页' || label === 'nextpage')
          return (
            control === 'search' &&
            !button &&
            (row[1] === 'AXSearchField' ||
              row[2].split(' ').includes('subrole=AXSearchField') ||
              ['搜索', '搜索框', 'search', 'searchbox'].includes(label))
          )
        })
      if (found) return inspect('XZPHOTO_control_' + control + '_' + pin + '_END')
    }
    if (allowPhoto !== true) return fail('model')
    if (!caps.methods.includes('screenshot')) return fail('unavailable')
  }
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
    if (!(await same())) return fail('changed')
    image = await read()
  }
  if (!(await same())) return fail('changed')
  inspect('XZPHOTO_ok_' + pin + '_END')
  inspect(image)
}

/** Dynamic material is a JSON value, never program source or MCP arguments. */
export function cameraProgram(target: WindowSight, pin?: string, options?: Check) {
  if (options && (pin || target.edit || !Object.hasOwn(controlLabels, options.control)))
    throw Error('Invalid control query')
  const data: PickWindow = {
    names: appAliases(target.app),
    ...(target.title ? { title: target.title } : {}),
    ...(pin ? { pin } : {}),
    ...(options ? { check: { control: options.control, allowPhoto: options.allowPhoto === true } } : {}),
  }
  return (
    'await (' +
    photograph.toString() +
    ')(cua,inspect,' +
    JSON.stringify(data).replace(/[\u2028\u2029]/gu, (s) => (s === '\u2028' ? '\\u2028' : '\\u2029')) +
    ')'
  )
}

/** Serialized into the same scoped CUA program as photograph. Parse only
 * native roles, the leading accessible name and the final native geometry.
 * Values, selection text, descriptions and identifiers are not labels. */
function locateTree(tree: string, items: readonly LocateTarget[], window?: Frame): Located[] {
  const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
  const labels = items.map((item) => normalize(item.label))
  const result: Located[] = items.map(() => 'missing')
  const frame =
    window &&
    [window.x, window.y, window.width, window.height].every(Number.isFinite) &&
    window.width > 0 &&
    window.height > 0
      ? window
      : undefined
  const position = (line: string): Located | undefined => {
    const box =
      / bounds=\[(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\]$/u.exec(
        line,
      )
    if (!box) return 'found'
    const [x, y, w, h] = box.slice(1).map(Number)
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return
    if (!frame) return 'found'
    // Both providers express these rectangles in global native coordinates.
    // Clip to the window before locating the visible portion of a control.
    const left = Math.max(x - frame.x, 0),
      top = Math.max(y - frame.y, 0)
    const right = Math.min(x - frame.x + w, frame.width),
      bottom = Math.min(y - frame.y + h, frame.height)
    if (right <= left || bottom <= top) return
    return ('tmb'[Math.floor((1.5 * (top + bottom)) / frame.height)] +
      'lcr'[Math.floor((1.5 * (left + right)) / frame.width)]) as Zone
  }
  let hiddenDepth = Infinity
  let incomplete = false
  for (const raw of tree.split(/\r?\n/u)) {
    // AX can retain numbered rows after another DSH client used tree diffs.
    // Only normalize complete rows, never focus summaries or diff anchors.
    const line = raw.replace(
      /^(\t*)(\d+) (?=AX\w+\b)/u,
      (_, tabs, id) => '  '.repeat(tabs.length) + '- [' + id + '] ',
    )
    if (
      /^ *(?:Window discovery incomplete\.|Accessibility tree truncated\b|\[(?:One child could not be read|Child list incomplete|[^\]]*truncated)\b)/iu.test(
        line,
      )
    )
      incomplete = true
    const row =
      /^( *)- (?:\[-?\d+(?:\/-?\d+)*\] )?(\w+)((?: (?:subrole=AX\w+|focused|selected|disabled|hidden|offscreen|(?:selected|expanded|valueWritable|selectionWritable|enabled|visible|hidden|offscreen)=(?:true|false|unknown)))*)(?= |$)/u.exec(
        line,
      )
    if (!row || row[1].length > hiddenDepth) continue
    hiddenDepth = Infinity
    const [, indent, role, flags] = row
    if (
      /(?:^| )(?:disabled|hidden|offscreen|hidden=true|offscreen=true|enabled=false|visible=false|subrole=AXSecureTextField)(?: |$)/iu.test(
        flags,
      )
    ) {
      hiddenDepth = indent.length
      continue
    }
    const kind = /^(?:Button|AXButton)$/u.test(role)
      ? 'button'
      : /^(?:Hyperlink|AXLink)$/u.test(role)
        ? 'link'
        : /^(?:Edit|AXTextField|AXSearchField|AXTextArea)$/u.test(role)
          ? 'field'
          : /^(?:Text|AXStaticText|AXHeading|(?:AX)?(?:CheckBox|RadioButton|MenuItem|ComboBox|TabItem|ListItem))$/u.test(
                role,
              )
            ? 'text'
            : undefined
    if (!kind) continue
    const quoted = /^ ("(?:[^"\\\u0000-\u001f]|\\u[0-9a-fA-F]{4}|\\["\\]){1,128}")(?= |$)/u.exec(
      line.slice(row[0].length),
    )
    if (!quoted) continue
    const name = normalize(JSON.parse(quoted[1]))
    for (let i = 0; i < items.length; i++) {
      if (labels[i] !== name || (items[i].role !== 'text' && items[i].role !== kind)) continue
      const zone = position(line)
      if (zone) result[i] = result[i] === 'missing' ? zone : 'ambiguous'
    }
  }
  return incomplete ? result.map((v) => (v === 'ambiguous' ? v : 'missing')) : result
}

/** Bind each response to the ordered query and its screenshot policy. */
function locateQuery(items: readonly LocateTarget[], allowPhoto: boolean): LocateQuery | undefined {
  if (!Array.isArray(items) || items.length < 1 || items.length > 3 || typeof allowPhoto !== 'boolean')
    return
  const unique = new Set<string>()
  const clean: LocateTarget[] = []
  for (const item of items) {
    if (
      !item ||
      !['button', 'link', 'text', 'field'].includes(item.role) ||
      typeof item.label !== 'string' ||
      item.label.length > 64 ||
      /[\p{C}\p{Zl}\p{Zp}]/u.test(item.label)
    )
      return
    const label = item.label.normalize('NFKC').trim().replace(/\s+/gu, ' ')
    if (!/[\p{L}\p{N}]/u.test(label) || label.length > 64) return
    const id = item.role + ':' + label.toLowerCase()
    if (unique.has(id)) return
    unique.add(id)
    clean.push({ role: item.role, label })
  }
  let hash = 2166136261
  const key = JSON.stringify([clean, allowPhoto])
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
  return { items: clean, allowPhoto, token: (hash >>> 0).toString(36) }
}

export function locateProgram(
  target: WindowSight,
  items: readonly LocateTarget[],
  allowPhoto: boolean,
  pin?: string,
): string {
  const locate = locateQuery(items, allowPhoto)
  const valid = (s: string) => typeof s === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,47}$/u.test(s)
  if (
    !locate ||
    (pin !== undefined && !/^[a-z0-9]{1,7}-[a-z0-9]{1,7}$/u.test(pin)) ||
    target.kind !== 'window' ||
    target.edit !== false ||
    !valid(target.app) ||
    (target.title !== undefined && !valid(target.title))
  )
    throw Error('Invalid window lookup')
  const pick: PickWindow = { names: appAliases(target.app), title: target.title, pin, locate }
  return (
    'await (' +
    photograph.toString() +
    ')(cua,inspect,' +
    JSON.stringify(pick) +
    ',' +
    locateTree.toString() +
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
export function decodePhoto(result: unknown, expected?: string): Capture
export function decodePhoto(result: unknown, expected?: string, control?: ControlQuery): WindowCapture
export function decodePhoto(result: unknown, expected?: string, control?: ControlQuery): WindowCapture {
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
      /XZPHOTO_((?:ok|control_(next|save|search))_([a-z0-9]{1,7}-[a-z0-9]{1,7})|missing|choose|changed|locked|denied|unavailable|model)_END/gu,
    ),
  )
  const images = result.content.filter(imageBlock)
  if (token.length !== 1) return { ok: false, error: 'empty' }
  const [, why, confirmed, pin] = token[0]
  if (!pin) return { ok: false, error: why as PhotoError }
  if (expected && expected !== pin) return { ok: false, error: 'changed' }
  if (confirmed) {
    if (
      !control ||
      expected ||
      confirmed !== control ||
      result.content.some((b) => isRecord(b) && b.type === 'image')
    )
      return { ok: false, error: 'empty' }
    return { ok: true, control, pin }
  }
  if (images.length !== 1) return { ok: false, error: 'empty' }
  return { ok: true, pin, image: images[0] }
}

export function decodeLocations(
  result: unknown,
  items: readonly LocateTarget[],
  allowPhoto: boolean,
): { ok: true; pin: string; locations: Located[]; image?: Photo } | { ok: false; error: PhotoError } {
  const empty = { ok: false, error: 'empty' } as const
  const query = locateQuery(items, allowPhoto)
  if (!query) return empty
  if (!isRecord(result) || result.isError !== false) {
    const error = isRecord(result) && isRecord(result.error) ? result.error : {}
    const info = isRecord(error.info) ? error.info : {}
    const failure = decodePhoto({
      isError: true,
      content: isRecord(result) && Array.isArray(result.content) ? result.content : [],
      error: { code: String(error.code) + ' ' + String(info.code), message: error.message },
    })
    return failure.ok ? empty : failure
  }
  if (!Array.isArray(result.content) || result.content.length > 2 || result.error) return empty
  const [marker, image] = result.content
  if (!isRecord(marker) || marker.type !== 'text' || typeof marker.text !== 'string' || marker.offloaded)
    return empty
  const text = marker.text.trim()
  if (
    result.content.length === 1 &&
    /^XZPHOTO_(?:missing|choose|changed|locked|denied|unavailable|model)_END$/u.test(text)
  ) {
    const failure = decodePhoto(result)
    return failure.ok ? empty : failure
  }
  const m = /^XZLOCATE_([a-z0-9]{1,7})_([a-z0-9]{1,7}-[a-z0-9]{1,7})_([a-z,]{1,32})_END$/u.exec(text)
  if (!m || m[1] !== query.token) return empty
  const locations = m[3].split(',')
  if (
    locations.length !== query.items.length ||
    !locations.every((s): s is Located => /^(?:[tmb][lcr]|ambiguous|missing|found)$/u.test(s))
  )
    return empty
  const needPhoto = query.allowPhoto && locations.some((v) => v === 'missing' || v === 'found')
  if (!needPhoto) return result.content.length === 1 ? { ok: true, pin: m[2], locations } : empty
  if (!imageBlock(image) || ('offloaded' in image && image.offloaded) || image.attachment.offloaded)
    return empty
  return { ok: true, pin: m[2], locations, image }
}
