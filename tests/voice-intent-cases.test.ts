// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import type { EventEntry, SessionApi } from '../src/dsh/api.ts'
import { desktopId } from '../src/dsh/desktop-request.ts'
import type { Classify, Meaning } from '../src/dsh/intent-contract.ts'
import { NativeDialogue } from '../src/dsh/native-dialogue.ts'
import {
  abstain,
  launches,
  searches,
  wrongTask,
  spokenRequests,
  spokenDiscussion,
} from './desktop-matrix.ts'

type State = 'empty' | 'running' | 'finished' | 'stopped'
const chat: Meaning = {
  label: 'chat',
  target: 'none',
  action: '',
  detail: '',
  link: 'none',
  missing: 'none',
}
const models: Record<string, Classify> = {
  模型未响应: async () => undefined,
  模型误判闲聊: async () => chat,
}

// Keep the official transcript path intact. Record DSH operations, never the
// assistant's spoken claim that a task was sent.
async function fixture(state: State, classify: Classify, subject = '画一只小熊') {
  const sessionId = 'active'
  const entries: EventEntry[] = []
  const writes: string[] = []
  const ids: string[] = []
  const running = state === 'running'
  const snapshot = <T>(data: T) => ({ getSnapshot: () => data, subscribe: () => () => {} })
  const append = (type: string, data: unknown) =>
    entries.push({ type: 'event', event: { seq: entries.length, type, data } })
  const parts = (text: string) => [{ type: 'text', text }]
  if (state === 'stopped') {
    append('turn/start', {})
    append('user/message', { source: { kind: 'user' }, content: parts('做一个红苹果') })
    append('assistant/message', { message: { content: parts('红苹果画好了。') } })
    append('turn/end', { reason: { kind: 'completed' } })
  }
  if (state !== 'empty') {
    append('turn/start', {})
    append('user/message', { source: { kind: 'user' }, content: parts(subject) })
    if (state === 'stopped') append('turn/end', { reason: { kind: 'aborted' } })
    else {
      const object = subject.includes('杯子') ? '杯子' : '小熊'
      const answer = running ? object + '的轮廓已画好。' : '小熊的蓝色外套画好了。'
      append('assistant/message', { message: { content: parts(answer) } })
      if (!running) append('turn/end', { reason: { kind: 'completed' } })
    }
  }
  const accepted = { ok: true, value: { accepted: true } } as const
  const api: SessionApi = {
    workspaces: { list: snapshot({ items: [] }) },
    uiWorkspace: { openSession: () => assert.fail('unexpected navigation') },
    sessions: {
      list: snapshot({ byId: {} }),
      create: async () => assert.fail('unexpected new session'),
      retain(id) {
        assert.equal(id, sessionId)
        return {
          release() {},
          ready: Promise.resolve({
            sessionId,
            eventSource: snapshot({ entries }),
            session: {
              ...snapshot({ sessionId, running }),
              sessionId,
              async prompt(content, mode, _, rpcId) {
                const raw = content.map((part) => part.text).join('')
                writes.push(mode + ' ' + normalize(raw))
                ids.push(rpcId ?? '')
                return accepted
              },
              async cancel() {
                writes.push('cancel')
                return accepted
              },
              async updateQueue() {
                return assert.fail('unexpected queue mutation')
              },
            },
          }),
        }
      },
    },
    remote: { session: { state: async () => ({ ok: true, value: { running, queue: [] } }) } },
  }
  const link = new NativeDialogue(api, sessionId, undefined, {
    classify,
    note() {},
    visible: () => true,
    close: () => assert.fail('unexpected hangup'),
  })
  assert.ok(await link.connect())
  return { link, writes, ids }
}

function normalize(text: string) {
  return text.normalize('NFKC').replace(/[。.!?]+$/u, '')
}

