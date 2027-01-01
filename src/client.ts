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
import { composerEntry } from './composer.ts'
import robotStyles from './call-robot.css'

window.__ModuleLoader__.load({
  id: '@geek-old-bai/dsh-xiaozhi-dive',
  factory(require) {
    let showDevice = false
    let activePanel: (() => void) | undefined
    function openDevice() {
      if (!showDevice || !activePanel) return
      showDevice = false
      activePanel()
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
    return {
      inject: ['slots', 'layout', 'xiaozhiClient'],
      apply(ctx) {
        const life = new AbortController()
        ctx.effect(() => () => life.abort(), 'XiaozhiDive: release calls')
        const core = bindClient(ctx.xiaozhiClient, life.signal)
        const ui = clientSidebar(ctx.xiaozhiClient)
        const prefs = createPreferences()
        ctx.effect(() => bindPreferences(core, ui, prefs), 'XiaozhiDive: restore client preferences')
        const settingsId = 'geek-old-bai-xiaozhi-dive'
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: settingsId,
              order: 61,
              label: () => 'XiaozhiDive',
            },
            settingsComponent(require('react'), ui.locale, prefs, !!ui.controlVisibility),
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
            return () => {
              if (questions === scope) questions = undefined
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
                (open, refresh) => {
                  refreshPanel = refresh
                  activePanel = open
                  queueMicrotask(openDevice)
                  return () => {
                    if (activePanel === open) {
                      activePanel = undefined
                      refreshPanel = undefined
                    }
                  }
                },
                life.signal,
              ),
            }),
          'XiaozhiDive: extend client sidebar',
        )
        const slot = 'conversation.input.right'
        ctx.slots.inject(slot, () =>
          ctx.slots.register(
            { name: slot, id: id + '-dictation', label: translation(core)('小智通话'), order: 70 },
            composerEntry(
              require('react'),
              core,
              api,
              () => {
                showDevice = true
                ctx.layout.selectPanel(id)
                queueMicrotask(openDevice)
              },
              robotStyles,
              require('react-dom').createPortal,
              prefs,
            ),
          ),
        )
      },
    }
  },
})
