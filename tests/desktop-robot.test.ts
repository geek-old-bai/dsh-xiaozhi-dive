// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { robotHandler } from '../src/desktop/host.ts'
import { isPet, petPath, petTag, type Pet } from '../src/desktop/protocol.ts'

const robot: Pet = {
  state: 'listening',
  active: true,
  enabled: true,
  dark: false,
  label: '正在听',
  action: '打断',
  hangup: '挂断',
  anchorX: 0,
  anchorY: 1,
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

test('桌面机器人协议只接受有限状态、短标签和窗口内的归一化坐标', () => {
  for (const state of ['off', 'connecting', 'armed', 'listening', 'thinking', 'speaking', 'muted', 'error'])
    assert.ok(isPet({ ...robot, state }))
  for (const field of ['label', 'action', 'hangup']) {
    assert.ok(isPet({ ...robot, [field]: 'A'.repeat(96) }))
    for (const value of [null, 123, 'A'.repeat(97), 'a\nb', '\0', '\u2028', '\u2029', '\u202e'])
      assert.equal(isPet({ ...robot, [field]: value }), false)
  }
  for (const invalid of [
    null,
    {},
    [],
    { ...robot, state: 'other' },
    { ...robot, dark: 1 },
    { ...robot, enabled: 'true' },
    { ...robot, active: undefined },
    { ...robot, anchorX: -0.001 },
    { ...robot, anchorY: 1.001 },
    { ...robot, anchorY: NaN },
    { ...robot, anchorX: Infinity },
    { ...robot, sessionId: 'private' },
    { ...robot, prompt: 'extra' },
  ])
    assert.equal(isPet(invalid), false)
})

function host(t: TestContext) {
  const life = new AbortController()
  const key = crypto.randomUUID()
  const other = crypto.randomUUID()
  const helpers: { emit: (line: string) => void; lost: () => void; frames: Pet[]; closes: number }[] = []
  const handle = robotHandler(life.signal, (emit, lost) => {
    const helper = { emit, lost, frames: [] as Pet[], closes: 0 }
    helpers.push(helper)
    return { paint: (frame) => helper.frames.push(frame), close: () => helper.closes++ }
  })
  t.after(() => life.abort())
  const post = (data: object, signal?: AbortSignal, site = 'same-origin') =>
    handle(
      new Request('http://localhost' + petPath, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-xiaozhi-voice': petTag, 'sec-fetch-site': site },
        body: JSON.stringify(data),
        signal,
      }),
    )
  const send = async (data: object) => {
    const response = await post(data)
    assert.equal(response.status, 200)
    return response.json() as Promise<{ ok: boolean; ready?: boolean; event?: string; rev?: number }>
  }
  const paint = (rev: number, owner: string = key) => send({ op: 'paint', key: owner, rev, pet: robot })
  const next = (owner: string = key) => send({ op: 'next', key: owner })
  return { key, other, helpers, life, post, send, paint, next }
}

test('非法请求不能启动辅助进程或通过 HTTP 模拟原生点击', async (t) => {
  const { post, key, helpers } = host(t)
  const valid = { op: 'paint', key, rev: 1, pet: robot }
  assert.equal((await post(valid, undefined, 'cross-site')).status, 403)
  for (const data of [
    { ...valid, key: 'guess' },
    { ...valid, rev: 0 },
    { ...valid, rev: 1.5 },
    { ...valid, rev: 1e30 },
    { ...valid, pet: { ...robot, transcript: 'private' } },
    { ...valid, event: 'hangup' },
    { op: 'primary', key },
    { op: 'next', key, event: 'hide' },
  ]) {
    const response = await post(data)
    if (response.ok) assert.equal((await response.json()).ok, false)
    else assert.equal(response.status, 400)
  }
  assert.equal(helpers.length, 0)
})

