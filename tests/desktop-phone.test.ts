// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { SessionApi, Binding } from '../src/dsh/api.ts'
import type { CallEvents } from '../src/tasks/device/live-call.ts'
import { createDesktopPhone } from '../src/desktop/phone.ts'
import { captionRows } from '../src/desktop/captions.ts'
import { bindComposerSlot } from '../src/composer.ts'
import { createPreferences } from '../src/preferences.ts'
import { Narrator } from '../src/audio/narrator.ts'

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
function replace(t: TestContext, key: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, value })
  t.after(() => {
    if (before) Object.defineProperty(globalThis, key, before)
    else Reflect.deleteProperty(globalThis, key)
  })
}

// Drive the real controller and native dialogue with fake device events. These
// tests neither instantiate the native helper nor open a microphone or socket.
function fixture(t: TestContext, busy = () => false) {
  const life = new AbortController()
  t.after(() => life.abort())
  const win = Object.assign(new EventTarget(), {
    innerWidth: 1200,
    devicePixelRatio: 1,
    setTimeout,
    clearTimeout,
  })
  const doc = Object.assign(new EventTarget(), { hidden: false, querySelectorAll: () => [] })
  const deny = () => assert.fail('unexpected external operation')
  replace(t, 'window', win)
  replace(t, 'document', doc)
  replace(t, 'navigator', { language: 'zh-CN', mediaDevices: { getUserMedia: deny } })
  replace(t, 'fetch', deny)
  replace(
    t,
    'WebSocket',
    class {
      constructor() {
        deny()
      }
    },
  )
  replace(t, 'localStorage', { getItem: () => null, setItem() {} })
  const subscribe = () => () => {}
  const prompts: string[] = []
  const released: string[] = []
  const cancelled: string[] = []
  const api: SessionApi = {
    uiWorkspace: { openSession: deny },
    workspaces: {
      list: {
        subscribe,
        getSnapshot: () => ({
          items: ['A', 'B'].map((id) => ({ workspaceId: id, title: id, path: '', sessionIds: [id] })),
        }),
      },
    },
    sessions: {
      list: { subscribe, getSnapshot: () => ({ byId: { A: { id: 'A' }, B: { id: 'B' } } }) },
      create: deny,
      retain(sessionId) {
        const value: Binding = {
          sessionId,
          eventSource: { subscribe, getSnapshot: () => ({ entries: [] }) },
          session: {
            sessionId,
            subscribe,
            getSnapshot: () => ({ sessionId, running: true }),
            async prompt(parts) {
              prompts.push(sessionId + '/' + parts[0].text)
              return { ok: true, value: { accepted: true } }
            },
            async cancel() {
              cancelled.push(sessionId)
              return { ok: true, value: { accepted: true } }
            },
            updateQueue: deny,
          },
        }
        return {
          ready: Promise.resolve(value),
          release() {
            released.push(sessionId)
          },
        }
      },
    },
    uiSession: { pendingInteractions: { subscribe, getSnapshot: () => new Map() } },
    remote: {
      session: { state: async () => ({ ok: true, value: { running: true, queue: [], pendingInput: [] } }) },
    },
  }
  const device = { opens: 0, stops: [] as string[], interrupts: 0 }
  let readings = 0
  let monitor: (s: { active: boolean; wake: string; inputPaused: boolean }) => void = () => {}
  let events!: CallEvents
  const core = {
    observe(fn: typeof monitor) {
      monitor = fn
    },
    readSettings: () => ({ localAsr: 'off' }),
    speech: deny,
    openVoice: deny,
    createPort: deny,
    callCurrent(next: CallEvents) {
      device.opens++
      events = next
      const owner = new AbortController()
      return {
        signal: owner.signal,
        taskRunning() {},
        holdForReading() {
          readings++
          if (busy()) return
          return async () => {}
        },
        computer() {},
        start: async () => next.state('ready'),
        interrupt() {
          device.interrupts++
          next.interrupted?.()
          next.state('ready')
        },
        close(_message: string, _activation: boolean, reason: string) {
          if (owner.signal.aborted) return
          device.stops.push(reason)
          owner.abort()
          next.ended('', false)
        },
      }
    },
  } as unknown as Parameters<typeof createDesktopPhone>[0]
  const phone = createDesktopPhone(core, api, life.signal)
  t.after(() => {
    assert.equal(device.stops.length, device.opens)
    assert.deepEqual(cancelled, [])
  })
  async function open() {
    phone.select('A')
    await phone.primary()
    await tick()
    assert.equal(device.opens, 1)
    assert.equal(phone.get().view?.phase, 'ready')
    return events
  }
  const speak = async (color: string) => {
    events.begin()
    await events.heard('发给 DSH，改成' + color)
    await tick()
  }
  const mute = (inputPaused: boolean) => monitor({ active: true, wake: 'armed', inputPaused })
  return {
    api,
    win,
    doc,
    life,
    phone,
    device,
    prompts,
    released,
    open,
    speak,
    mute,
    readings: () => readings,
  }
}

