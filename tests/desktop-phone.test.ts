// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { SessionApi, Binding, EventEntry } from '../src/dsh/api.ts'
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
function fixture(t: TestContext, busy = () => false, running = true) {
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
  const entries: EventEntry[] = []
  let onSession = () => {}
  let onEvent = () => {}
  let rpcId: string | undefined
  function append(type: string, data: unknown) {
    entries.push({ type: 'event', event: { type, seq: entries.length, data } })
    onEvent()
  }
  function activity(active: boolean) {
    running = active
    onSession()
  }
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
          eventSource: {
            subscribe(fn) {
              onEvent = fn
              return () => {
                if (onEvent === fn) onEvent = () => {}
              }
            },
            getSnapshot: () => ({ entries }),
          },
          session: {
            sessionId,
            subscribe(fn) {
              onSession = fn
              return () => {
                if (onSession === fn) onSession = () => {}
              }
            },
            getSnapshot: () => ({ sessionId, running }),
            async prompt(parts, _mode, _files, id) {
              rpcId = id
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
      session: { state: async () => ({ ok: true, value: { running, queue: [], pendingInput: [] } }) },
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
    append,
    activity,
    currentId: () => rpcId,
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

test('用户补充刚才打开的标签页时，收起的字幕也能看到追问，并且每轮只读一次', async (t) => {
  const { open, phone, prompts } = fixture(t, undefined, false)
  const spoken: string[] = []
  t.mock.method(Narrator.prototype, 'speak', async ({ text }: { text: string }) => {
    spoken.push(text)
  })
  const events = await open()
  for (const text of ['关闭这个标签页面', '就是刚才打开的标签页呀。']) {
    events.begin()
    events.state('waiting')
    events.caption('child', text)
    const result = await events.heard(text)
    assert.equal(result, 'clarify')
    assert.equal(events.hasLocalReply?.(), true)
    assert.equal(await events.report({ name: 'dsh_chat', value: '' }, text, result), 'clarify')
    const before = captionRows(phone.get().view)
    assert.equal(before[0].text, text)
    assert.equal(before[1].speaker, 'DSH')
    assert.match(before[1].text, /关闭当前标签页/)
    events.state('ready')
    events.state('ready')
    await tick()
    assert.deepEqual(captionRows(phone.get().view), before)
  }
  assert.equal(spoken.length, 2)
  assert.match(spoken[1], /切到目标页/)
  assert.deepEqual(prompts, [])
})

test('其他任务执行期间不能凭网站名关闭无关标签页', async (t) => {
  const { open, phone, prompts } = fixture(t)
  const events = await open()
  for (const text of ['关闭这个标签页', '关闭抖音的标签页', '关闭当前标签页']) {
    events.begin()
    events.state('waiting')
    events.caption('child', text)
    assert.equal(await events.heard(text), 'clarify')
    assert.match(captionRows(phone.get().view)[1].text, /未关闭标签页/)
  }
  assert.deepEqual(prompts, [])
})

test('空会话的修改请求立即追问目标，本地读一次并保留原话，不提交任务', async (t) => {
  const { open, phone, prompts } = fixture(t, undefined, false)
  const speak = t.mock.method(Narrator.prototype, 'speak', async () => {})
  const events = await open()
  const text = '改成蓝色'
  events.begin()
  events.state('waiting')
  events.caption('child', text)
  const result = await events.heard(text)
  assert.equal(result, 'clarify')
  assert.equal(events.hasLocalReply?.(), true)
  assert.equal(await events.report({ name: 'dsh_chat', value: '' }, text, result), 'clarify')
  assert.match(captionRows(phone.get().view)[1].text, /改哪一个/)
  events.state('ready')
  events.state('ready')
  await tick()
  assert.equal(speak.mock.callCount(), 1)
  assert.equal(phone.get().view?.offer?.text, text)
  assert.deepEqual(prompts, [])
})

test('半句停顿时显示接着说的提示，提前恢复收音，不插入本机朗读', async (t) => {
  const { open, phone, prompts } = fixture(t)
  const speak = t.mock.method(Narrator.prototype, 'speak', async () => {})
  const events = await open()
  const text = '帮我画一只……'
  events.begin()
  events.state('waiting')
  events.caption('child', text)
  assert.equal(await events.heard(text), 'clarify')
  assert.equal(events.hasLocalReply?.(), true)
  assert.match(captionRows(phone.get().view)[1].text, /接着说/)
  events.state('ready')
  await tick()
  assert.equal(speak.mock.callCount(), 0)
  assert.deepEqual(prompts, [])
  events.begin()
  assert.equal(events.hasLocalReply?.(), false)
})

test('本地未朗读或已读完的任务结果仍然可见，云端回答优先', () => {
  const base = {
    me: '问一下任务完成了吗',
    reply: '',
    phase: 'ready' as const,
    state: '正在听',
    excerpt: { text: '本轮已结束。', history: false, shared: false, reading: false },
  }
  assert.deepEqual(captionRows(base)[1], { speaker: 'DSH', text: '本轮已结束。' })
  const rows = captionRows({ ...base, reply: '处理完了。' })
  assert.deepEqual(rows[1], { speaker: '小智', text: '处理完了。' })
  assert.equal(rows.length, 2)
})

test('快捷操作先结束再收到语音工具请求时，以同一请求最新回执为准，失败时不显示成功', async (t) => {
  const { open, phone, append, activity, currentId, prompts } = fixture(t, undefined, false)
  const events = await open()
  for (const ok of [false, true]) {
    const text = '打开小红书'
    events.begin()
    events.state('waiting')
    events.caption('child', text)
    const result = await events.heard(text)
    assert.equal(result, 'running')
    activity(true)
    const turn = ok ? 2 : 1
    const message = ok ? '已核实指定站点首页。' : '无法唯一确定浏览器窗口或地址栏。已停止，未重试。'
    append('turn/start', { turn })
    append('user/message', {
      source: { kind: 'user', rpcId: currentId() },
      content: [{ type: 'text', text }],
    })
    append('tool/call', { turn, step: 2, name: 'xiaozhi_dive_control_batch', callId: 'visit' })
    append('tool/result', {
      turn,
      step: 2,
      message: { toolCallId: 'visit', isError: false, content: [{ type: 'text', text: message }] },
    })
    append('assistant/message', { turn, message: { content: [{ type: 'text', text: message }] } })
    append('turn/end', { turn, reason: { kind: 'completed' } })
    activity(false)
    for (const name of ['dsh_chat', 'dsh_steer', 'dsh_route'] as const)
      assert.equal(await events.report({ name, value: '' }, text, result), ok ? 'complete' : 'failed')
    events.state('ready')
    const last = captionRows(phone.get().view).at(-1)
    assert.equal(last?.speaker, 'DSH')
    assert.match(last!.text, ok ? /任务已完成/ : /电脑操作未完成/)
  }
  assert.equal(prompts.length, 2)
})

test('通话中途接入的电脑任务按实际回执显示和回答，下一轮不沿用失败状态', async (t) => {
  const { open, phone, append, activity, prompts } = fixture(t, undefined, false)
  const events = await open()
  for (const [turn, outcome] of [
    [45, 'failed'],
    [46, 'unavailable'],
    [47, 'complete'],
  ] as const) {
    const text = '打开小红书，找找到热度最高的今天的视频。'
    const message =
      outcome === 'complete' ? '已核实指定站点首页。' : '无法唯一确定浏览器窗口或地址栏。已停止，未重试。'
    activity(true)
    append('turn/start', { turn })
    append('user/message', {
      source: { kind: 'user', rpcId: 'outside-' + turn },
      content: [{ type: 'text', text }],
    })
    append('tool/call', { turn, step: 2, name: 'xiaozhi_dive_control_batch', callId: 'site' })
    if (outcome !== 'unavailable')
      append('tool/result', {
        turn,
        step: 2,
        message: { toolCallId: 'site', isError: false, content: [{ type: 'text', text: message }] },
      })
    append('assistant/message', { turn, message: { content: [{ type: 'text', text: message }] } })
    append('turn/end', { turn, reason: { kind: 'completed' } })
    activity(false)
    events.state('ready')
    const last = captionRows(phone.get().view).at(-1)
    assert.equal(last?.speaker, 'DSH')
    assert.match(
      last!.text,
      outcome === 'failed' ? /电脑操作未完成/ : outcome === 'unavailable' ? /尚未核实/ : /任务已完成/,
    )
    events.begin()
    const query = '好，当前结果是什么？摘要是什么？'
    const result = await events.heard(query)
    assert.equal(result, outcome)
    const reply = await events.report({ name: 'dsh_status', value: '' }, query, result)
    assert.equal(typeof reply === 'string' ? reply : reply.outcome, outcome)
  }
  assert.deepEqual(prompts, [])
})

test('绘图任务结束时，待唤醒的悬浮窗保留独立完成回执，追问、静音和换会话互不干扰', async (t) => {
  const { open, phone, append, activity, currentId, mute, readings, prompts } = fixture(t, undefined, false)
  const spoken: string[] = []
  t.mock.method(Narrator.prototype, 'speak', async ({ text }: { text: string }) => {
    spoken.push(text)
  })
  const events = await open()
  const rows = () => captionRows(phone.get().view)
  const text = '给我画个苹果吧'
  events.begin()
  events.state('waiting')
  assert.equal(await events.heard(text), 'running')
  activity(true)
  append('turn/start', { turn: 41 })
  append('user/message', {
    source: { kind: 'user', rpcId: currentId() },
    content: [{ type: 'text', text }],
  })
  append('user/message', { source: { kind: 'skydive-vision', phase: 'art' } })
  events.state('ready')
  events.begin()
  events.caption('child', '你先放首歌吧。')
  await events.heard('你先放首歌吧。')
  events.state('speaking')
  events.audible?.()
  events.caption('device', '我先放音乐。')
  const path = '/work/private-name-preview.png'
  append('tool/call', { turn: 41, step: 8, callId: 'image', name: 'read_image' })
  append('tool/result', {
    turn: 41,
    step: 8,
    meta: { path },
    message: {
      toolCallId: 'image',
      isError: false,
      content: [
        {
          type: 'image',
          attachment: {
            attachmentId: 'verified',
            mediaType: 'image/png',
            bytes: 514,
            width: 100,
            height: 100,
          },
        },
      ],
    },
  })
  append('tool/call', { turn: 41, step: 9, callId: 'show', name: 'present' })
  append('deliverables/presented', {
    turn: 41,
    callId: 'show',
    files: [{ path, description: '不得朗读图片描述' }, { path: '/work/private-name.svg' }],
  })
  append('tool/result', { turn: 41, step: 9, message: { toolCallId: 'show', isError: false, content: [] } })
  append('assistant/message', {
    turn: 41,
    message: { content: [{ type: 'text', text: '不读正文与路径 /work/private-name.png\n视觉结论：符合' }] },
  })
  append('turn/end', { turn: 41, reason: { kind: 'completed' } })
  // The running flag and the terminal event can arrive independently.
  assert.equal(rows().length, 2)
  activity(false)
  events.interrupted?.(true)
  events.recovered?.()
  mute(false)
  events.state('ready')
  await tick()
  assert.equal(phone.get().view?.state, '待唤醒')
  assert.deepEqual(rows(), [
    { speaker: '我', text: '你先放首歌吧。' },
    { speaker: 'DSH', text: '任务已完成。已交付 PNG 预览图和 SVG 文件。画面符合要求。' },
  ])
  assert.equal(readings(), 0)
  mute(true)
  assert.deepEqual(rows(), [])
  mute(false)
  assert.equal(rows().at(-1)?.speaker, 'DSH')
  events.begin()
  events.state('waiting')
  const question = '读一下刚才的摘要'
  events.caption('child', question)
  const outcome = await events.heard(question)
  assert.equal(outcome, 'complete')
  const reply = await events.report({ name: 'dsh_result', value: '' }, question, outcome)
  assert.deepEqual(reply, { outcome: 'complete', summary: '已交付 PNG 预览图和 SVG 文件。画面符合要求。' })
  events.shared?.(true)
  events.state('speaking')
  events.caption('device', '已经处理完了。')
  events.audible?.()
  events.state('ready')
  await tick()
  assert.equal(spoken.length, 0)
  assert.deepEqual(rows().at(-1), { speaker: 'DSH', text: '已交付 PNG 预览图和 SVG 文件。画面符合要求。' })
  events.begin()
  events.state('waiting')
  const repeat = '你再说一遍'
  assert.equal(await events.heard(repeat), 'complete')
  assert.equal(await events.report({ name: 'dsh_result', value: '' }, repeat, 'complete'), 'blocked')
  assert.equal(events.localOnly?.(repeat), true)
  events.state('ready')
  await tick()
  assert.deepEqual(spoken, ['本轮已结束。已交付 PNG 预览图和 SVG 文件。画面符合要求。'])
  assert.equal(prompts.length, 1)
  phone.select('B')
  assert.deepEqual(rows(), [])
})

test('完成回执不会被上一句小智的声音或文字遮挡，也不会自动多读一遍', async (t) => {
  const { open, append, activity, phone, readings } = fixture(t)
  const events = await open()
  events.begin()
  events.caption('child', '你先放首歌吧。')
  events.caption('device', '好。')
  events.audible?.()
  append('turn/start', {})
  append('user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: '整理这段说明' }] })
  append('assistant/message', { message: { content: [{ type: 'text', text: '已经整理好了。' }] } })
  append('turn/end', { reason: { kind: 'completed' } })
  assert.equal(phone.get().view?.completion, undefined)
  activity(false)
  await tick()
  assert.deepEqual(
    captionRows(phone.get().view).map((r) => r.speaker),
    ['我', '小智', 'DSH'],
  )
  assert.equal(readings(), 0)
  events.begin()
  assert.deepEqual(captionRows(phone.get().view), [])
})
