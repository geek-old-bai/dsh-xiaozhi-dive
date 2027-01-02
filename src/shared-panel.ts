// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { XiaozhiUI } from '#client-ui'
import type { createPreferences } from './preferences.ts'
import { installReports } from './task-reports.ts'
type Core = import('#core/service.ts').XiaozhiService
export function clientSidebar(client: Core): XiaozhiUI {
  const ui = (client as Core & { ui?: XiaozhiUI }).ui
  if (!ui?.register) throw Error('XiaozhiDive 需要小智客户端的侧栏接口')
  return ui
}

export function bindPreferences(
  core: unknown,
  ui: Pick<XiaozhiUI, 'controlVisibility'>,
  prefs: ReturnType<typeof createPreferences>,
  ownsRobot = false,
) {
  let current = prefs.get()
  const controls = ui.controlVisibility?.({
    sidebar: current.sidebar,
    floating: !ownsRobot && current.floating,
  })
  let restoreReports = installReports(core, current.reports)
  const off = prefs.subscribe((next) => {
    if (current.sidebar !== next.sidebar || current.floating !== next.floating)
      controls?.update({ sidebar: next.sidebar, floating: !ownsRobot && next.floating })
    if (current.reports !== next.reports) restoreReports = installReports(core, next.reports)
    current = next
  })
  return () => {
    off()
    restoreReports()
    controls?.dispose()
    prefs.dispose()
  }
}

// New clients expose their caption formatter. Older runtimes keep plain text.
type CaptionUI = { toolCaption?(text: string, streaming?: boolean): { body: string; label: string } }
export function clientCaption(core: unknown, text: string, streaming = false) {
  const ui = (core as { ui?: CaptionUI })?.ui
  return ui?.toolCaption?.(text, streaming) ?? { body: text, label: '' }
}