test('桌面字幕同时保留本轮双方原话，不被任务提示挤掉，暂停和切换时隐藏', async (t) => {
  const { open, phone, mute } = fixture(t)
  const events = await open()
  events.begin()
  const me = '给我讲一个关于星空的故事'
  events.caption('child', me)
  await events.heard(me)
  events.state('speaking')
  const reply = '从前，有一颗星星。' + '在天空中闪烁。'.repeat(42)
  events.caption('device', reply)
  events.state('ready')
  const rows = () => captionRows(phone.get().view)
  assert.deepEqual(rows(), [
    { speaker: '我', text: me },
    { speaker: '小智', text: reply },
  ])
  mute(true)
  assert.deepEqual(rows(), [])
  mute(false)
  assert.equal(rows().length, 2)
  events.begin()
  assert.deepEqual(rows(), [])
  events.caption('child', '新的话')
  phone.select('B')
  assert.deepEqual(rows(), [])
  phone.hangup()
})

test('声纹拒绝只在空闲时显示文字，不朗读、不打断、不覆盖回执', async (t) => {
  const { open, phone, prompts, readings, device } = fixture(t)
  const events = await open()
  const hint = { text: '请再说一遍', speak: true }
  events.retry?.(hint)
  await tick()
  assert.equal(phone.get().view?.task, hint.text)
  events.reportNotice?.('正在执行任务')
  events.retry?.(hint)
  assert.equal(phone.get().view?.task, '正在执行任务')
  events.state('speaking')
  events.retry?.(hint)
  events.state('ready')
  await tick()
  assert.equal(readings(), 0)
  assert.equal(device.interrupts, 0)
  assert.deepEqual(prompts, [])
})

test('声纹检查短暂占用时延后兜底，恢复时只播一次，出声、插话或结束立即作废', async (t) => {
  let busy = false
  const { open, readings } = fixture(t, () => busy)
  const spoken: string[] = []
  t.mock.method(Narrator.prototype, 'speak', async ({ text }: { text: string }) => {
    spoken.push(text)
  })
  const events = await open()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const state of ['ready', 'audible', 'interrupt', 'new', 'busy']) {
    busy = true
    events.begin()
    events.state('waiting')
    await events.heard('读取当前任务状态')
    events.state('ready')
    await tick()
    const attempts = readings()
    assert.ok(attempts > 0)
    if (state === 'audible') events.audible?.()
    if (state === 'interrupt') events.interrupted?.()
    if (state === 'new') events.begin()
    busy = state === 'busy'
    for (let i = 0; i < 20; i++) t.mock.timers.tick(120)
    await tick()
    assert.equal(spoken.length, 1, state)
    if (state === 'busy') {
      const last = readings()
      t.mock.timers.tick(5000)
      assert.equal(readings(), last)
    } else assert.equal(readings() - attempts, state === 'ready' ? 1 : 0, state)
  }
})

test('同一轮以有声回复为准，已交摘要、字幕和 TTS 开始标记不能代替出声', async (t) => {
  const { open, readings } = fixture(t)
  const spoken: string[] = []
  t.mock.method(Narrator.prototype, 'speak', async ({ text }: { text: string }) => {
    spoken.push(text)
  })
  const events = await open()
  const query = async () => {
    events.begin()
    events.state('waiting')
    await events.heard('读取当前任务状态')
    events.shared?.(true)
    events.state('speaking')
    events.caption('device', '正在处理')
    await tick()
  }
  await query()
  events.audible?.()
  events.state('ready')
  await tick()
  assert.equal(readings(), 0)
  await query()
  assert.equal(readings(), 0)
  events.state('ready')
  events.state('ready')
  await tick()
  assert.equal(readings(), 1)
  assert.match(spoken[0], /执行|进行|处理/)
  await query()
  events.interrupted?.(true)
  events.state('ready')
  events.recovered?.()
  await tick()
  assert.equal(readings(), 2)
  await query()
  events.interrupted?.()
  events.state('ready')
  await tick()
  assert.equal(readings(), 2)
  await query()
  events.state('ready')
  events.begin()
  events.state('hearing')
  await tick()
  assert.equal(readings(), 2)
})

