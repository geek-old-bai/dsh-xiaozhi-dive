// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { appAliases } from '../tasks/dsh/sight.ts'
import { viewKey } from './desktop-program.ts'

export type ControlBatch = {
  app: string
  moves: ('up' | 'down')[]
  press?: { label: string; role: 'button' | 'link' }
}

type Request = Omit<ControlBatch, 'app'> & { aliases: string[]; browser: boolean }
type Dispatch = { dispatched: boolean; foregroundChanged?: boolean | null }
type Status =
  | 'moved'
  | 'pressed'
  | 'updated'
  | 'missing'
  | 'ambiguous'
  | 'blocked'
  | 'changed'
  | 'unsupported'
  | 'unverified'
type Cua = {
  getCapabilities(): Promise<{
    sessionLocked: boolean | null
    permissions: { accessibility: boolean }
    platform: string
    methods: string[]
  }>
  listApps(): Promise<{ id: string; displayName: string; identity?: string | null; isRunning: boolean }[]>
  getApp(id: string): Promise<{
    getWindows(): Promise<
      {
        windowId: string
        title: string
        bounds: Parameters<typeof viewKey>[1]
        isOnScreen: boolean
        onCurrentSpace?: boolean | null
      }[]
    >
    getWindow(id: string): Promise<{
      windowId: string
      getAccessibilityTree(options: { details: true; showDiff: false }): Promise<string>
      listActions(id: string): Promise<string[]>
      performAction(id: string, name: string, argument?: string): Promise<Dispatch>
      scroll(options: {
        normalized: true
        x: number
        y: number
        deltaLinesX: 0
        deltaLinesY: number
      }): Promise<Dispatch>
    }>
  }>
}

