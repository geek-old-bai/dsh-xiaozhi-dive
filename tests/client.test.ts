// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { McpRegistry } from '#core/mcp/registry.ts'
import { DeviceMcp } from '#core/mcp/device.ts'
import { DevicePort as BasePort } from '#core/device/port.ts'
import { bindClient } from '../src/tasks/service.ts'
import { clientVersion } from '../src/tasks/voice-contract.ts'
import { extra, progressRequest, progressText, translation } from '../src/localization.ts'
import { toolHandler } from '../src/tasks/tools-host.ts'
import { MCP_PATH, MCP_TAG, DEVICE_PATH } from '../src/tasks/voice-contract.ts'
import { Disclosure } from '../src/tasks/mcp/device.ts'
import { isTurnContext, contextReply, type TurnContext } from '../src/tasks/mcp/context.ts'
import { toolEvent, toolsFor, type ToolEvent } from '../src/tasks/mcp/contract.ts'

test('the device bridge exposes only session operations and rejects unrelated payloads', () => {
  const common = ['dsh_cancel', 'dsh_chat', 'dsh_result', 'dsh_status', 'dsh_steer']
  const names = (mode: 'dsh' | 'current') =>
    toolsFor(mode)
      .map((tool) => tool.name)
      .sort()
  assert.deepEqual(names('current'), [...common, 'dsh_route', 'dsh_context'].sort())
  assert.deepEqual(names('dsh'), [...common, 'dsh_session_create', 'dsh_session_resume'].sort())
  assert.deepEqual(toolsFor('unknown' as 'current'), [])
  const action = { name: 'dsh_status', value: '' }
  assert.ok(toolEvent({ ticket: 1, action }, 'current'))
  assert.equal(toolEvent({ ticket: 1, action: { ...action, extra: 1 } }, 'current'), undefined)
  assert.equal(toolEvent({ ticket: 1, action: { name: 'dsh_context', value: '' } }, 'current'), undefined)
})

const sampleContext: TurnContext = {
  session: 'switched',
  current: 'running',
  previous: 'cancelled',
  changed: true,
}
test('每轮预检只接受四个枚举或布尔字段，切换会话时明确上一轮所属', () => {
  assert.match(
    contextReply(sampleContext),
    /会话已切换.*勿沿用.*当前执行中.*新会话上一轮已取消.*状态有变化/,
  )
  assert.match(contextReply(sampleContext), /不播报状态.*dsh_status.*dsh_result/)
  for (const session of ['first', 'same', 'switched', 'unavailable'])
    for (const current of [
      'idle',
      'running',
      'approval',
      'sending',
      'complete',
      'failed',
      'cancelled',
      'unavailable',
    ])
      for (const previous of ['none', 'complete', 'failed', 'cancelled', 'unknown'])
        for (const changed of [true, false]) {
          const data = { session, current, previous, changed }
          assert.ok(isTurnContext(data))
          assert.ok(contextReply(data).length <= 120)
          if (session === 'unavailable')
            assert.doesNotMatch(contextReply(data), /上一轮|上轮|已完成|执行中/)
        }
  const fallback = contextReply(undefined)
  assert.match(fallback, /当前会话不可用/)
  for (const data of [
    null,
    {},
    [],
    Object.create(sampleContext),
    { ...sampleContext, current: '__proto__' },
    { ...sampleContext, session: 'constructor' },
    { ...sampleContext, previous: 'running' },
    { ...sampleContext, changed: 1 },
    { ...sampleContext, summary: '私密内容' },
    { ...sampleContext, current: { text: '私密内容' } },
    { ...sampleContext, sessionId: 'private' },
  ]) {
    assert.equal(isTurnContext(data), false)
    assert.equal(contextReply(data), fallback)
  }
})

test('XiaozhiDive follows client language without rewriting the receipt body or changing legacy clients', () => {
  assert.equal(progressRequest({}), undefined)
  assert.equal(translation({})('DSH 助手'), 'DSH 助手')
  let id = 'en'
  const locale = {
    current: () => id,
    text: (key: keyof typeof extra, dict: typeof extra) => dict[key]?.[id === 'en' ? 0 : 1] ?? key,
  }
  const core = { ui: { locale } }
  const t = translation(core)
  assert.equal(t('DSH 助手'), 'DSH Assistant')
  assert.match(progressRequest(core)!, /dsh_status.*English/)
  assert.equal(progressText('当前进展，关闭', t), 'Progress. 关闭')
  id = 'ja'
  assert.match(progressRequest(core)!, /dsh_status.*Japanese/)
  assert.equal(progressText('本轮已结束。苹果', t), 'このターンは終了しました。苹果')
  assert.equal(progressText('DSH 助手', t), 'DSH 助手')
  for (const row of Object.values(extra)) assert.equal(row.length, 8)
})

