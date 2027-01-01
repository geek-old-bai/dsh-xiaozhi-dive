// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import type { EventEntry } from '../src/dsh/api.ts'
import { VisionFlow, type Services } from '../src/dsh/vision-host.ts'
import { observationWindowMs, requestId, visionSummary } from '../src/dsh/vision-context.ts'

const command = '请在画图窗口画一条横线'
const user = (text: string) => ({
  source: { kind: 'user', rpcId: requestId(text) },
  content: [{ type: 'text', text }],
})
const shot = (id: string, pin = 'paint-1') => ({
  isError: false,
  content: [
    { type: 'text', text: 'XZPHOTO_ok_' + pin + '_END' },
    {
      type: 'image',
      attachment: { attachmentId: id, width: 100, height: 100, mediaType: 'image/png', bytes: 100 },
    },
  ],
})

function fixture(frames: unknown[]) {
  const selection = { provider: 'local', model: 'mock' }
  const agent = {
    id: 'a',
    session: { id: 'a' },
    inbox: { nextStep: [] as { id: string }[] },
    model: { current: () => ({ ...selection }) },
  }
  const flow = new VisionFlow()
  const { signal } = new AbortController()
  const captures: { code: string; signal: AbortSignal }[] = []
  const services: Services = {
    agents: { get: () => agent },
    llm: {
      async resolveModelInfo() {
        return { inputModalities: ['image'] }
      },
    },
    tools: {
      async execute(input) {
        const call = input.calls[0]
        captures.push({ code: JSON.parse(call.arguments).code, signal: input.signal })
        return { results: [{ callId: call.id, result: await frames.shift() }] }
      },
    },
  }
  const ask = (step: number, ...messages: ReturnType<typeof user>[]) =>
    flow.accept(services, { agent, turn: 1, step, messages, signal }, signal)
  const initial = user(command)
  const start = () => ask(1, initial)
  const draw = {
    agent,
    name: 'cua_run_code',
    callId: 'action',
    arguments: { code: 'await win.drag([1,2],[50,2])' },
  }
  const apply = (isError = false) => {
    assert.equal(flow.guard(draw), undefined)
    assert.equal(flow.preflight(draw), undefined)
    flow.after(draw, { isError })
  }
  return { flow, selection, agent, ask, start, apply, draw, captures, initial }
}

