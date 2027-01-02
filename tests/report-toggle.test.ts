// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { DevicePort as BasePort } from '#core/device/port.ts'
import { taskReports } from '#core/reports/client.ts'
import { LocalReadout } from '#core/reports/readout.ts'
import { Narrator } from '../src/audio/narrator.ts'
import { officialControl, type CallView } from '../src/dsh/official-control.ts'
import type { EventEntry, SessionApi } from '../src/dsh/api.ts'
import { ProgressFeed } from '../src/dsh/progress.ts'
import type { CallEvents } from '../src/tasks/device/live-call.ts'
import { bindClient } from '../src/tasks/service.ts'
import { chooseReports, customReports, installReports, reportsMuted } from '../src/task-reports.ts'

const provider = 'dsh-xiaozhi-dive.receipts.v1'
const core = { taskReports }
type Client = Parameters<typeof bindClient>[0]
function replace(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { value, configurable: true })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous)
    else Reflect.deleteProperty(globalThis, name)
  })
}
function storage(t: TestContext) {
  const data = new Map<string, string>()
  replace(t, 'localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  })
  return data
}

test('a disabled receipt provider is inherited, then only the new preference is updated', (t) => {
  const data = storage(t)
  const previous = 'dsh-xiaozhi-skydive.receipts.v1'
  data.set(previous, 'off')
  const remove = installReports(core)
  t.after(remove)
  assert.equal(taskReports.mode(), 'off')
  assert.ok(chooseReports(core, 'client'))
  assert.equal(data.get(provider), 'client')
  assert.equal(data.get(previous), 'off')
  assert.equal(taskReports.mode(), 'client')
})

test('a temporary mute and a stale cleanup never opt the client back into reports', (t) => {
  const data = storage(t)
  const first = installReports(core)
  assert.equal(taskReports.mode(), 'client')
  assert.equal(data.size, 0)
  taskReports.enabled(false)
  const muted = installReports(core, false)
  first()
  assert.ok(reportsMuted(core))
  assert.ok(!chooseReports(core, 'custom'))
  const restore = installReports(core, true)
  muted()
  assert.ok(!reportsMuted(core))
  assert.ok(chooseReports(core, 'client'))
  assert.equal(taskReports.mode(), 'off')
  assert.ok(!customReports(core))
  restore()
  assert.equal(taskReports.mode(), 'off')
})

test('only an explicit project choice enables custom prompts, and mute preserves that choice', (t) => {
  const data = storage(t)
  const release = taskReports.use('custom')
  t.after(release)
  const remove = installReports(core)
  assert.ok(!customReports(core))
  assert.ok(chooseReports(core, 'custom'))
  assert.ok(customReports(core))
  const mute = installReports(core, false)
  remove()
  assert.equal(taskReports.mode(), 'off')
  assert.ok(!customReports(core))
  assert.equal(data.get(provider), 'custom')
  const restore = installReports(core)
  mute()
  assert.ok(customReports(core))
  assert.ok(chooseReports(core, 'off'))
  assert.equal(taskReports.mode(), 'off')
  restore()
  assert.equal(taskReports.mode(), 'custom')
  assert.ok(!customReports(core))
})

test('client reporting can be muted during a connected call without disconnecting or replaying', async (t) => {
  storage(t)
  const origin = 'http://localhost:12345/'
  const browser = {}
  replace(t, 'window', Object.assign(browser, { top: browser }))
  replace(t, 'location', new URL(origin))
  const operations: string[] = []
  const connects: boolean[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
    const req = new Request(new URL(path, origin), options)
    const { op, reports } = await req.json()
    operations.push(op)
    if (op === 'connect') {
      connects.push(!!reports)
      const format = { sampleRate: 24000, frameMs: 60 }
      const status = { type: 'state', phase: 'ready', message: 'OK', format }
      return Response.json({ ok: true, reports, status })
    }
    if (op === 'next')
      return new Promise((_, reject) =>
        req.signal.addEventListener('abort', () => reject(Error()), { once: true }),
      )
    return Response.json({ ok: true })
  })
  const life = new AbortController()
  const create = (version: string) =>
    bindClient(
      {
        version,
        revision: '0.6.0',
        taskReports,
        createPort: (emit: ConstructorParameters<typeof BasePort>[0]) => new BasePort(emit),
      } as Client,
      life.signal,
    )
  assert.throws(() => create('0.6.7'))
  assert.throws(() => create('0.6.13'))
  const connect = async (version: string) => {
    const port = create(version).createPort(() => {})
    t.after(() => port.disconnect())
    port.configureReports({ ready: () => false, playback: () => undefined, reading: () => {} })
    assert.ok((await port.connect({ kind: 'official' })).ok)
    return port
  }
  const port = await connect('0.6.8')
  assert.ok(port.clientReports)
  const unmute = installReports(core, false)
  t.after(unmute)
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.ok(!port.clientReports && !port.closed)
  assert.equal(operations.filter((op) => op === 'reportsOff').length, 1)
  assert.ok(!operations.includes('disconnect'))
  await port.disconnect()
  const muted = await connect('0.6.9')
  unmute()
  assert.ok(!muted.clientReports && !muted.closed)
  await muted.disconnect()
  const previous = await connect('0.6.10')
  assert.ok(previous.clientReports)
  await previous.disconnect()
  for (const version of ['0.6.11', '0.6.12']) {
    const current = await connect(version)
    assert.ok(current.clientReports)
    await current.disconnect()
  }
  assert.deepEqual(connects, [true, false, true, true, true])
})