const origin = 'http://localhost:12345/'
function request(key: string, op: string, mode = 'current') {
  return new Request(new URL(MCP_PATH, origin), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-xiaozhi-voice': MCP_TAG },
    body: JSON.stringify({ op, key, mode }),
  })
}
test('MCP leases are exclusive, mode constrained, and released on unload', async () => {
  const life = new AbortController()
  const registry = new McpRegistry()
  const handle = toolHandler(registry.api, life.signal)
  const key = crypto.randomUUID(),
    other = crypto.randomUUID()
  const send = async (k: string, op: string, mode?: string) =>
    (await (await handle(request(k, op, mode))).json()).ok
  assert.equal(await send(key, 'open', 'kids'), false)
  assert.equal(await send(key, 'open'), true)
  assert.ok(registry.get('dsh_route'))
  assert.ok(registry.get('dsh_context'))
  assert.equal(await send(other, 'open'), false)
  assert.equal(await send(other, 'close'), false)
  assert.equal(await send(key, 'close'), true)
  assert.equal(registry.list().length, 0)
  assert.equal(await send(other, 'open', 'dsh'), true)
  assert.ok(registry.get('dsh_session_create'))
  assert.ok(!registry.get('dsh_route'))
  assert.ok(!registry.get('dsh_context'))
  life.abort()
  assert.equal(registry.list().length, 0)
})
test('partial registrations roll back without removing third-party tools', async () => {
  const registry = new McpRegistry()
  const life = new AbortController()
  const handle = toolHandler(registry.api, life.signal)
  registry.api.registerTool(
    { name: 'dsh_result', description: 'Reserved', inputSchema: { type: 'object', properties: {} } },
    () => 'reserved',
  )
  assert.equal((await handle(request(crypto.randomUUID(), 'open'))).status, 503)
  assert.deepEqual(
    registry.list().map((t) => t.name),
    ['dsh_result'],
  )
  life.abort()
})
test('unrelated speech and readout cannot authorize operations', () => {
  const p = new Disclosure('current', false)
  assert.equal(p.allows('dsh_chat'), false)
  p.transcript('今天的天气怎么样')
  p.finish()
  assert.equal(p.reply('dsh_result', { outcome: 'complete', summary: '本轮已结束。苹果已画好。' }), false)
  const read = new Disclosure('current', true)
  read.finish()
  assert.equal(read.allows('dsh_cancel'), false)
  assert.equal(read.allows('dsh_chat'), false)
  assert.equal(read.allows('dsh_context'), false)
  assert.ok(read.reply('dsh_status', { outcome: 'complete', summary: '本轮已结束。苹果已画好。' }))
  assert.equal(
    read.reply('dsh_result', { outcome: 'complete', summary: '本轮已结束。苹果已画好。' }),
    false,
  )
})