test('同一窗口未刷新时只重试一次观察，不重做操作，回执对应实际落笔和更新后的画面', async () => {
  const f = fixture([shot('plain'), shot('plain'), shot('blue')])
  const first = await f.start()
  assert.equal(first?.source?.phase, 'before')
  f.apply()
  assert.equal(f.flow.guard({ ...f.draw, callId: 'repeat' })?.kind, 'deny')
  const review = await f.ask(2)
  assert.equal(review?.source?.phase, 'after')
  assert.equal(f.captures.length, 3)
  for (const { code } of f.captures.slice(1)) {
    assert.match(code, /"pin":"paint-1"/u)
    assert.match(code, /getScreenshot\(/u)
    assert.doesNotMatch(code, /\.(?:drag|type|click|pressKey)\(/u)
  }
  assert.equal(f.flow.guard(f.draw)?.kind, 'deny')
  const rows: EventEntry[] = []
  const add = (type: string, data: unknown) =>
    rows.push({ type: 'event', event: { seq: rows.length + 1, type, data } })
  add('turn/start', {})
  add('user/message', f.initial)
  add('user/message', first)
  add('tool/call', { name: f.draw.name, callId: 'action' })
  add('tool/result', { message: { toolCallId: 'action', isError: false, content: [] } })
  add('user/message', review)
  const summary = (events = rows) => visionSummary(events, '敏感的窗口名称\n视觉结论：符合', true)
  assert.equal(summary(), '已复核操作后的画面。画面符合要求。')
  for (const index of [1, 2, 3, 4])
    assert.doesNotMatch(summary(rows.filter((_, i) => i !== index))!, /符合/)
  const other = structuredClone(rows)
  other[1].event.data = user(command)
  assert.doesNotMatch(summary(other)!, /符合/)
  add('tool/call', { name: 'cua_run_code', callId: 'later' })
  assert.doesNotMatch(summary()!, /符合/)
})

test('同一张观察图等待授权时，第二次操作不能抢先执行', async () => {
  const f = fixture([shot('a'), shot('b')])
  await f.start()
  assert.equal(f.flow.guard(f.draw), undefined)
  const duplicate = { ...f.draw, callId: 'second' }
  assert.equal(f.flow.guard(duplicate)?.kind, 'deny')
  f.flow.after(duplicate, { isError: true })
  assert.equal(f.flow.preflight(f.draw), undefined)
  f.flow.after(f.draw, { isError: false })
  assert.equal((await f.ask(2))?.source?.phase, 'after')
  assert.equal(f.captures.length, 2)
})

test('重复旧图、转到其他窗口或未授权时，不能声称已经完成', async () => {
  for (const [expected, frames] of [
    ['unchanged', [shot('a'), shot('a')]],
    ['changed', [shot('b', 'other-2')]],
    ['denied', [{ isError: true, content: [], error: { code: 'APP_ACCESS_DENIED' } }]],
    ['timeout', [{ isError: true, content: [], error: { info: { code: 'APP_ACCESS_TIMED_OUT' } } }]],
  ] as const) {
    const f = fixture([shot('a'), ...frames])
    await f.start()
    f.apply()
    const result = await f.ask(2)
    assert.equal(result?.source?.phase, expected)
    assert.equal(f.captures.length, 1 + frames.length)
    assert.equal(await f.ask(3), undefined)
    assert.equal(f.flow.guard(f.draw)?.kind, 'deny')
  }
  const f = fixture([shot('a')])
  await f.start()
  f.apply(true)
  assert.equal((await f.ask(2))?.source?.phase, 'unconfirmed')
  assert.equal(f.captures.length, 1)
})

test('更换目标使待审批操作失效，旧工具结果不能触发新任务的复核', async () => {
  const f = fixture([shot('plain'), shot('new')])
  await f.start()
  assert.equal(f.flow.guard(f.draw), undefined)
  assert.equal((await f.ask(2, user(command)))?.source?.phase, 'before')
  assert.ok(f.flow.preflight(f.draw))
  f.flow.after(f.draw, { isError: false })
  assert.equal(await f.ask(3), undefined)
  assert.equal(f.captures.length, 2)
  f.selection.model = 'another'
  assert.equal(f.flow.guard({ ...f.draw })?.kind, 'deny')
})

test('DSH 正在等授权时，排队不影响当前操作，插入纠偏则立即让旧操作失效', async () => {
  const f = fixture([shot('plain')])
  await f.start()
  assert.equal(f.flow.guard(f.draw), undefined)
  f.flow.steer(f.agent, { id: 'next', ...user('完成后再导出') })
  assert.equal(f.flow.preflight(f.draw), undefined)
  f.agent.inbox.nextStep.push({ id: 'now' })
  f.flow.steer(f.agent, { id: 'now', ...user('先改成蓝色') })
  assert.ok(f.flow.preflight(f.draw))
  f.flow.after(f.draw, { isError: false })
  assert.equal((await f.ask(2))?.source?.phase, 'unconfirmed')
  assert.equal(f.captures.length, 1)
})

test('超时后放弃操作和复核，不再请求截图', async (t) => {
  let time = Date.now()
  t.mock.method(Date, 'now', () => time)
  const f = fixture([shot('a')])
  await f.start()
  f.apply()
  time += observationWindowMs + 1
  assert.equal((await f.ask(2))?.source?.phase, 'expired')
  assert.equal(f.captures.length, 1)
  assert.equal(f.flow.guard(f.draw)?.kind, 'deny')
})

test('等待截图时发生插话或停止，取消旧观察并丢弃晚到图像', async () => {
  for (const stop of [false, true]) {
    const delayed = Promise.withResolvers<unknown>()
    const f = fixture([shot('a'), delayed.promise])
    await f.start()
    f.apply()
    const review = f.ask(2)
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.equal(f.captures.length, 2)
    if (stop) f.flow.stop(f.agent, 1)
    else await f.ask(3, user('改写一篇故事'))
    assert.equal(f.captures[1].signal.aborted, true)
    delayed.resolve(shot('late'))
    assert.equal(await review, undefined)
    assert.equal(f.flow.guard(f.draw), undefined)
  }
})

test('插入的窗口修改连续两次没有变化，只暂停窗口操作。重放旧请求不解锁，新的纠偏重新观察', async () => {
  const f = fixture([shot('a'), shot('a'), shot('a'), shot('b'), shot('c')])
  const old = f.initial
  assert.equal((await f.ask(3, old))?.source?.phase, 'before')
  f.apply()
  const status = await f.ask(4)
  assert.equal(status?.source?.phase, 'unchanged')
  assert.equal(f.captures.length, 3)
  const entries: EventEntry[] = [
    { type: 'event', event: { seq: 1, type: 'user/message', data: old } },
    { type: 'event', event: { seq: 2, type: 'user/message', data: status } },
  ]
  const summary = visionSummary(entries, '视觉结论：符合', true)!
  assert.match(summary, /暂时无法确认/)
  assert.doesNotMatch(summary, /失败|符合/)
  assert.equal(f.flow.guard({ ...f.draw, name: 'read_file' }), undefined)
  for (let i = 5; i < 10; i++) {
    assert.equal(await f.ask(i, old), undefined)
    assert.match(f.flow.guard({ ...f.draw, callId: 'new-' + i })?.reason ?? '', /暂停重复/)
  }
  assert.equal(f.captures.length, 3)
  assert.equal((await f.ask(10, user(command)))?.source?.phase, 'before')
  const fresh = { ...f.draw, callId: 'change' }
  assert.equal(f.flow.guard(fresh), undefined)
  assert.equal(await f.ask(11, old), undefined)
  assert.equal(f.flow.preflight(fresh), undefined)
  f.flow.after(fresh, { isError: false })
  assert.equal((await f.ask(12))?.source?.phase, 'after')
  assert.equal(f.captures.length, 5)
})

test('DSH 内层 CUA 和外层程序共享一次观察，只有同一批次能操作，只收外层回执', async () => {
  const f = fixture([shot('start'), shot('end')])
  await f.start()
  const program = { ...f.draw, token: Symbol('program') }
  const drag = {
    ...f.draw,
    name: 'cua',
    arguments: { method: 'drag' },
    parent: { token: program.token },
    rootCallId: program.callId,
    callId: 'inner',
  }
  assert.equal(f.flow.guard(program), undefined)
  assert.equal(f.flow.guard({ ...drag, parent: { token: Symbol('other') } })?.kind, 'deny')
  assert.equal(f.flow.guard({ ...drag, rootCallId: 'other' })?.kind, 'deny')
  assert.equal(f.flow.guard(drag), undefined)
  f.flow.after(drag, { isError: false })
  assert.equal(f.flow.preflight(program), undefined)
  f.flow.after(program, { isError: false })
  const result = await f.ask(2)
  assert.equal(result?.source?.phase, 'after')
  assert.equal(result?.source?.observation?.callId, program.callId)
  assert.equal(f.captures.length, 2)
})

test('应用权限在程序内部失效，外层捕获错误不能伪造成功。停轮后不影响新任务', async () => {
  const f = fixture([shot('start')])
  await f.ask(2, f.initial)
  const program = { ...f.draw, token: Symbol('program') }
  const drag = {
    ...f.draw,
    name: 'cua',
    arguments: { method: 'drag' },
    parent: { token: program.token },
    rootCallId: program.callId,
    callId: 'inner',
  }
  assert.equal(f.flow.guard(program), undefined)
  assert.equal(f.flow.guard(drag), undefined)
  f.flow.after(drag, { isError: true, error: { info: { code: 'APP_ACCESS_REVOKED' }, message: 'secret' } })
  f.flow.after(program, { isError: false })
  const status = await f.ask(3)
  assert.equal(status?.source?.phase, 'denied')
  assert.doesNotMatch(JSON.stringify(status), /secret/)
  assert.match(f.flow.guard({ ...f.draw })?.reason ?? '', /权限/)
  assert.equal(f.captures.length, 1)
  f.flow.stop(f.agent, 1)
  assert.equal(f.flow.guard({ ...f.draw }), undefined)
})

test('授权晚于截图有效期，丢弃旧观察，不触发新截图', async (t) => {
  let time = Date.now()
  t.mock.method(Date, 'now', () => time)
  const f = fixture([shot('a')])
  await f.ask(3, f.initial)
  assert.equal(f.flow.guard(f.draw), undefined)
  time += observationWindowMs + 1
  assert.match(f.flow.preflight(f.draw) ?? '', /过期/)
  f.flow.after(f.draw, { isError: true })
  assert.equal((await f.ask(4))?.source?.phase, 'expired')
  assert.match(f.flow.guard({ ...f.draw })?.reason ?? '', /过期/)
  assert.equal(f.captures.length, 1)
})

test('实际复核还在进行时不能插入第二次写入', async () => {
  const delayed = Promise.withResolvers<unknown>()
  const f = fixture([shot('a'), delayed.promise])
  await f.start()
  f.apply()
  const review = f.ask(2)
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(f.flow.guard({ ...f.draw, callId: 'second' })?.kind, 'deny')
  delayed.resolve(shot('b'))
  assert.equal((await review)?.source?.phase, 'after')
})
