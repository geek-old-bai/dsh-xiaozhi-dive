// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type * as React from 'react'

declare global {
  type Dispose = () => void
  interface XiaozhiDiveUI extends Partial<import('../src/dsh/api.ts').SessionApi> {
    readonly xiaozhiClient: import('../src/tasks/service.ts').XiaozhiService
    readonly locale?: import('#embedded/locale/current.ts').LocaleSource
    provide(name: 'xiaozhiDive', service: import('./api.d.ts').XiaozhiDiveUIApi): void
    inject(names: string[], apply: (ctx: XiaozhiDiveUI) => void): unknown
    effect(init: () => Dispose, description?: string): void
    layout: { selectPanel(id: string): void }
    slots: {
      inject(
        name:
          | 'conversation.input.right'
          | 'settings.section'
          | 'settings.section.icon'
          | 'sidebar.footer.action'
          | 'shell.overlay',
        create: () => Dispose,
      ): void
      inject(name: 'main' | 'sidebar.panellist', create: () => Dispose): void
      register(slot: { name: 'main'; key: string }, view: React.ComponentType): Dispose
      register(
        slot: {
          name: 'sidebar.panellist'
          id: string
          order: number
          label: string
          inject(): { openPanel(): void }
        },
        view: React.ComponentType,
      ): Dispose
      register(
        slot: { name: 'settings.section.icon'; id: string; order: number; label: () => string },
        view: React.ComponentType<{ size: number; active: boolean }>,
      ): Dispose
      register(
        slot: {
          name: 'settings.section' | 'sidebar.footer.action' | 'shell.overlay'
          id: string
          order: number
          label: () => string
        },
        view: React.ComponentType<{ close?: () => void; wide?: boolean }>,
      ): Dispose
      register(
        slot: { name: 'conversation.input.right'; id: string; order: number; label: string },
        view: React.ComponentType<import('../src/composer.ts').ComposerProps>,
      ): Dispose
    }
  }
  type DiveBrowser = Omit<XiaozhiDiveUI, 'xiaozhiClient'>
  interface ClientRegistration {
    id: string
    factory(
      require: ((id: 'react-dom') => {
        createPortal: import('../src/call-surface.ts').CreatePortal
      }) &
        ((id: 'react') => typeof React) & { async?(chunk: string): Promise<unknown> },
    ): {
      inject: string[]
      apply(ctx: DiveBrowser): void
    }
  }
  interface Window {
    __ModuleLoader__: {
      load(entry: ClientRegistration): void
      load(entry: { id: string; chunk: string; factory(): { data: string } }): void
    }
  }
}
