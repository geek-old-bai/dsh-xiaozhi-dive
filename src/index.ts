// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { installVision } from './dsh/vision-host.ts'
import { catalogHandler, type Catalog } from './dsh/vision-catalog.ts'
import { visionPath } from './dsh/vision-choice.ts'
import { VisionReviews } from './dsh/vision-review.ts'
import { installDesktop, type DesktopHost } from './dsh/desktop-host.ts'
import type { ClientHost } from '#core/index.ts'
import { toolHandler } from './tasks/tools-host.ts'
import { MCP_PATH, voiceRevision } from './tasks/voice-contract.ts'
import { intentPath } from './dsh/intent-contract.ts'
import { intentHandler, type IntentServices } from './dsh/intent-host.ts'

export const name = 'geek-old-bai-xiaozhi-dive'
export const inject = ['connection', 'xiaozhiClient']

interface XiaozhiDiveHost extends Pick<ClientHost, 'connection' | 'effect'> {
  xiaozhiClient: Parameters<ClientHost['provide']>[1]
  inject(
    keys: ['agents', 'llm', 'tools'],
    setup: (scope: DesktopHost & Pick<ClientHost, 'effect'>) => void,
  ): unknown
  inject(
    keys: ['agents', 'llm'],
    setup: (scope: IntentServices & Pick<ClientHost, 'effect'>) => void,
  ): unknown
}

/** Register only the session tools bound to the XiaozhiDive GUI. */
export function apply(ctx: XiaozhiDiveHost) {
  if (
    ctx.xiaozhiClient.revision !== voiceRevision ||
    !['0.6.8', '0.6.9'].includes(ctx.xiaozhiClient.version)
  )
    throw Error('请一起更新小智基础插件和 XiaozhiDive。')
  const lifetime = new AbortController()
  ctx.connection.fetch.register({
    path: MCP_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: toolHandler(ctx.xiaozhiClient.mcp, lifetime.signal),
  })
  ctx.effect(() => () => lifetime.abort(), 'XiaozhiDive: release task tools')
  let catalog: Catalog | undefined
  let agents: DesktopHost['agents'] | undefined
  const reviews = new VisionReviews()
  ctx.inject(['agents', 'llm', 'tools'], (scope) => {
    scope.effect(() => {
      const llm = scope.llm
      catalog = llm
      agents = scope.agents
      return () => {
        if (catalog === llm) {
          catalog = undefined
          agents = undefined
          reviews.clear()
        }
      }
    }, 'XiaozhiDive: configured image models')
    installVision(scope, lifetime.signal, reviews)
    installDesktop(scope, lifetime.signal)
  })
  ctx.connection.fetch.register({
    path: visionPath,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: catalogHandler(
      () => catalog,
      lifetime.signal,
      (msg) => reviews.register(msg, agents),
    ),
  })
  let services: IntentServices | undefined
  ctx.inject(['agents', 'llm'], (scope) => {
    scope.effect(() => {
      services = scope
      return () => {
        if (services === scope) services = undefined
      }
    }, 'XiaozhiDive: bind current model')
  })
  ctx.connection.fetch.register({
    path: intentPath,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: intentHandler(() => services, lifetime.signal),
  })
}
