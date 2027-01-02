// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { desktopCaption } from '../src/dsh/desktop-fragment.ts'
import { desktopRequest } from '../src/dsh/desktop-request.ts'
import { siteRequest } from '../src/dsh/site-request.ts'
import { SidebarSpeech } from '../src/dsh/voice-clauses.ts'
import { CallTurn } from '../src/tasks/device/call-turn.ts'
import { previewRequest } from '../src/tasks/dsh/follow-up.ts'
import { conversation } from './conversation-fixture.ts'

function call() {
  const heard: string[] = []
  const replies: string[] = []
  const audio = Int16Array.of(2, 3, 4)
  let checks = 0
  const turn = new CallTurn({
    live: () => true,
    waitForDecision: true,
    caption() {},
    async heard(text) {
      heard.push(text)
      return undefined
    },
    report: () => 'blocked',
    async reply(_, outcome) {
      replies.push(outcome)
    },
    interrupted() {},
    async localTranscript() {
      checks++
      return '画一只小熊'
    },
  })
  turn.evidence(audio)
  return { turn, heard, replies, audio, checks: () => checks }
}

function sidebar() {
  const panel = new SidebarSpeech('ready')
  const sent: string[] = []
  const update = (phase: 'hearing' | 'waiting' | 'speaking' | 'idle', userText = '') =>
    panel.update(
      { phase, userText, typed: false },
      () => {},
      (text) => sent.push(text),
    )
  update('hearing')
  return { update, sent }
}

const pairs = [
  ['帮我用 Safari 打开', '小红书', '帮我用 Safari 打开小红书'],
  ['在小红书搜索', '纸飞机', '在小红书搜索纸飞机'],
  ['帮我打开', '计算器', '帮我打开计算器'],
  ['帮我打开……', '帮我打开……画图。', '帮我打开画图。'],
  ['在小红书上搜一下', '在小红书上搜一下纸飞机', '在小红书上搜一下纸飞机'],
  ['帮我用 Safari', '打开小红书', '帮我用 Safari打开小红书'],
  ['在小红书', '搜索纸飞机', '在小红书搜索纸飞机'],
  ['打开小红书，然后搜索', '纸飞机', '打开小红书，然后搜索纸飞机'],
  ['在小红书搜', '索纸飞机', '在小红书搜索纸飞机'],
  ['请让电脑助手打开', '计算器', '请让电脑助手打开计算器'],
] as const

test('同一轮计算器转写可在算式前或运算符后停顿，末尾问号和重复字幕不丢失', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const [first, second] of [
    ['好，在计算器上给我算', '57乘57等于多少？'],
    ['在计算器上给我算57乘', '57等于多少？'],
    ['在计算器上算57乘', '57，结果是什么？'],
    ['用计算器', '算一下三加四'],
    ['用计算器算8乘', '用计算器算8乘9'],
  ]) {
    const full = second.startsWith(first) ? second : first + second
    const { turn, heard } = call()
    const { update, sent } = sidebar()
    assert.equal(desktopCaption(first), 'other')
    assert.equal(desktopCaption(full), 'ready')
    turn.caption(first)
    turn.finish()
    update('waiting', first)
    t.mock.timers.tick(350)
    await Promise.resolve()
    assert.deepEqual(heard, [])
    assert.deepEqual(sent, [])
    assert.equal(turn.takeUnfinishedRequest(), undefined)
    turn.caption(second)
    turn.caption(second)
    update('waiting', second)
    update('speaking', second)
    t.mock.timers.tick(900)
    await turn.drain()
    turn.close()
    assert.deepEqual(heard, [full])
    assert.deepEqual(sent, [full])
  }
})

test('计算器转写在本轮撤回、改目标或混入第二项命令时丢弃不完整请求', async () => {
  for (const tail of [
    '还是不用了',
    '别算了',
    '你会算吗？',
    '打开备忘录',
    '57乘57，然后关电脑',
    '57乘57等于多少，算了',
  ]) {
    const { turn, heard } = call()
    turn.caption('在计算器上给我算')
    turn.finish()
    turn.caption(tail)
    await turn.drain()
    turn.close()
    assert.deepEqual(heard, [], tail)
  }
})

for (const [lead, tail, full] of pairs) {
  test('双入口 · 停顿和重复字幕 · ' + lead + ' / ' + tail, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { turn, heard, checks } = call()
    const { update, sent } = sidebar()
    assert.equal(desktopCaption(lead), 'lead', lead)
    assert.equal(desktopCaption(full), 'ready', full)
    turn.caption(lead)
    turn.finish()
    update('waiting', lead)
    t.mock.timers.tick(350)
    await Promise.resolve()
    assert.deepEqual(heard, [], lead)
    assert.deepEqual(sent, [], lead)
    turn.caption(tail)
    turn.caption(tail)
    update('waiting', tail)
    update('speaking', tail)
    t.mock.timers.tick(900)
    await turn.drain()
    turn.close()
    assert.deepEqual(heard, [full], full)
    assert.deepEqual(sent, [full], full)
    assert.equal(checks(), 0)
  })
}