for (const state of ['empty', 'running', 'finished', 'stopped'] as const) {
  const probes: Record<string, Classify> = {
    ...models,
    模型误判为操作: async (_, data) => wrongTask(data.speech),
  }
  for (const [scenario, model] of Object.entries(probes)) {
    for (const [category, samples, submit] of [
      ['打开和切换', launches, true],
      ['站内搜索', searches, true],
      ['否定、引述、提问和半句', abstain, false],
      ['口语化操作', spokenRequests, true],
      ['口语化讨论', spokenDiscussion, false],
    ] as const) {
      if (samples !== abstain && scenario === '模型误判为操作') continue
      test(
        '桌面语音 · ' + state + ' · ' + scenario + ' · ' + category + ' × ' + samples.length,
        async () => {
          const failures: string[] = []
          for (const speech of samples) {
            let calls = 0
            const { link, writes, ids } = await fixture(state, async (...args) => {
              calls++
              return model(...args)
            })
            try {
              link.begin()
              const result = await link.official(speech)
              const report = await link.report({ name: 'dsh_route', value: '' }, speech, result)
              const repeated = await link.official(speech)
              const count = writes.length
              // The official bot may choose a second MCP tool, possibly with
              // invented arguments. It must never generate another prompt.
              await link.report({ name: 'dsh_chat', value: '打开一个其他应用' }, speech, result)
              assert.equal(writes.length, count, speech)
              if (
                repeated !== 'blocked' ||
                (submit
                  ? calls ||
                    result !== 'running' ||
                    report !== 'running' ||
                    !desktopId(ids[0]) ||
                    writes.length !== 1 ||
                    writes[0] !== 'queue ' + normalize(speech)
                  : writes.length || report === 'running')
              )
                failures.push(speech)
            } finally {
              link.dispose()
            }
          }
          assert.equal(failures.length, 0, failures.slice(0, 6).join(' / '))
        },
      )
    }
  }
}

type SpokenRequest = {
  speech: string
  state: State
  mode: 'steer' | 'queue'
  body?: string
  desktop?: boolean
  subject?: string
}

test('普通对话和错误工具不能拿旧任务进度冒充本轮已受理', async (t) => {
  for (const speech of ['先别打开计算器', '你能操作电脑吗？', '我已经打开小红书了', '谢谢你']) {
    const { link, writes } = await fixture('running', models.模型误判闲聊)
    t.after(() => link.dispose())
    link.begin()
    const outcome = await link.official(speech)
    for (const name of ['dsh_status', 'dsh_result', 'dsh_chat', 'dsh_steer', 'dsh_cancel'] as const) {
      assert.equal(await link.report({ name, value: '' }, speech, outcome), 'blocked', speech + ' ' + name)
    }
    assert.deepEqual(writes, [])
  }
})

test('模型接手复杂场景时保留整句和约束，不能执行工具伪造的目标', async (t) => {
  for (const [speech, action, detail] of [
    ['打开网易云音乐', '打开', '网易云音乐'],
    ['我已经打开网页了，请搜索纸飞机教程', '搜索', '纸飞机教程'],
    ['请在旅行攻略页面找一下周末能去的公园，先不要订票', '找一下', '周末能去的公园'],
    ['打开小红书，然后找一下海边旅游攻略，只看最近一周的', '打开', '小红书'],
    ['帮我启动 Chrome，先不用搜东西。', '启动', 'Chrome'],
    ['帮我打开 Safari，进去之后停在首页就好。', '打开', 'Safari'],
  ]) {
    let calls = 0
    const { link, writes } = await fixture('running', async (_, data) => {
      calls++
      assert.equal(data.speech, speech)
      assert.equal(data.brief.state, 'running')
      return { ...chat, label: 'task', target: 'new', action, detail }
    })
    t.after(() => link.dispose())
    link.begin()
    const result = await link.official(speech)
    assert.equal(result, 'running', speech)
    assert.equal(calls, 1, speech)
    assert.equal(await link.report({ name: 'dsh_chat', value: '打开别的应用' }, speech, result), 'running')
    assert.deepEqual(writes, ['queue ' + normalize(speech)])
  }
})
const requests: SpokenRequest[] = [
  { speech: '你好小智，请发给 D S H，画一只小熊', body: '画一只小熊', state: 'empty', mode: 'queue' },
  { speech: '请发给 DSH，给小熊穿上外套', body: '给小熊穿上外套', state: 'running', mode: 'steer' },
  { speech: '我要画一只小熊', state: 'empty', mode: 'queue' },
  { speech: '创建一个3D小车', state: 'running', mode: 'queue' },
  { speech: '帮我画一只小熊', state: 'running', mode: 'queue' },
  { speech: '帮我给小熊穿上外套', state: 'running', mode: 'steer' },
  { speech: '给刚才的小熊画里再加一颗小星星', state: 'finished', mode: 'queue' },
  { speech: '呃，帮我把这个杯子改成红色吧。', state: 'running', mode: 'steer', subject: '画一个杯子' },
  { speech: '把背景换成浅蓝色', state: 'finished', mode: 'queue' },
  { speech: '来把当前的项目改了，把苹果给改了。', state: 'stopped', mode: 'queue' },
  { speech: '改成浅蓝色', state: 'running', mode: 'steer' },
  { speech: '往左移一点', state: 'running', mode: 'steer' },
  { speech: '做完再导出', state: 'running', mode: 'queue' },
  { speech: '能帮我打开小红书吗？', state: 'running', mode: 'queue', desktop: true },
  { speech: '打开小红书，向下滚动，再返回', state: 'empty', mode: 'queue', desktop: true },
]