test('通话中临时显示再隐藏输入框按钮，桌面机器人继续把语音送到当前会话', async (t) => {
  const { phone, open, device, speak, prompts, mute } = fixture(t)
  const data = new Map<string, string>()
  const prefs = createPreferences(
    Object.assign(new EventTarget(), {
      localStorage: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
      },
    }),
  )
  const views: string[] = []
  const stop = bindComposerSlot(prefs, () => phone.subscribe(() => views.push(phone.get().sessionId ?? '')))
  t.after(() => {
    stop()
    prefs.dispose()
  })
  await open()
  assert.equal(views.length, 0)
  prefs.set('composer', true)
  mute(true)
  assert.ok(views.includes('A'))
  prefs.set('composer', false)
  views.length = 0
  mute(false)
  await speak('蓝色')
  assert.deepEqual(views, [])
  assert.deepEqual(prompts, ['A/改成蓝色'])
  assert.deepEqual(device, { opens: 1, stops: [], interrupts: 0 })
})

test('桌面核验期间显示暂停收音，恢复后再显示待唤醒', async (t) => {
  const { phone, open, device, mute } = fixture(t)
  await open()
  mute(true)
  assert.equal(phone.get().view?.state, '已暂停收音')
  assert.equal(phone.get().view?.wakeNow, undefined)
  mute(false)
  assert.equal(phone.get().view?.state, '待唤醒')
  assert.equal(device.opens, 1)
  assert.deepEqual(device.stops, [])
})

test('拨号时 A 还在等待工作区，切到 B 不等 A 返回就能接通', { timeout: 2500 }, async (t) => {
  const { api, phone, device, prompts, speak } = fixture(t)
  const retain = api.sessions.retain
  api.sessions.retain = (id, opts) =>
    id === 'A' ? { ready: new Promise<Binding>(() => {}), release() {} } : retain(id, opts)
  phone.select('A')
  const dial = phone.primary()
  phone.select('B')
  await dial
  assert.equal(device.opens, 1)
  await speak('蓝色')
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /^B\//)
})

test('刚切到 B 就开口，转写等待 B 绑定并只投一次，期间再切会话则丢弃', async (t) => {
  const { api, phone, prompts, open } = fixture(t)
  const events = await open()
  const retain = api.sessions.retain
  let wait = Promise.withResolvers<void>()
  api.sessions.retain = (id, opts) => {
    const ref = retain(id, opts)
    return id === 'B' ? { ready: wait.promise.then(() => ref.ready), release: () => ref.release() } : ref
  }
  phone.select('B')
  events.begin()
  const heard = events.heard('发给 DSH，改成蓝色')
  assert.deepEqual(prompts, [])
  wait.resolve()
  await heard
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /^B\//)
  phone.select('A')
  wait = Promise.withResolvers<void>()
  phone.select('B')
  events.begin()
  const stale = events.heard('发给 DSH，改成橙色')
  phone.select('A')
  wait.resolve()
  assert.equal(await stale, 'blocked')
  assert.equal(prompts.length, 1)
})

test('未选会话不拨号，卸载停止通话，已解绑的订阅者不再收到状态', async (t) => {
  const { phone, device, open, life } = fixture(t)
  let updates = 0
  const off = phone.subscribe(() => updates++)
  await phone.primary()
  assert.match(phone.get().notice, /选择/)
  assert.equal(device.opens, 0)
  assert.ok(updates > 0)
  off()
  const initial = updates
  await open()
  life.abort()
  await phone.primary()
  assert.deepEqual(phone.get(), { notice: '' })
  assert.equal(device.opens, 1)
  assert.deepEqual(device.stops, ['unloaded'])
  assert.equal(updates, initial)
})

test('布局重建、窗口切换和缩放不重复接通，重复选择同一会话保留当前发言', async (t) => {
  const { phone, device, win, doc, open, prompts } = fixture(t)
  const events = await open()
  events.begin()
  win.dispatchEvent(new Event('blur'))
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  win.devicePixelRatio = 1.5
  win.innerWidth = 0
  win.dispatchEvent(new Event('resize'))
  phone.select('A')
  await tick()
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  win.dispatchEvent(new Event('focus'))
  await phone.primary()
  assert.equal(events.live(), true)
  assert.deepEqual(device, { opens: 1, stops: [], interrupts: 0 })
  await events.heard('发给 DSH，改成蓝色')
  assert.deepEqual(prompts, ['A/改成蓝色'])
})