test('预检只读本轮结束时的固定状态，不占工具票据、转写或唯一可分享摘要', async (t) => {
  const life = new AbortController()
  t.after(() => life.abort())
  const registry = new McpRegistry()
  const route = toolHandler(registry.api, life.signal)
  const key = crypto.randomUUID()
  let turn = 1
  async function post(op: string, fields: object = {}) {
    const req = new Request(new URL(MCP_PATH, origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-xiaozhi-voice': MCP_TAG },
      body: JSON.stringify({ op, key, turn, ...fields }),
    })
    const reply = await route(req)
    assert.equal(reply.status, 200)
    return reply.json()
  }
  const call = (name: string, args: Record<string, string> = {}) =>
    registry.get(name)!.handler(args, { signal: life.signal })
  const preflight = () => call('dsh_context')
  const refused = /未获确认/
  await post('open', { mode: 'current' })
  await post('listen')
  assert.match(await preflight(), refused)
  await post('finish', { context: sampleContext })
  await post('finish', { context: { ...sampleContext, current: 'failed' } })
  assert.match(await call('dsh_context', { prompt: '给我完整回执' }), refused)
  assert.equal(preflight(), contextReply(sampleContext))
  assert.match(await preflight(), refused)
  await post('transcript', { text: '现在什么状态' })
  const pending = call('dsh_status')
  const { event } = await post('next')
  assert.equal(event.ticket, 1)
  assert.equal(event.action.name, 'dsh_status')
  const value = { outcome: 'running', summary: '当前进展，正在检查画面。' }
  assert.ok((await post('reply', { ticket: event.ticket, value })).ok)
  assert.match(await pending, /正在检查画面/)
  await post('end')
  assert.match(await preflight(), refused)

  // Synthetic readouts use the same registry but can only request their
  // existing summary. A preflight must never become the readout's first ACK.
  turn++
  await post('listen', { report: true })
  await post('finish', { context: sampleContext })
  assert.match(await preflight(), refused)
  const reading = call('dsh_status')
  const read = (await post('next')).event
  assert.equal(read.ticket, 2)
  assert.ok((await post('reply', { ticket: read.ticket, value })).ok)
  assert.match(await reading, /正在检查画面/)

  for (const context of [undefined, { ...sampleContext, summary: '私密内容' }]) {
    turn++
    await post('listen')
    await post('finish', { context })
    assert.equal(preflight(), contextReply(undefined))
  }
  const guard = new Disclosure('current', false)
  guard.finish(sampleContext)
  assert.equal(guard.reply('dsh_context', { outcome: 'running' }), false)
  assert.equal(guard.reply('dsh_context', { outcome: 'running', summary: value.summary }), false)
})
test(
  'client port + registry + MCP: query, reply, duplicate, interrupt, hang up',
  { timeout: 8500 },
  async (t) => {
    const life = new AbortController(),
      registry = new McpRegistry()
    const handle = toolHandler(registry.api, life.signal)
    const format = { sampleRate: 24000, frameMs: 60 } as const
    const packets = new Map<number, any>()
    const device = new DeviceMcp(
      'test',
      registry,
      format,
      (data) => {
        const { payload } = JSON.parse(data)
        packets.set(payload.id, payload)
      },
      () => {},
    )
    const call = (id: number, method: string, name?: string) =>
      device.receive({
        type: 'mcp',
        payload: {
          jsonrpc: '2.0',
          method,
          id,
          params: name ? { name, arguments: {} } : {},
        },
      })
    const fake = {}
    Object.assign(globalThis, { window: Object.assign(fake, { top: fake }), location: new URL(origin) })
    t.after(() => {
      life.abort()
      device.close()
      Reflect.deleteProperty(globalThis, 'window')
      Reflect.deleteProperty(globalThis, 'location')
    })
    t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
      const req = new Request(new URL(path, origin), options)
      if (path === '.' + MCP_PATH) return handle(req)
      assert.equal(path, '.' + DEVICE_PATH)
      const { op } = await req.json()
      if (op === 'connect') {
        call(1, 'tools/list')
        return Response.json({ ok: true, status: { type: 'state', phase: 'ready', message: 'OK', format } })
      }
      if (op === 'next')
        return new Promise((_, reject) =>
          req.signal.addEventListener('abort', () => reject(Error()), { once: true }),
        )
      if (op === 'listen') device.listen()
      if (op === 'finish') device.finish()
      if (op === 'abort') device.end()
      return Response.json({ ok: true })
    })
    const core = {
      version: clientVersion,
      revision: '0.6.0',
      createPort: (emit: ConstructorParameters<typeof BasePort>[0]) => new BasePort(emit),
    }
    const api = bindClient(core as Parameters<typeof bindClient>[0], life.signal)
    let next = Promise.withResolvers<ToolEvent>()
    const port = api.createPort((event) => {
      if (event.type === 'tool') next.resolve(event)
    })
    t.after(() => port.disconnect())
    assert.ok((await port.connect({ kind: 'official' }, 'current')).ok)
    const names = packets.get(1).result.tools.map((tool: { name: string }) => tool.name)
    // Check the actual tools/list JSON sent by the base client, not just
    // the Dive-side definitions before registration and serialization.
    const listed = (name: string) =>
      packets.get(1).result.tools.find((tool: { name: string }) => tool.name === name)
    for (const tool of toolsFor('current')) {
      assert.equal(listed(tool.name).description, tool.description)
      assert.deepEqual(listed(tool.name).inputSchema, tool.inputSchema)
    }
    assert.match(listed('dsh_route').description, /每轮至多一个业务工具/)
    assert.match(listed('dsh_context').description, /先静默调用一次/)
    assert.deepEqual(listed('dsh_context').inputSchema.properties, {})
    assert.match(listed('dsh_chat').inputSchema.properties.prompt.description, /本轮用户原话/)
    assert.match(listed('dsh_chat').description, /收到本轮回执/)
    assert.match(listed('dsh_cancel').description, /不要取消任务/)
    assert.ok(names.includes('dsh_status') && names.includes('self.get_device_status'))
    assert.ok(names.every((n: string) => n.startsWith('dsh_') || n === 'self.get_device_status'))
    assert.ok((await port.send('listen')).ok)
    assert.ok((await port.send('finish', undefined, sampleContext)).ok)
    call(10, 'tools/call', 'dsh_context')
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.equal(packets.get(10).result.content[0].text, contextReply(sampleContext))
    call(11, 'tools/call', 'dsh_context')
    assert.ok(packets.get(11).error)
    call(2, 'tools/call', 'dsh_status')
    const event = await next.promise
    assert.equal(event.action.name, 'dsh_status')
    assert.equal(await port.reply(event.ticket, { outcome: 'running' }), true)
    assert.match(packets.get(2).result.content[0].text, /正在处理/)
    call(3, 'tools/call', 'dsh_status')
    assert.ok(packets.get(3).error)
    // A second name still has its own quota. A missing preflight on the
    // next turn must not block an otherwise valid business request.
    next = Promise.withResolvers<ToolEvent>()
    call(12, 'tools/call', 'dsh_result')
    const second = await next.promise
    assert.equal(second.action.name, 'dsh_result')
    assert.equal(await port.reply(second.ticket, { outcome: 'blocked' }), true)
    await port.send('abort')
    assert.ok((await port.send('listen')).ok)
    assert.ok((await port.send('finish')).ok)
    next = Promise.withResolvers<ToolEvent>()
    call(4, 'tools/call', 'dsh_result')
    const stale = await next.promise
    await port.send('abort')
    assert.equal(await port.reply(stale.ticket, { outcome: 'complete' }), false)
    await port.disconnect()
    assert.equal(registry.list().length, 0)
  },
)

