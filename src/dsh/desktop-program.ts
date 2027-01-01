// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

export type DesktopMove = 'up' | 'down' | 'top'
export type DesktopPin = { appId: string; windowId: string; view?: string; document?: string }
// Compare the observed native window again at execution, without putting
// the page title or its contents into the program or a tool argument.
export function viewKey(title: string, bounds: View['bounds']) {
  const { x, y, width, height } = bounds
  const value = JSON.stringify([title, x, y, width, height])
  let a = 17,
    b = 31
  for (let i = 0; i < value.length; i++) {
    a = (Math.imul(a, 31) + value.charCodeAt(i)) >>> 0
    b = (Math.imul(b, 65599) + value.charCodeAt(i)) >>> 0
  }
  return a.toString(36) + '-' + b.toString(36)
}
export type DesktopStatus = 'moved' | 'changed' | 'unverified' | 'blocked' | 'ambiguous' | 'unsupported'

type View = {
  windowId: string
  title: string
  isOnScreen: boolean
  onCurrentSpace?: boolean | null
  bounds: { x: number; y: number; width: number; height: number }
}
type Cua = {
  getCapabilities(): Promise<{
    platform: string
    methods: string[]
    permissions: { accessibility: boolean }
    sessionLocked: boolean | null
  }>
  listApps(): Promise<{ id: string; identity?: string | null; displayName: string; isRunning: boolean }[]>
  getApp(id: string): Promise<{
    getWindows(): Promise<View[]>
    getWindow(id: string): Promise<{
      windowId: string
      getAccessibilityTree(options: { details: boolean }): Promise<string>
      listActions(id: string): Promise<string[]>
      performAction(
        id: string,
        action: string,
        argument: unknown,
      ): Promise<{
        dispatched: boolean
        foregroundChanged?: boolean | null
      }>
    }>
  }>
}

/** Serialized into the DSH CUA evaluator. Use only its authorized object API.
 * No wheel, keystroke, foreground activation or automatic replay on failure. */
async function moveDocument(
  cua: Cua,
  pin: DesktopPin,
  move: DesktopMove,
  key: typeof viewKey,
): Promise<DesktopStatus> {
  let attempted = false
  try {
    const caps = await cua.getCapabilities()
    if (caps.sessionLocked !== false || !caps.permissions.accessibility) return 'blocked'
    const methods = ['listApps', 'getApp', 'listWindows', 'getState', 'listActions', 'performAction']
    if (caps.platform !== 'windows' || !methods.every((m) => caps.methods.includes(m))) return 'unsupported'
    const apps = (await cua.listApps()).filter(
      (a) => a.isRunning && (a.id === pin.appId || a.identity === pin.appId || a.displayName === pin.appId),
    )
    if (apps.length !== 1) return 'ambiguous'
    if (
      !/^(?:(?:Google )?Chrome|(?:Microsoft )?Edge|msedge|(?:Mozilla )?Firefox)(?:\.exe)?$/iu.test(
        apps[0].displayName,
      )
    )
      return 'unsupported'
    const app = await cua.getApp(pin.appId)
    const current = async () => {
      const views = (await app.getWindows()).filter((w) => w.isOnScreen && w.onCurrentSpace !== false)
      const w = views[0]
      if (views.length !== 1 || w.windowId !== pin.windowId || !w.title.trim()) return
      if (w.bounds.width > 0 && w.bounds.height > 0) return key(w.title, w.bounds)
    }
    const start = await current()
    if (!start || (pin.view && pin.view !== start)) return 'ambiguous'
    const win = await app.getWindow(pin.windowId)
    if (win.windowId !== pin.windowId) return 'ambiguous'

    // Windows emits one physical line per control, with quoted names and
    // slash-separated UIA RuntimeIds. Reject incomplete trees and popups.
    const observe = async () => {
      const tree = await win.getAccessibilityTree({ details: true })
      const rows = tree.split('\n')
      const nodes = rows.map((row) => /^( *)- \[(-?\d+(?:\/-?\d+)*)\] (\w+)\b/u.exec(row))
      if (
        nodes[0]?.[3] !== 'Window' ||
        nodes.some((n, i) => !n || n[3] === 'Menu' || (i && n[3] === 'Window'))
      )
        return
      const documents = nodes.filter((n) => n?.[3] === 'Document')
      if (documents.length !== 1 || !documents[0]) return
      const doc = documents[0]
      const index = nodes.indexOf(doc)
      const root = rows[index]
      if (/\] Document disabled\b/u.test(root) || /\] Window disabled\b/u.test(rows[0])) return
      const positions = new Map<string, number>()
      const bounds = (line: string) => / bounds=\[(-?[\d.]+),(-?[\d.]+),([\d.]+),([\d.]+)\]$/u.exec(line)
      const viewport = bounds(root)
      if (!viewport || !(Number(viewport[3]) > 0 && Number(viewport[4]) > 0)) return
      const top = Number(viewport[2])
      for (let i = index + 1; i < nodes.length && nodes[i]![1].length > doc[1].length; i++) {
        const box = bounds(rows[i])
        if (!box || !(Number(box[3]) > 0 && Number(box[4]) > 0)) continue
        const y = Number(box[2])
        if (y >= top && y < top + Number(viewport[4]))
          positions.set(rows[i].slice(0, box.index) + ' bounds=[' + box[1], y)
      }
      return { id: doc[2], root, positions, tree }
    }
    const before = await observe()
    if (!before || (pin.document && pin.document !== before.id)) return 'ambiguous'
    const action = move === 'top' ? 'Scroll.SetScrollPercent' : 'Scroll.ScrollVertical'
    if (!(await win.listActions(before.id)).includes(action)) return 'unsupported'
    if ((await current()) !== start) return 'ambiguous'
    const argument =
      move === 'top'
        ? { horizontalPercent: -1, verticalPercent: 0 }
        : move === 'up'
          ? 'LargeDecrement'
          : 'LargeIncrement'
    attempted = true
    const result = await win.performAction(before.id, action, argument)
    if (!result.dispatched || result.foregroundChanged === true || (await current()) !== start)
      return 'unverified'
    const after = await observe()
    if (!after || before.root !== after.root || (await current()) !== start) return 'unverified'

    // A dispatch or a refreshed banner alone does not prove page movement.
    // Two stable descendants must shift together in the requested direction.
    const shifts = new Set<number>()
    for (const [node, y] of before.positions) {
      const now = after.positions.get(node)
      if (now === undefined) continue
      const distance = Math.round(move === 'down' ? y - now : now - y)
      if (distance <= 0) continue
      if (shifts.has(distance)) return 'moved'
      shifts.add(distance)
    }
    return before.tree === after.tree ? 'unverified' : 'changed'
  } catch {
    return attempted ? 'unverified' : 'blocked'
  }
}

export function desktopProgram(move: DesktopMove, pin: DesktopPin): string {
  if (
    !['up', 'down', 'top'].includes(move) ||
    ![pin.appId, pin.windowId].every((id) => typeof id === 'string' && id.trim() && id.length <= 1024)
  )
    throw Error('Invalid desktop request')
  const target = JSON.stringify({
    appId: pin.appId,
    windowId: pin.windowId,
    view: pin.view,
    document: pin.document,
  })
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029')
  return (
    "inspect('XZMOVE_'+await (" +
    moveDocument.toString() +
    ')(cua,' +
    target +
    ',' +
    JSON.stringify(move) +
    ',' +
    viewKey.toString() +
    ")+'_END')"
  )
}
