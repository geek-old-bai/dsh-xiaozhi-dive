// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { installVision } from './dsh/vision-host.ts'
import { catalogHandler, type Catalog } from './dsh/vision-catalog.ts'
import { visionPath } from './dsh/vision-choice.ts'
import { VisionReviews } from './dsh/vision-review.ts'
import { installDesktop, type DesktopHost } from './dsh/desktop-host.ts'
import type { ClientHost } from '#core/index.ts'
import { apply as startEmbedded } from '#embedded/index.ts'
import { updatePath } from '#embedded/updates/catalog.ts'
import { installClientSource } from './client-source.ts'
import { createDiveHost } from './extensions.ts'
import { toolHandler } from './tasks/tools-host.ts'
import { MCP_PATH, voiceRevision } from './tasks/voice-contract.ts'
import { intentPath } from './dsh/intent-contract.ts'
import { intentHandler, type IntentServices } from './dsh/intent-host.ts'
import { robotHandler } from './desktop/host.ts'
import { petPath } from './desktop/protocol.ts'

export const name = 'geek-old-bai-xiaozhi-dive'
export const inject = ['connection']

type Client = Parameters<ClientHost['provide']>[1]
interface XiaozhiDiveHost extends Omit<ClientHost, 'provide'> {
  provide(name: 'xiaozhiDive', service: import('../types/api.d.ts').XiaozhiDiveHostApi): void
  inject(
    keys: ['agents', 'llm', 'tools'],
    setup: (scope: DesktopHost & Pick<ClientHost, 'effect'>) => void,
  ): unknown
  inject(
    keys: ['agents', 'llm'],
    setup: (scope: IntentServices & Pick<ClientHost, 'effect'>) => void,
  ): unknown
}

// Capture the client privately. Only an explicitly installed plugin may publish
// xiaozhiClient. All embedded routes belong to the same disposable scope as Dive.
function embeddedClient(ctx: XiaozhiDiveHost): Client {
  let client: Client | undefined
  startEmbedded({
    provide: (_, service) => {
      client = service
    },
    effect: (init, name) => ctx.effect(init, name),
    get: (name) => ctx.get(name),
    on: ctx.on?.bind(ctx),
    connection: {
      fetch: {
        register: (route) => {
          // Embedded code is updated with Dive, never by a separate client updater.
          if (route.path === updatePath) return async () => {}
          return ctx.connection.fetch.register(route)
        },
      },
    },
  })
  if (!client) throw Error('XiaozhiDive: missing embedded service')
  return client
}

export function apply(ctx: XiaozhiDiveHost) {
  installClientSource<Client, typeof ctx>(ctx, (external, scope) =>
    install(scope, external ?? embeddedClient(scope)),
  )
}

function install(ctx: XiaozhiDiveHost, client: Client) {
  if (client.revision !== voiceRevision || !['0.6.8', '0.6.9'].includes(client.version))
    throw Error('请一起更新小智基础插件和 XiaozhiDive。')
  const lifetime = new AbortController()
  ctx.connection.fetch.register({
    path: petPath,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: robotHandler(lifetime.signal),
  })
  ctx.connection.fetch.register({
    path: MCP_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: toolHandler(client.mcp, lifetime.signal),
  })
  ctx.effect(() => () => lifetime.abort(), 'XiaozhiDive: release task tools')
  ctx.provide('xiaozhiDive', createDiveHost(client.mcp, lifetime.signal))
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
