// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, inject } from '../src/index.ts'
import { McpRegistry } from '#core/mcp/registry.ts'
import type { ClientHost } from '#core/index.ts'
import type { XiaozhiDiveHostApi } from '../types/api.d.ts'
import { MCP_PATH, voiceRevision } from '../src/tasks/voice-contract.ts'

type Route = Parameters<ClientHost['connection']['fetch']['register']>[0]
const prefix = '/api/dsh-xiaozhi-dive/client/'
const tools = {
  name: 'sample_hello',
  description: 'Return a test string',
  inputSchema: { type: 'object', properties: {} },
} as const

for (const external of [undefined, '0.6.8', '0.6.9', '0.6.10', '0.6.11', '0.6.12']) {
  test(
    'Dive host owns only its own service and routes with ' +
      (external ? 'a standalone ' + external : 'an embedded') +
      ' client',
    async () => {
      assert.deepEqual(inject, ['connection'])
      const life = new AbortController()
      const client = external
        ? { version: external, revision: voiceRevision, mcp: new McpRegistry(life.signal).api }
        : undefined
      const routes = new Map<string, Route>()
      const cleanup: (() => void)[] = []
      let active: Promise<void> | undefined
      const published = new Map<string, XiaozhiDiveHostApi>()
      const ctx = {
        on: () => () => {},
        fiber: { signal: life.signal, task: (run: () => Promise<void>) => run() },
        get(name: string) {
          return name === 'xiaozhiClient' ? client : undefined
        },
        inject(keys: string[], setup: (scope: unknown) => Promise<void>) {
          assert.deepEqual(keys, external ? ['xiaozhiClient'] : [])
          active = Promise.resolve().then(() => setup(scope))
          return { dispose: () => life.abort() }
        },
      }
      const scope = {
        ...ctx,
        xiaozhiClient: client,
        inject: () => {},
        provide(name: string, api: XiaozhiDiveHostApi) {
          assert.ok(!published.has(name))
          published.set(name, api)
        },
        effect(init: () => () => void) {
          cleanup.push(init())
        },
        connection: {
          fetch: {
            register(route: Route) {
              assert.ok(!routes.has(route.path))
              routes.set(route.path, route)
              return async () => {
                routes.delete(route.path)
              }
            },
          },
        },
      }
      apply(ctx as unknown as Parameters<typeof apply>[0])
      await active
      assert.deepEqual([...published.keys()], ['xiaozhiDive'])
      const api = published.get('xiaozhiDive')!
      assert.ok(routes.has(MCP_PATH))
      assert.ok(!routes.has(prefix + 'client-update'))
      assert.ok(!routes.has('/api/dsh-xiaozhi-client/voice-device'))
      assert.equal(
        [...routes.keys()].some((path) => path.startsWith(prefix)),
        !external,
      )
      if (!external) {
        for (const [endpoint, tag] of [
          ['voice-device', 'xiaozhi-device-v1'],
          ['local-speech', 'windows-speech-v1'],
          ['offline-model', 'xiaozhi-model-probe-v1'],
          ['call-window', 'xiaozhi-window-v1'],
        ]) {
          const path = prefix + endpoint
          const route = routes.get(path)!
          assert.deepEqual(route.methods, ['POST'])
          const result = await route.fetch(
            new Request('http://localhost' + path, {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-xiaozhi-voice': tag },
              body: JSON.stringify({ op: 'probe' }),
            }),
          )
          assert.equal(result.status, 200)
          const data = await result.json()
          assert.ok(
            data.ok && data.version === '0.6.12' && data.channel === tag && data.revision === voiceRevision,
          )
        }
      }
      api.mcp.registerTool(tools, () => 'ok')
      if (client) assert.throws(() => client.mcp.registerTool(tools, () => 'duplicate'))
      for (const dispose of cleanup.reverse()) dispose()
      assert.throws(() => api.mcp.registerTool(tools, () => 'stale'))
      client?.mcp.registerTool(tools, () => 'now free')()
      life.abort()
    },
  )
}
