// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { installClientSource } from '../src/client-source.ts'

type Scope = { release?: () => Promise<void>; xiaozhiClient?: string }

// Simulate delayed child activation, scope-owned disposers and readiness events.
function fixture(initial?: string) {
  const controller = new AbortController()
  let client = initial
  let listener: (key: string, stale?: string) => void | Promise<void>
  let started: Promise<void>
  let hold: Promise<void> | undefined
  let mounted: string | undefined
  const changes: string[] = []
  const dependencies: string[][] = []
  const host = {
    fiber: { signal: controller.signal, task: (run: () => Promise<void>) => run() },
    get: (key: string) => (key === 'xiaozhiClient' ? client : undefined),
    on(event: string, callback: typeof listener) {
      assert.equal(event, 'internal/service')
      listener = callback
    },
    inject(keys: string[], apply: (scope: Scope) => Promise<void>) {
      dependencies.push(keys)
      const scope: Scope = keys.includes('xiaozhiClient') ? { xiaozhiClient: client } : {}
      const ready = Promise.resolve().then(() => apply(scope))
      started = ready
      return {
        async dispose() {
          await ready
          await scope.release?.()
        },
      }
    },
  }
  installClientSource<string, Scope>(host as Scope, (external, scope) => {
    assert.notEqual(scope, host)
    assert.equal(mounted, undefined, 'old activation must finish cleanup before remount')
    mounted = external ?? 'embedded'
    changes.push('+' + mounted)
    scope.release = async () => {
      await hold
      changes.push('-' + mounted)
      mounted = undefined
    }
  })
  return {
    changes,
    dependencies,
    wait: () => started,
    abort: () => controller.abort(),
    pauseRelease: (promise: Promise<void>) => {
      hold = promise
    },
    unrelated: () => listener('other'),
    change(next?: string) {
      const old = client
      client = next
      return listener('xiaozhiClient', old)
    },
  }
}

test('a ready client wins immediately and unrelated service refreshes leave it in place', async () => {
  const f = fixture('client')
  await f.wait()
  await f.unrelated()
  await f.change('client')
  assert.deepEqual(f.dependencies, [['xiaozhiClient']])
  assert.deepEqual(f.changes, ['+client'])
})

test('concurrent sibling startup skips the provisional embedded activation', async () => {
  const f = fixture()
  await f.change('client')
  await f.wait()
  assert.deepEqual(f.changes, ['+client'])
})

test('standalone, late installation, removal with stale payload and installation again', async () => {
  const f = fixture()
  await f.wait()
  for (const client of ['first', undefined, 'second']) {
    await f.change(client)
    await f.wait()
  }
  assert.deepEqual(f.dependencies, [[], ['xiaozhiClient'], [], ['xiaozhiClient']])
  assert.deepEqual(f.changes, [
    '+embedded',
    '-embedded',
    '+first',
    '-first',
    '+embedded',
    '-embedded',
    '+second',
  ])
})

test('only the latest ready client mounts after asynchronous cleanup', async () => {
  const f = fixture()
  await f.wait()
  const gate = Promise.withResolvers<void>()
  f.pauseRelease(gate.promise)
  const switchSource = f.change('old')
  await f.change(undefined)
  await f.change('new')
  assert.deepEqual(f.changes, ['+embedded'])
  gate.resolve()
  await switchSource
  await f.wait()
  assert.deepEqual(f.changes, ['+embedded', '-embedded', '+new'])
})

test('parent unload prevents both a pending fallback and a remount during cleanup', async () => {
  const pending = fixture()
  pending.abort()
  await pending.wait()
  assert.deepEqual(pending.changes, [])

  const f = fixture('client')
  await f.wait()
  const gate = Promise.withResolvers<void>()
  f.pauseRelease(gate.promise)
  const switching = f.change(undefined)
  f.abort()
  gate.resolve()
  await switching
  await f.change('new')
  assert.deepEqual(f.dependencies, [['xiaozhiClient']])
  assert.deepEqual(f.changes, ['+client', '-client'])
})
