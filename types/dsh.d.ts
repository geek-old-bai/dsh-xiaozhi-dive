// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type * as React from 'react'

declare global {
  type Dispose = () => void
  interface XiaozhiDiveUI extends Partial<import('../src/dsh/api.ts').SessionApi> {
    readonly xiaozhiClient: import('../src/tasks/service.ts').XiaozhiService
    inject(names: string[], apply: (ctx: XiaozhiDiveUI) => void): unknown
    effect(init: () => Dispose, description?: string): void
    layout: { selectPanel(id: string): void }
    slots: {
      inject(
        name: 'conversation.input.right' | 'settings.section' | 'settings.section.icon',
        create: () => Dispose,
      ): void
      register(
        slot: { name: 'settings.section.icon'; id: string; order: number; label: () => string },
        view: React.ComponentType<{ size: number; active: boolean }>,
      ): Dispose
      register(
        slot: { name: 'settings.section'; id: string; order: number; label: () => string },
        view: React.ComponentType,
      ): Dispose
      register(
        slot: { name: 'conversation.input.right'; id: string; order: number; label: string },
        view: React.ComponentType<import('../src/composer.ts').ComposerProps>,
      ): Dispose
    }
  }
  interface ClientRegistration {
    id: string
    factory(
      require: ((id: 'react-dom') => {
        createPortal: import('../src/call-surface.ts').CreatePortal
      }) &
        ((id: 'react') => typeof React) & { async?(chunk: string): Promise<unknown> },
    ): {
      inject: string[]
      apply(
        ctx: Omit<XiaozhiDiveUI, 'xiaozhiClient'> & {
          readonly xiaozhiClient: import('#core/service.ts').XiaozhiService
        },
      ): void
    }
  }
  interface Window {
    __ModuleLoader__: {
      load(entry: ClientRegistration): void
      load(entry: { id: string; chunk: string; factory(): { data: string } }): void
    }
  }
}