for (const [lead, tail] of [
  ['帮我打开', '算了'],
  ['帮我打开', '允许'],
  ['帮我打开', '取消任务'],
  ['帮我用 Safari 打开', '先别打开小红书'],
  ['在小红书搜索', '撤回'],
  ['在小红书搜索', '改成计算器'],
  ['帮我打开计算器', '？'],
  ['帮我打开小红书', '不要打开小红书'],
  ['帮我打开小红书', '改成打开计算器'],
  ['帮我打开小红书', '打开计算器'],
  ['在小红书搜索纸飞机', '在小红书搜索纸飞机，还是算了'],
  ['在小红书', '停止任务'],
  ['帮我用 Safari', '别打开小红书'],
  ['帮我打开网易云音乐', '我说错了，先等等'],
  ['打开小红书', '换成打开计算器'],
  ['帮我打开计算器', '帮我打开计算器？'],
]) {
  test('双入口 · 未确认执行时撤回且拒绝 MCP 参数 · ' + lead + ' / ' + tail, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { turn, heard, replies } = call()
    const { update, sent } = sidebar()
    turn.tool(1, { name: 'dsh_chat', value: '打开小红书' })
    turn.caption(lead)
    turn.finish()
    turn.caption(tail)
    turn.caption('打开小红书')
    update('waiting', lead)
    update('waiting', tail)
    update('speaking', '打开小红书')
    t.mock.timers.tick(800)
    await turn.drain()
    turn.close()
    assert.deepEqual(heard, [], tail)
    assert.deepEqual(sent, [], tail)
    assert.deepEqual(replies, ['blocked'], tail)
  })
}

for (const [lead, tail] of [
  ['帮我打开', '网易云音乐'],
  ['打开小红书', '然后找一下海边旅游攻略，只看最近一周的'],
  ['在小红书搜索', '我该怎么做纸飞机'],
]) {
  test('双入口 · 保留完整原话交给语义层 · ' + lead + ' / ' + tail, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { turn, heard } = call()
    const { update, sent } = sidebar()
    const full = lead + tail
    assert.equal(desktopRequest(full), undefined)
    turn.caption(lead)
    turn.finish()
    turn.caption(tail)
    update('waiting', lead)
    update('waiting', tail)
    update('speaking', full)
    t.mock.timers.tick(750)
    await turn.drain()
    turn.close()
    assert.deepEqual(heard, [full])
    assert.deepEqual(sent, [full])
  })
}

for (const [parts, full] of [
  [['帮我用 Safari', '打开', '小红', '书'], '帮我用 Safari打开小红书'],
  [['在小红书', '搜索', '纸', '飞机'], '在小红书搜索纸飞机'],
  [['帮我打开', '计算', '器'], '帮我打开计算器'],
  [['帮我打开计', '帮我打开计算', '帮我打开计算器'], '帮我打开计算器'],
  [['打开小红书', '然后搜索', '纸飞机'], '打开小红书然后搜索纸飞机'],
  [['打开小红书', '然后找一下海边旅游攻略'], '打开小红书然后找一下海边旅游攻略'],
  [['打开小红书', '向下滚动', '再返回'], '打开小红书向下滚动再返回'],
  [['在小红书搜索纸', '在小红书搜索纸飞', '在小红书搜索纸飞机'], '在小红书搜索纸飞机'],
] as const) {
  test('双入口 · 流式分片和已提交后的过期前缀 · ' + parts.join(' / '), async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { turn, heard } = call()
    const { update, sent } = sidebar()
    turn.finish()
    for (const part of parts) {
      turn.caption(part)
      update('waiting', part)
      t.mock.timers.tick(80)
      await Promise.resolve()
      assert.deepEqual(heard, [])
      assert.deepEqual(sent, [])
    }
    t.mock.timers.tick(680)
    await turn.drain()
    assert.deepEqual(heard, [full])
    assert.deepEqual(sent, [full])
    for (const stale of [full, parts[0], '帮我打开']) {
      turn.caption(stale)
      update('speaking', stale)
    }
    t.mock.timers.tick(1400)
    await turn.drain()
    turn.close()
    assert.deepEqual(heard, [full])
    assert.deepEqual(sent, [full])
  })
}