test('通话只自动播放最新回执，插话及晚到的旧请求不补播也不消费未读队列', async (t) => {
  storage(t)
  taskReports.delivery('xiaozhi', 'official')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const reads: number[] = [],
    spoken: number[] = []
  let notify!: (serial: number) => void
  let resolve!: () => void
  const delayed = new Promise<void>((done) => (resolve = done))
  const api = bindClient(
    {
      version: '0.6.9',
      revision: '0.6.0',
      taskReports,
      createPort: () => ({
        reporting: true,
        configureReports(hooks: { serial(serial: number): void }) {
          notify = hooks.serial
        },
        async localReport(after: number) {
          reads.push(after)
          if (after === 3) await delayed
          return { serial: after + 1, text: '本轮已完成。' }
        },
        async notifyReceipt(serial: number) {
          spoken.push(serial)
          return true
        },
        disconnect: async () => {},
      }),
    } as unknown as Client,
    new AbortController().signal,
  )
  const port = api.createPort(() => {})
  Object.defineProperty(port, 'canReport', { get: () => true })
  const player = {} as NonNullable<ReturnType<Parameters<typeof port.configureReports>[0]['playback']>>
  port.configureReports({ ready: () => true, playback: () => player, reading: () => {} })
  const tick = async () => {
    t.mock.timers.tick(800)
    await new Promise<void>((done) => setImmediate(done))
  }
  notify(1)
  notify(2)
  notify(3)
  notify(2)
  await tick()
  assert.deepEqual(reads, [2])
  assert.deepEqual(spoken, [3])
  notify(4)
  await tick()
  notify(5)
  resolve()
  await tick()
  assert.deepEqual(spoken, [3, 5])
  notify(6)
  port.cancelReport()
  await tick()
  notify(7)
  await tick()
  assert.deepEqual(reads, [2, 3, 4, 6])
  assert.deepEqual(spoken, [3, 5, 7])
  await port.disconnect()
})

test('muting the injected service cancels queued local readouts across plugin bundles', async (t) => {
  storage(t)
  type Mode = ReturnType<typeof taskReports.mode>
  let mode: Mode = 'client'
  const watchers = new Set<(mode: Mode) => void>()
  const change = (value: Mode) => {
    mode = value
    for (const watch of watchers) watch(mode)
  }
  const injected: typeof taskReports = {
    ...taskReports,
    mode: () => mode,
    subscribe(watch) {
      watchers.add(watch)
      return () => watchers.delete(watch)
    },
    use(value) {
      const previous = mode
      change(value)
      return () => change(previous)
    },
  }
  const cancel = t.mock.method(LocalReadout.prototype, 'cancel')
  const pending = t.mock.method(LocalReadout.prototype, 'pending', () => {})
  let notify: ((serial: number) => void) | undefined
  const api = bindClient(
    {
      version: '0.6.9',
      revision: '0.6.0',
      taskReports: injected,
      createPort: () => ({
        reporting: true,
        configureReports(hooks: { serial(serial: number): void }) {
          notify = hooks.serial
        },
        disconnect: async () => {},
      }),
    } as unknown as Client,
    new AbortController().signal,
  )
  const port = api.createPort(() => {})
  port.configureReports({ ready: () => false, playback: () => undefined, reading: () => {} })
  notify?.(1)
  const unmute = installReports(api, false)
  assert.equal(taskReports.mode(), 'client')
  assert.equal(cancel.mock.calls[0]?.arguments[0], true)
  notify?.(2)
  assert.equal(pending.mock.callCount(), 1)
  await port.disconnect()
  assert.equal(watchers.size, 0)
  unmute()
})

