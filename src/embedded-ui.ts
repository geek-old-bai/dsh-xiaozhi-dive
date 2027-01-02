// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type * as React from 'react'
import { followLocale } from '#embedded/locale/current.ts'
import { trackFocus, trackWorkspaces } from '#embedded/reports/client.ts'
import { createXiaozhiService } from '#embedded/service.ts'
import { createUI } from '#embedded/ui/index.ts'
import { mountSettings } from '#embedded/ui/report-settings.ts'
import { settingsIcon } from './dsh/sidebar-icons.ts'

declare const __AUDIO_CHUNK__: string
export const diveId = 'geek-old-bai-xiaozhi-dive'

// Use the client's controllers and views without running its plugin entry point.
// Keeping the panel ID local also makes navigation work with no Client installed.
export function createEmbeddedUI(
  ctx: DiveBrowser,
  require: Parameters<ClientRegistration['factory']>[0],
  lifetime: AbortSignal,
) {
  const react = require('react')
  const core = createXiaozhiService(lifetime, async () => require.async?.('./' + __AUDIO_CHUNK__))
  const { ui, sidebar, attach } = createUI(core, lifetime)
  const openPanel = () => ctx.layout.selectPanel(diveId)
  ctx.inject(['locale'], (scope) => {
    const locale = scope.locale
    if (locale) scope.effect(() => followLocale(locale), 'Dive: service locale')
  })
  ctx.inject(['sessions'], (scope) => {
    const sessions = scope.sessions
    if (sessions) scope.effect(() => trackFocus(sessions), 'Dive: selected session')
  })
  ctx.inject(['workspaces'], (scope) => {
    const spaces = scope.workspaces
    if (spaces?.list) scope.effect(() => trackWorkspaces(spaces), 'Dive: workspace membership')
  })
  return {
    client: { ...core, ui: { ...ui, panelId: diveId } },
    settings: (host: HTMLElement, open: () => void) => mountSettings(host, core, open),
    mount() {
      // Visibility preferences and the Dive view must be installed first.
      if (typeof document !== 'undefined' && document.body)
        ctx.effect(() => attach(openPanel), 'Dive: embedded call lifecycle')
      registerPanel(ctx, react, (host) => sidebar(host, openPanel), openPanel)
    },
  }
}

function registerPanel(
  ctx: DiveBrowser,
  react: typeof React,
  mount: (host: HTMLElement) => Dispose,
  openPanel: () => void,
) {
  const icon = settingsIcon(react)
  function Panel() {
    const host = react.useRef<HTMLDivElement>(null)
    react.useEffect(() => (host.current ? mount(host.current) : undefined), [])
    return react.createElement('div', {
      ref: host,
      'data-xiaozhi-dive': 'sidebar',
      style: { width: '100%', height: '100%', minWidth: 0, minHeight: 0, flex: '1 1 auto' },
    })
  }
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: diveId }, Panel))
  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: diveId,
        order: -51,
        label: 'XiaozhiDive',
        inject: () => ({ openPanel }),
      },
      () => react.createElement(icon, { size: 19 }),
    ),
  )
}
