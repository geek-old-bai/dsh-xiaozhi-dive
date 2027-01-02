// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { DesktopIntent } from './desktop-intent.ts'

type App = 'calculator' | 'paint' | 'notepad' | 'textedit' | 'finder' | 'notes'
const names: Record<App, readonly string[]> = {
  calculator: ['calculator', '计算器'],
  paint: ['paint', '画图'],
  notepad: ['notepad', '记事本'],
  textedit: ['textedit', '文本编辑'],
  finder: ['finder', '访达'],
  notes: ['notes', '备忘录'],
}

export function localOpenSupported(app: App, platform: string) {
  if (platform === 'win32') return app === 'calculator' || app === 'paint' || app === 'notepad'
  if (platform === 'darwin')
    return app === 'calculator' || app === 'textedit' || app === 'finder' || app === 'notes'
  return false
}

export function openedMessage(app: App) {
  return '本地已核实' + names[app][1] + '窗口可见。'
}

// Reject switching, site navigation and multi-action instructions. The model
// cannot supply a selector, a program, a path, a query or any application text.
export function openTarget(intent: DesktopIntent, speech: string): App | undefined {
  if (intent.kind !== 'open' || !intent.target || intent.moves || intent.query) return
  if (!/打开|开一下|启动|\b(?:open|launch)\b/iu.test(speech.normalize('NFKC'))) return
  const target = intent.target.toLowerCase()
  return (Object.keys(names) as App[]).find((key) => names[key].includes(target))
}

type Candidate = { id: string; displayName: string; identity: string | null; isRunning: boolean }
type WindowInfo = {
  windowId: string
  isOnScreen: boolean
  onCurrentSpace: boolean | null
  bounds: { width: number; height: number }
}
type Cua = {
  getCapabilities(): Promise<{
    sessionLocked: boolean | null
    permissions: { accessibility: boolean }
    methods: string[]
    platform: string
  }>
  findApps(query: string | null): Promise<Candidate[]>
  listApps(): Promise<Candidate[]>
  getApp(id: string): Promise<{ getWindows(): Promise<WindowInfo[]> }>
}

// Runs inside one DSH CUA program. Only discovery IDs cross into getApp,
// which owns native consent and may start a stopped application itself.
async function openNativeApp(cua: Cua, target: App, aliases: readonly string[]) {
  try {
    const caps = await cua.getCapabilities()
    if (caps.sessionLocked !== false || caps.permissions.accessibility !== true) return 'blocked'
    const mac = caps.platform === 'macos'
    if (!mac && caps.platform !== 'windows') return 'unsupported'
    const bundle = {
      calculator: 'com.apple.calculator',
      textedit: 'com.apple.TextEdit',
      finder: 'com.apple.finder',
      notes: 'com.apple.Notes',
      paint: '',
      notepad: '',
    }[target]
    if (mac ? !bundle : !['calculator', 'paint', 'notepad'].includes(target)) return 'unsupported'

    // Finder lives outside the installed-app search roots. Only reuse it
    // when its running system identity can be verified.
    const finder = target === 'finder'
    if (!['getApp', 'listWindows', finder ? 'listApps' : 'findApps'].every((m) => caps.methods.includes(m)))
      return 'unsupported'
    const apps = finder ? await cua.listApps() : await cua.findApps(mac ? bundle : null)
    const candidates = apps.filter((a) =>
      mac ? a.id === bundle : aliases.includes(a.displayName.toLowerCase()),
    )
    if (candidates.length !== 1) return 'ambiguous'
    const match = candidates[0]
    if (!match.id || apps.some((a) => a !== match && a.id === match.id)) return 'ambiguous'
    if (mac && (!match.identity?.startsWith('/System/') || (finder && !match.isRunning))) return 'ambiguous'
    const app = await cua.getApp(match.id)
    let windows = await app.getWindows()
    if (!windows.length && !match.isRunning) {
      // A newly launched program can be registered before its first window.
      // Wait only for an empty result and repeat only the read, never getApp.
      await new Promise((resolve) => setTimeout(resolve, 350))
      windows = await app.getWindows()
    }
    const visible = windows.filter((w) => w.isOnScreen === true && w.onCurrentSpace !== false)
    const win = visible[0]
    if (visible.length !== 1 || !win.windowId || !(win.bounds.width > 0 && win.bounds.height > 0))
      return 'unverified'
    return 'visible'
  } catch {
    // Never expose the native error (may contain paths or window titles).
    return 'blocked'
  }
}

export function openProgram(target: App): string {
  if (!Object.hasOwn(names, target)) throw Error('Invalid application')
  return (
    "inspect('XZOPEN_'+await (" +
    openNativeApp.toString() +
    ')(cua,' +
    JSON.stringify(target) +
    ',' +
    JSON.stringify(names[target]) +
    ")+'_END')"
  )
}