// Serialized into one DSH CUA call. Only macOS scroll takes a position,
// derived inside this call from the latest window AX tree. No screenshots,
// caller-supplied coordinates, activation, or replay of an uncertain input.
async function execute(cua: Cua, req: Request, key: typeof viewKey) {
  let moved = 0
  let pending = false
  let failure: Status = 'blocked'
  const report = (status: Status) => 'XZBATCH_' + status + '_' + moved + '_END'
  function stop(reason: Status): never {
    failure = reason
    throw Error('stop')
  }
  try {
    const allowed = async () => {
      const c = await cua.getCapabilities()
      if (c.sessionLocked !== false || c.permissions.accessibility !== true) stop('blocked')
      return c
    }
    const caps = await allowed()
    const mac = caps.platform === 'macos'
    const methods = ['listApps', 'getApp', 'listWindows', 'getState']
    if (!mac || req.press) methods.push('listActions', 'performAction')
    if (mac && req.moves.length) methods.push('scroll')
    if (!methods.every((m) => caps.methods.includes(m))) stop('unsupported')
    if (!mac && caps.platform !== 'windows') stop('unsupported')

    const matches = (name?: string | null) =>
      !!name &&
      req.aliases.includes(
        name
          .replace(/^.*[\\/]/u, '')
          .replace(/\.(?:exe|app)$/iu, '')
          .replace(/\s+/gu, '')
          .toLowerCase(),
      )
    const apps = (await cua.listApps()).filter(
      (a) => a.isRunning && (matches(a.displayName) || matches(a.identity) || matches(a.id)),
    )
    if (!apps.length) stop('missing')
    if (apps.length !== 1 || !apps[0].id) stop('ambiguous')
    const app = await cua.getApp(apps[0].id)
    const current = async () => {
      const views = (await app.getWindows()).filter((v) => v.isOnScreen && v.onCurrentSpace !== false)
      if (views.length !== 1) stop(views.length ? 'ambiguous' : 'missing')
      const v = views[0]
      const { x, y, width, height } = v.bounds
      if (!v.windowId || ![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
        stop('ambiguous')
      return { id: v.windowId, view: key(v.title, v.bounds), area: [x, y, width, height] }
    }
    const start = await current()
    const win = await app.getWindow(start.id)
    if (win.windowId !== start.id) stop('changed')
    if (mac && req.moves.length && typeof win.scroll !== 'function') stop('unsupported')
    async function guard(afterPress = false) {
      await allowed()
      const now = await current()
      // Navigation may change the title. Only allow that for post-action
      // observations, never for a subsequent action.
      if (
        now.id !== start.id ||
        now.area.some((v, i) => v !== start.area[i]) ||
        (!afterPress && now.view !== start.view)
      )
        stop('changed')
    }

    // Read only native UIA/AX labels. A value, tooltip, descendant, or OCR
    // match is not an actionable name. Mac AX groups may lack an element id.
    const box = (row: string) => {
      const b = / bounds=\[(-?[\d.]+),(-?[\d.]+),([\d.]+),([\d.]+)\]$/u.exec(row)
      if (!b) return
      const dims = b.slice(1).map(Number)
      if (dims.every(Number.isFinite) && dims[2] > 0 && dims[3] > 0) return dims
    }
    const inside = ([x, y, w, h]: number[], [left, top, width, height]: number[]) =>
      x >= left && y >= top && x + w <= left + width && y + h <= top + height
    const role = req.press?.role === 'button' ? (mac ? 'AXButton' : 'Button') : mac ? 'AXLink' : 'Hyperlink'
    const observe = async () => {
      const tree = await win.getAccessibilityTree({ details: true, showDiff: false })
      const rows = tree.trimEnd().split(/\r?\n/u)
      // The macOS provider frames every complete read. After a previous
      // diff-enabled call it can still emit a *full* numbered tree. Accept
      // these two window formats, never a diff, app-wide or partial tree.
      let numbered = false
      if (mac) {
        if (rows.shift() !== 'AX scope=window offsets=UTF-16 bounds=global-points' || !rows.length)
          stop('ambiguous')
        numbered = /^0 AXWindow\b/u.test(rows[0])
        if (numbered && /^(?:The focused UI element is \d+ AX\w+\b|Selected text: ")/u.test(rows.at(-1)!))
          rows.pop()
        if (rows.at(-1) === 'Menu contents omitted; request includeMenus=true to expand.') rows.pop()
        if (!rows.length) stop('ambiguous')
        if (numbered) {
          for (const [i, raw] of rows.entries()) {
            const line = /^(\t*)(\d+) (AX\w+\b.*)$/u.exec(raw)
            if (!line || line[2] !== String(i)) stop('ambiguous')
            rows[i] = '  '.repeat(line[1].length) + '- [' + line[2] + '] ' + line[3]
          }
        }
      }
      const ids = new Set<string>()
      const positions = new Map<string, number>()
      const anchors = new Map<string, number[] | null>()
      const visibleRows: string[] = []
      const targets: { id: string; row: string; enabled: boolean }[] = []
      const parents: { depth: number; disabled: boolean; scrollFrame?: number[]; nested: boolean }[] = []
      let doc: { id: string; row: string; depth: number } | undefined
      let inPage = !req.browser
      let menuBar = false
      let viewport = start.area
      for (const [index, row] of rows.entries()) {
        const parts =
          /^( *)- (?:\[(-?\d+(?:\/-?\d+)*)\] )?(\w+)((?: (?:subrole=\w+|disabled|focused|selected(?:=\w+)?|(?:expanded|valueWritable|selectionWritable)=\w+))*)(?= |$)/u.exec(
            row,
          )
        if (!parts || (!mac && !parts[2])) stop('ambiguous')
        const [, indent, id, type, flags] = parts
        const depth = indent.length
        if (id && ids.has(id)) stop('ambiguous')
        if (id) ids.add(id)
        // macOS may append the application menu bar as a sibling of the
        // window. It is outside this request, and never a click target.
        if (mac && index && !depth && type === 'AXMenuBar' && !menuBar) {
          menuBar = true
          continue
        }
        if (menuBar) {
          if (depth && type === 'AXMenuBarItem') continue
          stop('ambiguous')
        }
        if (!index) {
          if (depth || type !== (mac ? 'AXWindow' : 'Window')) stop('ambiguous')
          if (mac && / id="(?:open|save)-panel"(?= |$)/u.test(row)) stop('ambiguous')
        } else if (!depth || /^(?:AX)?Window$/u.test(type)) stop('ambiguous')
        if (
          /^(?:AX)?(?:Sheet|Menu|Dialog|Alert|Popover)$/u.test(type) ||
          /subrole=AX(?:(?:System)?Dialog|Sheet)\b/u.test(flags)
        )
          stop('ambiguous')
        while (parents.length && parents[parents.length - 1].depth >= depth) parents.pop()
        if (doc && depth <= doc.depth) inPage = false
        const parent = parents.at(-1)
        const disabled = !!parent?.disabled || /\bdisabled\b/u.test(flags)
        const nested =
          !!parent?.nested ||
          (mac && inPage && /^(?:AXScrollArea|AXList|AXTable|AXOutline|AXTextArea|AXComboBox)$/u.test(type))
        const scrollFrame = mac && type === 'AXScrollArea' ? box(row) : parent?.scrollFrame
        parents.push({ depth, disabled, nested, scrollFrame })
        if (req.browser && type === (mac ? 'AXWebArea' : 'Document')) {
          if (doc) stop('ambiguous')
          if (disabled) stop('blocked')
          doc = { id, row: scrollFrame ? row + JSON.stringify(scrollFrame) : row, depth }
          const bounds = box(row)
          // Numbered AX trees assign numbers even to non-actionable groups.
          if (!bounds && (!mac || (id && !numbered) || row.endsWith(' bounds=unavailable')))
            stop('ambiguous')
          viewport = bounds ?? start.area
          inPage = true
          continue
        }
        if (!inPage) continue
        const bounds = box(row)
        const visible =
          !!bounds &&
          inside(bounds, start.area) &&
          inside(bounds, viewport) &&
          (!scrollFrame || inside(bounds, scrollFrame))
        if ((req.press || (mac && req.moves.length)) && visible && index) {
          // Ignore focus and runtime-id churn. Compare visible labels, values,
          // state and geometry only, never exporting the observed content.
          const content = /^(?: (?:description=|= |value=)?"(?:[^"\\]|\\.)*")*/u.exec(
            row.slice(parts[0].length),
          )
          visibleRows.push(JSON.stringify([type, flags.replace(/ focused\b/u, ''), content?.[0], bounds]))
        }
        if (req.moves.length && visible && bounds) {
          if (!mac && id) {
            positions.set(
              row.slice(0, row.lastIndexOf(' bounds=')) + JSON.stringify([bounds[0], bounds[2], bounds[3]]),
              bounds[1],
            )
          } else if (
            mac &&
            !nested &&
            !disabled &&
            /^(?:AXStaticText|AXHeading|AXLink|AXButton|AXImage)$/u.test(type)
          ) {
            // AX element numbers can change between reads. Only match unique
            // named page elements of the same type and horizontal geometry.
            const label = /^ (?:description=|= )?"((?:[^"\\]|\\.)+)"/u.exec(row.slice(parts[0].length))?.[1]
            if (label?.trim()) {
              const token = JSON.stringify([type, label, bounds[0], bounds[2], bounds[3]])
              anchors.set(token, anchors.has(token) ? null : bounds)
            }
          }
        }
        if (!req.press || type !== role) continue
        const name = /^ (description=)?("(?:[^"\\]|\\.)*")(?= |$)/u.exec(row.slice(parts[0].length))
        if (!name || (!mac && name[1]) || JSON.parse(name[2]) !== req.press.label) continue
        targets.push({ id, row, enabled: !!id && !disabled && visible })
      }
      if (req.browser && !doc) stop('ambiguous')
      // Use a visible element of this web area, not the window center (which
      // may be browser chrome or a separate scroll pane). AX bounds are global
      // points. DSH accepts integer thousandths of this specific window.
      let point: { x: number; y: number } | undefined
      let best = Infinity
      for (const [token, rect] of anchors) {
        if (!rect) continue
        const [left, top, width, height] = rect
        const [wx, wy, ww, wh] = start.area
        const x = Math.round(((left + width / 2 - wx) * 1000) / ww)
        const y = Math.round(((top + height / 2 - wy) * 1000) / wh)
        if (
          x <= 0 ||
          y <= 0 ||
          x >= 1000 ||
          y >= 1000 ||
          !inside([wx + (x * ww) / 1000 - 1, wy + (y * wh) / 1000 - 1, 2, 2], rect)
        )
          continue
        positions.set(token, top)
        const score = Math.abs(x - 500) + Math.abs(y - 500)
        if (score < best) {
          point = { x, y }
          best = score
        }
      }
      return { doc, positions, point, targets, root: rows[0], visible: visibleRows.sort().join('\n') }
    }
    const action = mac ? 'AXPress' : 'Invoke.Invoke'
    const scroll = 'Scroll.ScrollVertical'
    const supports = async (id: string, name: string) => {
      if (!(await win.listActions(id)).includes(name)) stop('unsupported')
    }
    await guard()
    let before = await observe()
    for (const move of req.moves) {
      if (!before.doc || before.positions.size < 2) stop('unsupported')
      if (mac) {
        if (!before.point || new Set(before.positions.values()).size < 2) stop('unsupported')
      } else {
        if (!before.doc.id) stop('unsupported')
        await supports(before.doc.id, scroll)
      }
      await guard()
      pending = true
      const result = mac
        ? await win.scroll({
            normalized: true,
            x: before.point!.x,
            y: before.point!.y,
            deltaLinesX: 0,
            deltaLinesY: move === 'down' ? -4 : 4,
          })
        : await win.performAction(
            before.doc.id,
            scroll,
            move === 'down' ? 'LargeIncrement' : 'LargeDecrement',
          )
      if (!result.dispatched || result.foregroundChanged === true) stop('unverified')
      let after = await observe()
      await guard()
      // Some applications acknowledge a scroll before laying out the page.
      // Wait once only for an unchanged tree. Never replay the action.
      if (
        before.visible === after.visible &&
        before.doc.row === after.doc?.row &&
        before.root === after.root &&
        typeof setTimeout === 'function'
      ) {
        await new Promise<void>((resolve) => setTimeout(resolve, 120))
        await guard()
        after = await observe()
        await guard()
      }
      if (before.doc.row !== after.doc?.row || before.root !== after.root) stop('unverified')
      // Two independent, stable descendants must have moved together.
      const shifts = new Map<number, number>()
      let verified = false
      for (const [node, y] of before.positions) {
        const next = after.positions.get(node)
        if (next === undefined) continue
        const shift = Math.round(move === 'down' ? y - next : next - y)
        if (shift <= 0) continue
        if (shifts.has(shift) && (!mac || shifts.get(shift) !== y)) {
          verified = true
          break
        }
        shifts.set(shift, y)
      }
      if (!verified) stop('unverified')
      moved++
      pending = false
      before = after
    }
    if (!req.press) return report('moved')
    const select = (snapshot: typeof before) => {
      const { targets } = snapshot
      if (!targets.length) stop('missing')
      if (targets.length !== 1) stop('ambiguous')
      if (!targets[0].enabled) stop('blocked')
      return targets[0]
    }
    const first = select(before)
    await supports(first.id, action)
    // A fresh tree invalidates the old native element map. Resolve the same
    // control again and use its latest id only if the full row is unchanged.
    const fresh = await observe()
    if (before.doc?.row !== fresh.doc?.row || before.root !== fresh.root) stop('changed')
    const target = select(fresh)
    if (target.row !== first.row) stop('changed')
    await supports(target.id, action)
    await guard()
    pending = true
    const result = await win.performAction(target.id, action)
    if (!result.dispatched || result.foregroundChanged === true) stop('unverified')
    // A dispatch may race a delayed repaint. Two bounded read-only checks
    // can confirm a visible change, never the application's business result.
    try {
      for (const delay of [70, 150]) {
        if (typeof setTimeout === 'function')
          await new Promise<void>((resolve) => setTimeout(resolve, delay))
        await guard(true)
        const post = await observe()
        await guard(true)
        if (post.visible !== fresh.visible) return report('updated')
      }
    } catch {
      // A closed/replaced window, dialog or lost permission ends observation.
    }
    return report('pressed')
  } catch {
    return report(pending ? 'unverified' : failure)
  }
}

export function controlProgram(batch: ControlBatch): string {
  const { app, moves, press } = batch
  if (
    typeof app !== 'string' ||
    !/^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,47}$/u.test(app) ||
    !Array.isArray(moves) ||
    moves.length > 3 ||
    [...moves].some((m) => m !== 'up' && m !== 'down') ||
    (!moves.length && !press) ||
    (press &&
      (typeof press.label !== 'string' ||
        !press.label.trim() ||
        press.label.length > 96 ||
        /[\p{Cc}\p{Cf}]/u.test(press.label) ||
        !['button', 'link'].includes(press.role)))
  )
    throw Error('Invalid control request')
  const aliases = appAliases(app)
  const browser = aliases.some((a) => ['chrome', 'edge', 'firefox', 'safari'].includes(a))
  if (!browser && moves.length) throw Error('Only named browsers support scrolling')
  const request: Request = {
    aliases,
    browser,
    moves: [...moves],
    press: press && { label: press.label, role: press.role },
  }
  const data = JSON.stringify(request)
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029')
  return 'inspect(await (' + execute.toString() + ')(cua,' + data + ',' + viewKey.toString() + '))'
}