for (const [prefix, delta, tail, expected] of [
  ['打开百度', 230, '搜儿童ai课程', '儿童ai课程'],
  ['打开百度。', 500, '打开百度，搜索儿童 AI 课程。', '儿童 AI 课程'],
  ['打开百度', 350, '。搜儿童AI课程。', '儿童AI课程'],
  ['打开百度搜儿童', 260, 'ai课程', '儿童ai课程'],
  ['打开百度搜索儿童', 300, '打开百度搜索儿童 AI 课程。', '儿童 AI 课程'],
  ['打开百度搜儿童ai', 280, '打开百度搜儿童 AI 课程。', '儿童 AI 课程'],
  ['打开百度，搜儿童', 250, '打开百度搜儿童ai课程', '儿童ai课程'],
  ['打开百度搜儿童ai课程', 220, '打开百度搜儿童AI课程。', '儿童AI课程'],
] as const) {
  test('双入口 · 同轮迟到的搜索词只提交一次 · ' + prefix + ' / ' + tail, async (t) => {
    const { link, actions, say } = await conversation(false, async () => assert.fail('unexpected model'))
    t.after(() => link.dispose())
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { update, sent } = sidebar()
    const replies: string[] = []
    const turn = new CallTurn({
      live: () => true,
      waitForDecision: true,
      caption() {},
      heard: say,
      report: (action, text, result) => link.report(action, text, result),
      async reply(_, status) {
        replies.push(status)
        return true
      },
      interrupted() {},
    })
    turn.tool(1, { name: 'dsh_route', value: '' })
    turn.finish()
    turn.caption(prefix)
    update('waiting', prefix)
    t.mock.timers.tick(delta)
    await Promise.resolve()
    assert.deepEqual(actions, [])
    assert.deepEqual(sent, [])
    for (const phrase of [tail, tail]) {
      turn.caption(phrase)
      update('waiting', phrase)
    }
    t.mock.timers.tick(680)
    await turn.drain()
    turn.close()
    assert.deepEqual(replies, ['running'])
    assert.equal(sent.length, 1)
    assert.deepEqual(actions, ['queue ' + sent[0]])
    const intent = desktopRequest(sent[0])
    assert.equal(intent?.kind, 'search')
    assert.equal(
      siteRequest(intent!, sent[0])?.url,
      'https://www.baidu.com/s?wd=' + encodeURIComponent(expected),
    )
  })
}

test('同轮网站口令可撤回，单独打开首页有界等待，普通应用仍快速执行', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const [text, late, wait] of [
    ['打开百度', '算了', 500],
    ['打开百度搜儿童AI', '打开百度搜成人AI课程', 310],
    ['打开百度搜儿童AI', '打开谷歌搜儿童AI课程', 310],
    ['打开百度搜儿童AI', '打开百度搜儿童 AI 课程？', 310],
    ['打开百度搜儿童AI', '打开百度搜儿童 AI 课程，然后付款', 310],
    ['打开百度搜儿童', '不要搜了', 300],
    ['打开百度', '', 680],
    ['打开计算器', '', 150],
  ] as const) {
    const { turn, heard } = call()
    const { update, sent } = sidebar()
    turn.caption(text)
    turn.finish()
    update('waiting', text)
    t.mock.timers.tick(wait)
    await Promise.resolve()
    if (late) {
      turn.caption(late)
      update('waiting', late)
      t.mock.timers.tick(800)
    }
    assert.deepEqual(sent, late ? [] : [text])
    assert.deepEqual(heard, sent)
    turn.close()
  }
})

test('单独的“帮我打开”保留作品预览，断开后的前缀不执行', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { turn, heard } = call()
  const { update, sent } = sidebar()
  const closed = sidebar()
  turn.caption('帮我打开')
  turn.finish()
  update('waiting', '帮我打开')
  closed.update('waiting', '帮我打开')
  closed.update('idle')
  t.mock.timers.tick(700)
  await turn.drain()
  turn.close()
  assert.deepEqual(heard, ['帮我打开'])
  assert.deepEqual(sent, heard)
  assert.equal(previewRequest(sent[0])?.bare, true)
  assert.deepEqual(closed.sent, [])
})

test('先到的 MCP 等待截止时，晚到的“帮我打开”前缀仍保留完整的续说窗口', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { turn, heard, replies } = call()
  turn.tool(1, { name: 'dsh_route', value: '' })
  turn.finish()
  t.mock.timers.tick(1000)
  turn.caption('帮我打开')
  t.mock.timers.tick(400)
  await Promise.resolve()
  assert.deepEqual(heard, [])
  turn.caption('计算器')
  t.mock.timers.tick(150)
  await turn.drain()
  turn.close()
  assert.deepEqual(heard, ['帮我打开计算器'])
  assert.deepEqual(replies, ['blocked'])
})

test('完整桌面口令跳过绘画语音复核，截短的“小熊”仍须核对同轮录音并清空', async () => {
  for (const text of ['在小红书搜索纸飞机', '向下滚动', '返回上一页', '小熊']) {
    const { turn, heard, checks, audio } = call()
    turn.caption(text)
    turn.finish()
    await turn.drain()
    assert.equal(checks(), text === '小熊' ? 1 : 0, text)
    assert.deepEqual(heard, [text === '小熊' ? '画一只小熊' : text])
    assert.deepEqual(Array.from(audio), [0, 0, 0])
    turn.close()
  }
})
