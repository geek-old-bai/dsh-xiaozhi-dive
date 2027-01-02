// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { XiaozhiService } from '#core/service.ts'
import { controller } from '#core/ui/controller.ts'
import { desktopId, desktopRequest } from '../src/dsh/desktop-request.ts'
import { siteRequest } from '../src/dsh/site-request.ts'
import { SidebarSpeech } from '../src/dsh/voice-clauses.ts'
import { CallTurn } from '../src/tasks/device/call-turn.ts'
import { conversation } from './conversation-fixture.ts'

type Session = Awaited<ReturnType<typeof conversation>>
type Device = Parameters<XiaozhiService['callCurrent']>[0]

// Use the Client controller's real snapshots. A corrected caption may have
// been appended to the previous text before the Dive listener sees it.
async function sidebar(t: TestContext, { link }: Session) {
  const life = new AbortController()
  let events!: Device
  const core = {
    readSettings: () => ({}),
    checkVoiceRoutes: async () => ({ ok: true }),
    prepareVoice: async () => {},
    observe() {},
    callCurrent(device: Device) {
      events = device
      return { start: async () => device.state('ready'), close() {} }
    },
  }
  const panel = controller(core as unknown as XiaozhiService, life.signal)
  const speech = new SidebarSpeech(panel.snapshot().phase)
  const deliveries: Promise<unknown>[] = []
  const unsubscribe = panel.subscribe((snapshot) =>
    speech.update(
      snapshot,
      (fragment) => link.begin(fragment),
      (text) => {
        deliveries.push(link.official(text))
      },
    ),
  )
  t.after(() => {
    speech.clear()
    unsubscribe()
    life.abort()
  })
  await panel.start()
  assert.equal(panel.snapshot().phase, 'ready')
  return {
    begin() {
      events.begin()
      events.state('hearing')
    },
    caption(text: string) {
      events.caption('child', text)
    },
    finish() {
      events.state('waiting')
    },
    async drain() {
      events.state('speaking')
      events.caption('device', '好的')
      events.state('ready')
      await Promise.all(deliveries.splice(0))
    },
  }
}

function robot(t: TestContext, { link }: Session) {
  let turn: CallTurn
  t.after(() => turn?.close())
  return {
    begin() {
      link.begin()
      turn = new CallTurn({
        live: () => true,
        waitForDecision: true,
        caption() {},
        heard: (text) => link.official(text),
        report: (action, text, result) => link.report(action, text, result),
        async reply() {
          return true
        },
        interrupted() {},
      })
      turn.tool(1, { name: 'dsh_route', value: '' })
    },
    caption(text: string) {
      turn.caption(text)
    },
    finish() {
      turn.finish()
    },
    async drain() {
      await turn.drain()
      turn.close()
    },
  }
}

async function fixture(t: TestContext, channel: typeof sidebar | typeof robot) {
  const classified: string[] = []
  const session = await conversation(false, async (_, input) => {
    classified.push(input.speech)
    return 'chat'
  })
  t.after(() => session.link.dispose())
  const input = await channel(t, session)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  async function speak(parts: readonly string[], early: boolean) {
    input.begin()
    if (!early) input.finish()
    for (const [i, part] of parts.entries()) {
      if (i > 0) {
        t.mock.timers.tick(230)
        await Promise.resolve()
        assert.deepEqual(session.actions, [], 'premature dispatch')
      }
      input.caption(part)
    }
    if (early) input.finish()
    t.mock.timers.tick(800)
    await input.drain()
    t.mock.timers.tick(1200)
    assert.deepEqual(classified, [], 'unexpected model request')
  }
  function check(term: string) {
    assert.equal(session.actions.length, 1)
    assert.ok(desktopId(session.state.id))
    const [action] = session.actions
    assert.match(action, /^queue /u)
    const text = action.slice('queue '.length)
    const intent = desktopRequest(text)
    assert.equal(intent?.kind, 'search')
    const site = siteRequest(intent!, text)
    assert.equal(site?.query, term)
    assert.equal(site?.url, 'https://www.baidu.com/s?wd=' + encodeURIComponent(term))
  }
  return { speak, check, actions: session.actions }
}

for (const [entry, channel] of [
  ['侧栏', sidebar],
  ['悬浮机器人', robot],
] as const) {
  for (const early of [true, false]) {
    const stage = entry + (early ? ' · 讲话中' : ' · 等待时')
    for (const [parts, term] of [
      [['打开百度搜儿童ai', '打开百度搜儿童 AI 课程。'], '儿童 AI 课程'],
      [['打开百度搜', '打开百度，搜儿童AI课程。'], '儿童AI课程'],
      [['打开百度。', '打开百度，搜索儿童 AI 课程。'], '儿童 AI 课程'],
      [['打开百度搜儿童', '儿童ai课程'], '儿童ai课程'],
      [['打开百度搜儿童ai课程', '儿童 AI 课程'], '儿童 AI 课程'],
      [['打开百度搜儿童AI', 'AI课程'], '儿童AI课程'],
      [['打开百度搜', '搜一下儿童AI课程'], '儿童AI课程'],
      [['打开百度搜，', '搜救犬'], '搜救犬'],
      [['打开百度搜儿童ai课程', '搜儿童 AI 课程。'], '儿童 AI 课程'],
      [['打开百度搜儿童', '搜索儿童 AI 课程。'], '儿童 AI 课程'],
      [['打开百度搜儿童', '儿童AI课程', '儿童AI课程'], '儿童AI课程'],
      [['打开百度', '搜儿童AI课程', '搜儿童AI课程'], '儿童AI课程'],
    ] as const) {
      test(stage + ' · 只提交一次 · ' + parts.join(' / '), async (t) => {
        const { speak, check } = await fixture(t, channel)
        await speak(parts, early)
        check(term)
      })
    }
    for (const parts of [
      ['打开百度搜儿童ai课程', '打开百度搜儿童AI课程撤回'],
      ['打开百度搜儿童ai', '打开百度搜儿童 AI 课程 撤回'],
      ['打开百度搜儿童', '搜成人课程'],
      ['打开百度搜儿童', '搜儿童ai课程，等一下'],
      ['打开百度搜儿童ai课程', '打开百度搜儿童AI课程改成儿童编程'],
      ['打开百度搜儿童ai课程', '打开百度搜儿童AI课程我说错啦'],
      ['打开百度搜', '我很难过'],
      ['打开百度搜儿童', '我需要帮助'],
      ['打开百度搜。请陪陪我'],
      ['打开百度搜，等一下'],
      ['打开百度搜', '停一下'],
    ]) {
      test(stage + ' · 禁止转发且不污染下一轮 · ' + parts.join(' / '), async (t) => {
        const { speak, check, actions } = await fixture(t, channel)
        await speak(parts, early)
        assert.deepEqual(actions, [])
        await speak(['打开百度搜纸飞机'], early)
        check('纸飞机')
      })
    }
  }
}