test('原生点击绑定所属窗口和最新帧，过期画面、错误窗口及旧进程均无权控制', async (t) => {
  const { key, other, helpers, paint, next, send } = host(t)
  assert.deepEqual(await paint(2), { ok: true, ready: false })
  const first = helpers[0]
  first.emit('ready')
  first.emit('primary')
  assert.equal((await paint(1)).ok, false)
  assert.equal((await paint(2)).ok, false)
  assert.equal((await paint(3, other)).ok, false)
  assert.equal((await next(other)).ok, false)
  assert.equal((await send({ op: 'leave', key: other })).ok, false)
  assert.deepEqual(first.frames, [robot])
  assert.deepEqual(await next(), { ok: true, ready: true, event: 'primary', rev: 2 })
  const waiting = next()
  await tick()
  assert.equal((await send({ op: 'leave', key })).ok, true)
  assert.equal((await waiting).ok, false)
  assert.equal(first.closes, 1)
  assert.equal((await paint(1, other)).ok, true)
  helpers[1].emit('ready')
  first.emit('hangup')
  first.lost()
  helpers[1].emit('primary')
  assert.equal((await next(other)).event, 'primary')
})

test('挂断优先于隐藏，隐藏优先于普通点击，两者均不能被新画面吞掉', async (t) => {
  const { paint, next, helpers } = host(t)
  await paint(1)
  const { emit } = helpers[0]
  emit('ready')
  let revision = 1
  for (const priority of ['hide', 'hangup']) {
    emit('primary')
    emit(priority)
    emit('hide')
    emit('primary')
    await paint(++revision)
    // Another valid click also makes a regression fail without a real long poll.
    emit('primary')
    const event = await next()
    assert.equal(event.event, priority)
    assert.equal(event.rev, revision)
  }
})

test('原生窗口未就绪或轮询取消时不派发点击，过期主按钮不能开启通话', async (t) => {
  const { key, paint, next, helpers, post } = host(t)
  await paint(1)
  const { emit } = helpers[0]
  emit('hangup')
  emit('ready')
  emit('primary')
  assert.equal((await next()).event, 'primary')
  emit('primary')
  await paint(2)
  const stop = new AbortController()
  const waiting = post({ op: 'next', key }, stop.signal)
  await tick()
  emit('bogus')
  assert.equal((await post({ op: 'next', key })).status, 400)
  stop.abort()
  assert.equal((await waiting).status, 408)
  emit('hide')
  assert.equal((await next()).event, 'hide')
})

test('进程退出或卸载即时解除等候，重复清理不误伤新窗口', async (t) => {
  const { life, key, other, paint, next, helpers, post } = host(t)
  for (const id of [key, other]) {
    await paint(1, id)
    const active = helpers.at(-1)!
    const waiting = next(id)
    await tick()
    if (id === key) active.lost()
    else life.abort()
    active.lost()
    assert.equal((await waiting).ok, false)
    assert.equal(active.closes, 1)
  }
  assert.equal((await post({ op: 'paint', key, rev: 3, pet: robot })).status, 400)
  assert.equal(helpers.length, 2)
})

test('轮询保活仅对当前拥有者生效，超时自动释放，旧窗口不能续期', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { other, helpers, paint, next } = host(t)
  await paint(1)
  helpers[0].emit('ready')
  t.mock.timers.tick(15000)
  const pending = next()
  await tick()
  t.mock.timers.tick(3500)
  assert.deepEqual(await pending, { ok: true, ready: true, rev: 1 })
  t.mock.timers.tick(16499)
  assert.equal(helpers[0].closes, 0)
  assert.equal((await paint(2, other)).ok, false)
  t.mock.timers.tick(1)
  assert.equal(helpers[0].closes, 1)
  assert.equal((await paint(1, other)).ok, true)
  assert.equal((await next()).ok, false)
})

test('原生浮层不可用时正常回应，不占用下一次启动机会', async () => {
  const life = new AbortController()
  let attempts = 0
  const handler = robotHandler(life.signal, () => {
    attempts++
    if (attempts === 1) return
    throw Error('unavailable')
  })
  try {
    for (let i = 1; i <= 2; i++) {
      const result = await handler(
        new Request('http://localhost' + petPath, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-xiaozhi-voice': petTag },
          body: JSON.stringify({ op: 'paint', key: crypto.randomUUID(), pet: robot, rev: 1 }),
        }),
      )
      assert.deepEqual(await result.json(), { ok: false })
      assert.equal(attempts, i)
    }
  } finally {
    life.abort()
  }
})