test('a live composer shows progress, mutes custom prompts and still answers direct MCP queries', async (t) => {
  t.after(() => control.close())
  storage(t)
  replace(t, 'window', { setTimeout, clearTimeout })
  replace(t, 'document', { hidden: false })
  const sessionId = 'bear'
  let events!: CallEvents
  let observe!: (state: { active: boolean; wake: string; wakeReply: string }) => void
  const readings: string[] = []
  t.mock.method(Narrator.prototype, 'speak', async ({ text }: { text: string }) => {
    readings.push(text)
  })
  let view: CallView | undefined
  const entries: EventEntry[] = []
  let emit = () => {}
  const append = (type: string, data: unknown) => {
    entries.push({ type: 'event', event: { seq: entries.length, type, data } })
    emit()
  }
  const content = (text: string) => [{ type: 'text', text }]
  const progress = (text: string) => append('assistant/message', { message: { content: content(text) } })
  const binding = {
    sessionId,
    session: {
      sessionId,
      getSnapshot: () => ({ sessionId, running: true }),
      subscribe: () => () => {},
    },
    eventSource: {
      getSnapshot: () => ({ entries }),
      subscribe(fn: () => void) {
        emit = fn
        return () => {
          emit = () => {}
        }
      },
    },
  }
  const ctx = {
    uiWorkspace: { openSession() {} },
    sessions: { create() {}, retain: () => ({ ready: Promise.resolve(binding), release() {} }) },
    workspaces: { list: { getSnapshot: () => ({ items: [] }) } },
    remote: {
      session: { state: async () => ({ ok: true, value: { running: true, queue: [], pendingInput: [] } }) },
    },
  } as unknown as SessionApi
  const client = {
    taskReports,
    observe(fn: typeof observe) {
      observe = fn
    },
    speech: async () => ({}),
    callCurrent(api: CallEvents) {
      events = api
      return {
        reports: true,
        canReport: true,
        start: () => api.state('ready'),
        close() {},
        holdForReading: () => async () => {},
      }
    },
  } as unknown as Parameters<typeof officialControl>[0]
  const offer = t.mock.method(ProgressFeed.prototype, 'offer')
  const reset = t.mock.method(ProgressFeed.prototype, 'reset')
  const control = officialControl(
    client,
    ctx,
    sessionId,
    () => true,
    (next) => {
      view = next
    },
    (message) => assert.fail(message),
  )
  const restore = installReports(core)
  t.after(restore)
  await control.toggle()
  append('turn/start', {})
  append('user/message', { source: { kind: 'user' }, content: content('画一只小熊') })
  progress('小熊的轮廓已经画好。')
  assert.match(view!.task, /小熊的轮廓/)
  assert.equal(offer.mock.callCount(), 0)
  assert.ok(chooseReports(core, 'custom'))
  progress('小熊换上了蓝色的外套。')
  assert.equal(offer.mock.callCount(), 1)
  const before = reset.mock.callCount()
  const unmute = installReports(core, false)
  t.after(unmute)
  assert.ok(reset.mock.callCount() > before)
  progress('小熊系上了围巾。')
  assert.equal(offer.mock.callCount(), 1)
  assert.ok(control.active)
  events.begin()
  events.state('waiting')
  const question = '进度如何'
  const result = await events.report(
    { name: 'dsh_status', value: '' },
    question,
    await events.heard(question),
  )
  assert.ok(typeof result === 'object')
  assert.match(result.summary, /围巾/)
  events.shared?.(true)
  events.audible?.()
  events.state('ready')
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(readings.length, 0)

  events.begin()
  events.state('waiting')
  await events.heard(question)
  events.shared?.(true)
  observe({ active: true, wake: 'open', wakeReply: 'playing' })
  events.state('ready')
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(readings.length, 0)
  observe({ active: true, wake: 'open', wakeReply: 'voiced' })
  events.state('ready')
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.deepEqual(readings, [result.summary])
})