test('上下文预检跟随实际绑定，切会话后不携带旧状态，单独查询不消耗切换信号', async (t) => {
  const { open, phone, prompts } = fixture(t)
  const events = await open()
  assert.equal(events.context?.(), undefined)
  events.begin()
  assert.equal(events.context?.()?.session, 'first')
  await events.heard('你好')
  events.begin()
  assert.equal(events.context?.()?.session, 'same')
  phone.select('B')
  assert.equal(events.context?.(), undefined)
  await tick()
  events.begin()
  const context = events.context?.()
  assert.deepEqual(context, { session: 'switched', current: 'running', previous: 'none', changed: false })
  assert.deepEqual(events.context?.(), context)
  const text = '我切换了对话吗？'
  const result = await events.heard(text)
  assert.equal(result, 'sessionSwitched')
  assert.equal(await events.report({ name: 'dsh_status', value: '' }, text, result), 'sessionSwitched')
  events.begin()
  assert.equal(events.context?.()?.session, 'same')
  assert.deepEqual(prompts, [])
  phone.hangup()
  assert.equal(events.context?.(), undefined)
})

test('跨工作区复用一通电话，拒绝前一会话迟来的识别和停止按钮', async (t) => {
  const { phone, device, open, prompts, released, speak } = fixture(t)
  const events = await open()
  const oldStop = phone.get().view?.cancelTask
  assert.ok(oldStop)
  events.begin()
  events.state('hearing')
  phone.select('B')
  await tick()
  assert.ok(device.interrupts > 0)
  await events.heard('发给 DSH，改成红色')
  assert.deepEqual(prompts, [])
  events.begin()
  events.state('hearing')
  const before = device.interrupts
  oldStop()
  await tick()
  assert.equal(device.interrupts, before)
  await events.heard('发给 DSH，改成绿色')
  phone.select('A')
  await tick()
  await speak('蓝色')
  assert.deepEqual(prompts, ['B/改成绿色', 'A/改成蓝色'])
  assert.ok(released.includes('A') && released.includes('B'))
  assert.equal(device.opens, 1)
  assert.deepEqual(device.stops, [])
})

for (const superseded of [false, true])
  test(
    '空白页拒绝操作，B 绑定期间的新发言只在仍选中 B 时送达 · ' + (superseded ? '返回 A' : '切换到 B'),
    async (t) => {
      const { phone, device, open, prompts, api, speak } = fixture(t)
      const events = await open()
      phone.select()
      await tick()
      await speak('黄色')
      assert.deepEqual(prompts, [])
      const wait = Promise.withResolvers<void>()
      const retain = api.sessions.retain
      api.sessions.retain = (id, options) => {
        const binding = retain(id, options)
        return id === 'B' ? { ...binding, ready: wait.promise.then(() => binding.ready) } : binding
      }
      phone.select('B')
      await tick()
      events.begin()
      if (superseded) phone.select('A')
      assert.deepEqual(prompts, [])
      wait.resolve()
      await tick()
      await events.heard('发给 DSH，改成红色')
      const current = superseded ? 'A' : 'B'
      assert.equal(phone.get().sessionId, current)
      await speak('蓝色')
      assert.deepEqual(prompts, superseded ? ['A/改成蓝色'] : ['B/改成红色', 'B/改成蓝色'])
      assert.deepEqual(device.stops, [])
      assert.equal(device.opens, 1)
    },
  )

test('转写预检未完成时切换会话，旧请求既不发往原会话也不投给新会话', async (t) => {
  const { phone, api, speak, prompts, open } = fixture(t)
  await open()
  const wait = Promise.withResolvers<void>()
  let entered = false
  const read = api.remote.session.state
  api.remote.session.state = async (request) => {
    entered = true
    await wait.promise
    return read(request)
  }
  const earlier = speak('红色')
  await tick()
  assert.ok(entered)
  phone.select('B')
  wait.resolve()
  await earlier
  await tick()
  await speak('绿色')
  assert.deepEqual(prompts, ['B/改成绿色'])
})

test('主按钮可打断播报，主动挂断后迟到的转写和切换会话都不重拨', async (t) => {
  const { phone, open, device, prompts } = fixture(t)
  const events = await open()
  for (const phase of ['waiting', 'speaking'] as const) {
    events.state(phase)
    await phone.primary()
    assert.equal(phone.get().view?.phase, 'ready')
  }
  assert.equal(device.interrupts, 2)
  events.begin()
  phone.hangup()
  await events.heard('发给 DSH，改成红色')
  phone.select('B')
  await tick()
  assert.deepEqual(prompts, [])
  assert.equal(device.opens, 1)
  assert.deepEqual(device.stops, ['manual'])
})