for (const [scenario, model] of Object.entries(models)) {
  for (const { state, speech, mode, body, desktop, subject } of requests) {
    test(`语音转交 · ${scenario} · ${state} · ${speech}`, async (t) => {
      const { link, writes, ids } = await fixture(state, model, subject)
      t.after(() => link.dispose())
      link.begin()
      assert.equal(await link.official(speech), 'running')
      assert.equal(await link.official(speech), 'blocked')
      assert.deepEqual(writes, [mode + ' ' + normalize(body ?? speech)])
      if (desktop) assert.ok(desktopId(ids[0]))
    })
  }
}

for (const speech of [
  '先别打开小红书，等我说了再开',
  '不要把这句话发给DSH',
  '暂时不想取消任务',
  '别把当前任务关掉',
  '取消任务？',
  '那就取消吧',
  '他说：“帮我打开小红书”',
  '“画一只小熊”用英语怎么说？',
  '如果把背景换成天蓝色好看吗',
  '给小熊穿上外套好看吗',
  '帮我画一只小熊还是小猫？',
  '你能打开小红书吗？',
  '小红书打开了吗',
  '电脑助手是什么',
  '这个杯子不太好看',
  '你知道怎么画一只小熊吗',
  '对的',
  '小熊',
  '谢谢你',
]) {
  test(`语音不写入 · ${speech}`, async (t) => {
    const { link, writes } = await fixture('running', models.模型未响应)
    t.after(() => link.dispose())
    link.begin()
    await link.official(speech)
    assert.deepEqual(writes, [])
  })
}

for (const speech of ['改成浅蓝色', '往左移一点', '把刚才那句发给 DSH']) {
  test(`空会话不猜测目标 · ${speech}`, async (t) => {
    const { link, writes } = await fixture('empty', models.模型未响应)
    t.after(() => link.dispose())
    link.begin()
    await link.official(speech)
    assert.deepEqual(writes, [])
  })
}

for (const speech of ['获取 DSH 任务状态', '现在任务做成什么样子了', '现在什么状态']) {
  test(`进度查询仅返回当前回执 · ${speech}`, async (t) => {
    for (const state of ['running', 'finished'] as const) {
      const { link, writes } = await fixture(state, models.模型误判闲聊)
      t.after(() => link.dispose())
      link.begin()
      const status = state === 'running' ? 'running' : 'complete'
      assert.equal(await link.official(speech), status)
      const report = await link.report({ name: 'dsh_status', value: '' }, speech, status)
      assert.ok(typeof report === 'object')
      assert.match(report.summary, state === 'running' ? /小熊的轮廓/ : /蓝色外套/)
      assert.deepEqual(writes, [])
    }
  })
}

for (const speech of ['打断', '停一下', '取消', '先别说了']) {
  test(`插话只停播，下一句仍可续改 · ${speech}`, async (t) => {
    const { link, writes } = await fixture('running', models.模型误判闲聊)
    t.after(() => link.dispose())
    link.begin()
    assert.equal(await link.official(speech), 'stopped')
    link.begin()
    assert.equal(await link.official('改成蓝色'), 'running')
    assert.deepEqual(writes, ['steer 改成蓝色'])
  })
}

for (const speech of ['把当前任务关掉', '取消任务']) {
  test(`明确停止仅作用于正在运行的任务 · ${speech}`, async (t) => {
    for (const state of ['running', 'finished', 'empty'] as const) {
      const { link, writes } = await fixture(state, models.模型误判闲聊)
      t.after(() => link.dispose())
      link.begin()
      assert.equal(await link.official(speech), state === 'running' ? 'cancelling' : 'idle')
      assert.equal(await link.official(speech), 'blocked')
      assert.deepEqual(writes, state === 'running' ? ['cancel'] : [])
    }
  })
}