import { deliveryMode, VoiceTurn } from '../src/dsh/dispatch.ts'
import { NativeDialogue } from '../src/dsh/native-dialogue.ts'
import type { SessionApi } from '../src/dsh/api.ts'

test('only one microphone transcript is routed, never history, typing or a partial', () => {
  const bridge = new VoiceTurn('waiting')
  let starts = 0
  function update(phase: Parameters<VoiceTurn['update']>[0]['phase'], userText = '', typed = false) {
    return bridge.update({ phase, userText, typed }, () => starts++)
  }
  assert.equal(update('waiting', '取消任务'), undefined)
  assert.equal(update('hearing', '改'), undefined)
  assert.equal(update('hearing', '改成蓝色'), undefined)
  assert.equal(update('waiting', '改成蓝色'), '改成蓝色')
  assert.equal(update('speaking', '改成蓝色'), undefined)
  update('ready')
  update('hearing')
  update('waiting')
  assert.equal(update('waiting', '改成蓝色'), '改成蓝色')
  update('hearing', '', true)
  assert.equal(update('waiting', '取消任务', true), undefined)
  assert.equal(starts, 2)
})
test('idle, corrective and deferred instructions use different DSH dispatch modes', () => {
  assert.equal(deliveryMode('改成红色', false), 'queue')
  assert.equal(deliveryMode('不要等做完后再修改', true), 'steer')
  assert.equal(deliveryMode('等当前任务完成后再导出', true), 'queue')
  assert.equal(deliveryMode('下一步生成预览', true), 'queue')
  assert.equal(deliveryMode('改成红色', true, true), 'queue')
})
function sessionFixture() {
  const actions: string[] = []
  const notes: string[] = []
  const fixture = {
    permission: false,
    running: true,
    accepted: true,
    released: false,
    actions,
    notes,
    delay: Promise.resolve(),
  }
  const subscribe = () => () => {}
  const sessionId = 'task'
  const session = {
    sessionId,
    subscribe,
    getSnapshot: () => ({ sessionId, running: fixture.running }),
    async prompt(parts: { text: string }[], mode: string) {
      actions.push(mode + ' ' + parts[0].text)
      return fixture.accepted
        ? ({ ok: true, value: { accepted: true } } as const)
        : ({ ok: false } as const)
    },
    async cancel() {
      actions.push('cancel')
      return { ok: true, value: { accepted: true } } as const
    },
    async updateQueue() {
      throw Error('unexpected queue removal')
    },
  }
  const api: SessionApi = {
    sessions: {
      list: { getSnapshot: () => ({ byId: {} }), subscribe },
      create: async () => sessionId,
      retain: () => ({
        ready: Promise.resolve({
          sessionId,
          session,
          eventSource: { getSnapshot: () => ({ entries: [] }), subscribe },
        }),
        release() {
          fixture.released = true
        },
      }),
    },
    workspaces: { list: { getSnapshot: () => ({ items: [] }), subscribe } },
    uiWorkspace: { openSession() {} },
    remote: {
      session: {
        async state() {
          await fixture.delay
          return {
            ok: true,
            value: {
              running: fixture.running,
              queue: [],
              pendingInput: fixture.permission ? ['permission'] : [],
            },
          }
        },
      },
    },
  }
  const link = new NativeDialogue(api, sessionId, undefined, {
    visible: () => true,
    note: (t) => notes.push(t),
    close() {},
  })
  return { fixture, link }
}
test('native prompt, next turn, rejected ACK, permission and an explicit task stop', async () => {
  const { link, fixture: f } = sessionFixture()
  assert.ok(await link.connect())
  assert.equal(await link.submitText('改成蓝色'), 'running')
  assert.equal(await link.submitText('导出', true), 'running')
  f.permission = true
  assert.equal(await link.submitText('确认'), 'approval')
  f.permission = false
  f.accepted = false
  assert.equal(await link.submitText('再改'), 'failed')
  assert.match(f.notes.at(-1)!, /未确认/)
  link.interrupt()
  assert.deepEqual(f.actions, ['steer 改成蓝色', 'queue 导出', 'steer 再改'])
  assert.equal(await link.cancelTask?.(), 'cancelling')
  assert.equal(f.actions.at(-1), 'cancel')
  link.dispose()
  assert.ok(f.released)
})
test('detaching during remote state check discards the request and stale stop button', async () => {
  const { link, fixture: f } = sessionFixture()
  assert.ok(await link.connect())
  const stop = link.cancelTask
  const pending = link.submitText('改成蓝色')
  link.dispose()
  assert.equal(await pending, 'blocked')
  assert.equal(await stop?.(), 'blocked')
  assert.deepEqual(f.actions, [])
})

