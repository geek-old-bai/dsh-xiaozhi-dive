// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { bindClient } from './tasks/service.ts'
import { translation } from './localization.ts'
import { bindPreferences, clientSidebar } from './shared-panel.ts'
import { createPreferences, settingsComponent } from './preferences.ts'
import type { SessionApi } from './dsh/api.ts'
import { sidebar } from './dsh/sidebar.ts'
import { settingsIcon } from './dsh/sidebar-icons.ts'
import { bindComposerSlot, composerEntry } from './composer.ts'
import robotStyles from './call-robot.css'
import { createDesktopPhone } from './desktop/phone.ts'
import { desktopControls } from './desktop/robot-ui.ts'
import { createDiveUI } from './extensions.ts'
import { createEmbeddedUI, diveId } from './embedded-ui.ts'
import { installClientSource } from './client-source.ts'
import type { XiaozhiService as Client } from '#core/service.ts'

window.__ModuleLoader__.load({
  id: '@geek-old-bai/dsh-xiaozhi-dive',
  factory(require) {
    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        installClientSource<Client, typeof ctx>(ctx, (external, scope) => install(scope, external, require))
      },
    }
  },
})

function install(
  ctx: DiveBrowser,
  external: Client | undefined,
  require: Parameters<ClientRegistration['factory']>[0],
) {
  type Tab = 'device' | 'assistant'
  let requested: Tab | undefined
  let activePanel: Record<Tab, () => void> | undefined
  function openTab() {
    if (!requested || !activePanel) return
    const open = activePanel[requested]
    requested = undefined
    open()
  }
  let refreshPanel: (() => void) | undefined
  let services: XiaozhiDiveUI | undefined
  let questions: XiaozhiDiveUI | undefined
  let preview: XiaozhiDiveUI | undefined
  const api: Partial<SessionApi> = {
    get sidebarRight() {
      return preview?.sidebarRight
    },
    get uiSession() {
      return questions?.uiSession
    },
    get sessions() {
      return services?.sessions
    },
    get workspaces() {
      return services?.workspaces
    },
    get uiWorkspace() {
      return services?.uiWorkspace
    },
    get remote() {
      return services?.remote
    },
  }
  const life = new AbortController()
  ctx.effect(() => () => life.abort(), 'XiaozhiDive: release calls')
  const embedded = external ? undefined : createEmbeddedUI(ctx, require, life.signal)
  const client = external ?? embedded!.client
  const core = bindClient(client, life.signal)
  const ui = clientSidebar(client)
  const prefs = createPreferences()
  ctx.effect(() => bindPreferences(core, ui, prefs, true), 'XiaozhiDive: restore client preferences')
  const phone = createDesktopPhone(core, api, life.signal)
  const show = (tab: Tab) => {
    if (life.signal.aborted) return
    requested = tab
    ctx.layout.selectPanel(ui.panelId)
    queueMicrotask(openTab)
  }
  const showSettings = () => show('device')
  const bridge = createDiveUI({
    signal: life.signal,
    mode: () => (external ? 'external' : 'embedded'),
    openAssistant: () => show('assistant'),
  })
  ctx.effect(() => {
    const sync = () => bridge.update({ call: phone.get().view?.phase ?? 'idle' })
    sync()
    return phone.subscribe(sync)
  }, 'XiaozhiDive: publish desktop call state')
  const { Account, Overlay, guided } = desktopControls(require('react'), {
    phone,
    prefs,
    core,
    locale: ui.locale,
    showDevice: showSettings,
    portal: require('react-dom').createPortal,
    robotStyles,
  })
  ctx.effect(() => {
    window.addEventListener('pagehide', phone.hangup)
    return () => window.removeEventListener('pagehide', phone.hangup)
  }, 'XiaozhiDive: stop microphone on page unload')
  const settingsId = diveId
  for (const [name, View] of [
    ['sidebar.footer.action', Account],
    ['shell.overlay', Overlay],
  ] as const) {
    ctx.slots.inject(name, () =>
      ctx.slots.register(
        {
          name,
          id: settingsId + '-' + name,
          order: 61,
          label: () => 'XiaozhiDive',
        },
        View,
      ),
    )
  }
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: settingsId,
        order: 61,
        label: () => 'XiaozhiDive',
      },
      settingsComponent(
        require('react'),
        ui.locale,
        prefs,
        !!ui.controlVisibility,
        embedded && {
          mount: embedded.settings,
          open: showSettings,
        },
      ),
    ),
  )
  ctx.slots.inject('settings.section.icon', () =>
    ctx.slots.register(
      { name: 'settings.section.icon', id: settingsId, order: 61, label: () => 'XiaozhiDive' },
      settingsIcon(require('react')),
    ),
  )
  ctx.inject(['sidebarRight'], (scope) =>
    scope.effect(() => {
      preview = scope
      return () => {
        if (preview === scope) preview = undefined
      }
    }, 'xiaozhi: current session file preview'),
  )
  ctx.inject(['uiSession'], (scope) =>
    scope.effect(() => {
      questions = scope
      const current = scope.uiSession?.adapter?.current
      const sync = () => phone.select(current?.getSnapshot()?.key || undefined)
      const unsubscribe = current?.subscribe(sync)
      sync()
      return () => {
        unsubscribe?.()
        if (questions === scope) {
          questions = undefined
          phone.select()
        }
      }
    }, 'XiaozhiDive: pending DSH question'),
  )
  // Older Web clients use a dot, the installed Desktop uses a colon.
  // Each API scope needs the specific session remote in its dependency list.
  for (const remote of ['remote:session', 'remote.session']) {
    ctx.inject(['sessions', 'workspaces', 'uiWorkspace', 'remote', remote], (scope) => {
      scope.effect(() => {
        services = scope
        refreshPanel?.()
        return () => {
          if (services === scope) {
            services = undefined
            refreshPanel?.()
          }
        }
      }, 'XiaozhiDive: native session services')
    })
  }
  const id = ui.panelId
  ctx.effect(
    () =>
      ui.register({
        render: sidebar(
          api,
          ui.locale,
          (open, refresh, assistant) => {
            refreshPanel = refresh
            activePanel = { device: open, assistant }
            queueMicrotask(openTab)
            return () => {
              if (activePanel?.device === open) {
                activePanel = undefined
                refreshPanel = undefined
              }
            }
          },
          life.signal,
          bridge,
        ),
      }),
    'XiaozhiDive: extend client sidebar',
  )
  embedded?.mount()
  ctx.provide('xiaozhiDive', bridge.api)
  const slot = 'conversation.input.right'
  ctx.slots.inject(slot, () =>
    bindComposerSlot(prefs, () =>
      ctx.slots.register(
        { name: slot, id: id + '-dictation', label: translation(core)('小智通话'), order: 70 },
        composerEntry(
          require('react'),
          core,
          api,
          showSettings,
          robotStyles,
          require('react-dom').createPortal,
          prefs,
          guided,
        ),
      ),
    ),
  )
}