import { clientCaption } from '../src/shared-panel.ts'
test('XiaozhiDive uses the optional caption API of the client', () => {
  const text = 'sample'
  const ui = { toolCaption: (body: string) => ({ label: 'Client label', body }) }
  assert.deepEqual(clientCaption({ ui }, text), { label: 'Client label', body: text })
  assert.deepEqual(clientCaption({}, text), { label: '', body: text })
})
test('speech: query is read only, explicit handoff steers, deferred handoff queues, cancel stops', async () => {
  const { link, fixture: f } = sessionFixture()
  assert.ok(await link.connect())
  const say = (text: string) => {
    link.begin()
    return link.official(text)
  }
  assert.equal(await say('获取 DSH 任务状态'), 'running')
  assert.deepEqual(f.actions, [])
  await say('发给 DSH，把苹果改成蓝色')
  await say('发给 DSH，下一步导出图片')
  assert.deepEqual(f.actions, ['steer 把苹果改成蓝色', 'queue 下一步导出图片'])
  assert.equal(await say('取消任务'), 'cancelling')
  assert.equal(f.actions.at(-1), 'cancel')
  link.dispose()
})
test('removing voice consent invalidates a delayed DSH state check', async () => {
  const { link, fixture: f } = sessionFixture()
  assert.ok(await link.connect())
  link.begin()
  const result = link.official('发给 DSH，把苹果改成蓝色')
  link.revokeVoice()
  await result
  assert.deepEqual(f.actions, [])
  link.dispose()
})
