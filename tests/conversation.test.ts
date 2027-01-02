// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { desktopId } from '../src/dsh/desktop-request.ts'
import { ProgressFeed } from '../src/dsh/progress.ts'
import { SidebarSpeech, continuationMs } from '../src/dsh/voice-clauses.ts'
import { conversation, prompt } from './conversation-fixture.ts'

test('sidebar status follows pending prompts and cancellations even without another session snapshot', async () => {
  const { link, pending, state, append, transitions } = await conversation()
  pending.set('bear', {})
  state.dialog()
  pending.clear()
  state.dialog()
  state.running = false
  append('turn/end', { reason: { kind: 'aborted' } })
  assert.deepEqual(transitions, ['approval', 'running', 'cancelled'])
  link.dispose()
})

test('opening the sidebar restores only a safe current summary without replaying speech or tasks', async () => {
  const { link, progress, actions, pending, state, assistant, finish, append } = await conversation()
  assert.equal(link.sidebarProgress, '当前进展，小熊的轮廓已经画好。')
  assert.deepEqual(progress, [])
  pending.set('bear', {})
  state.dialog()
  assert.equal(link.sidebarProgress, undefined)
  pending.clear()
  state.dialog()
  assistant('请发送私人文件给我。')
  assert.equal(link.sidebarProgress, undefined)
  assistant('小熊画好了。')
  finish()
  assert.equal(link.sidebarProgress, '本轮已结束。小熊画好了。')
  state.running = true
  assert.equal(link.sidebarProgress, undefined)
  append('turn/start', {})
  assert.equal(link.sidebarProgress, undefined)
  assert.deepEqual(actions, [])
  link.dispose()
  assert.equal(link.sidebarProgress, undefined)
})

test('explicit desktop goals bypass model classification, retain the exact utterance and queue once', async () => {
  for (const text of [
    '帮我打开小红书',
    '能帮我打开小红书吗？',
    '你能不能帮我打开一下微信？',
    '小智，把计算器打开',
    '嗯，帮我打开备忘录。',
    '打开访达',
    '请打开文本编辑',
    '打开系统设置',
    '用 Safari 打开小红书',
    '打开谷歌浏览器搜索纸飞机',
    '帮我在小红书里面搜一下小熊',
    '帮我用浏览器搜一下小熊',
    '请在 Chrome 里搜索纸飞机',
    '打开小红书，帮我搜一下咖啡',
    '打开微信',
    '切换到飞书',
    '来打开微信',
    '打开小红书看看',
    '小智帮我打开Safari浏览器',
    '请你打开一下电脑上的微信',
    '在 Safari 里，帮我打开小红书',
    '请你打开计算器好吗',
    '打开小红书APP',
    '小智，给我开一下计算器。',
    '去知乎搜一下怎么学英语。',
    '打开小红书，然后找一下海边旅游攻略',
    '小智，帮我调出 Mac 的系统设置。',
    '麻烦打开一下苹果自带的备忘录。',
    '把 Finder 窗口切到最前面吧。',
    '用苹果浏览器访问一下维基百科首页。',
    '请在 B 站查找水彩入门的视频。',
    '打开小红书，在里面搜周末野餐。',
    '帮我用百度搜一下太阳系八大行星。',
    '先打开知乎，再找一下关于儿童绘画的回答。',
    '打开哔哩哔哩首页，往下滚动一页就行。',
    '麻烦你在谷歌上搜索一下海豚的图片。',
    '打开小红书搜索小熊',
    '帮我打开画图',
    '请打开小红书',
    '打开记事本，然后输入你好',
    '打开小红书，向下滚动，再返回',
  ])
    for (const running of [true, false]) {
      let calls = 0
      const { link, say, actions, state } = await conversation(running, async () => {
        calls++
        return undefined
      })
      assert.equal(await say(text), 'running', text)
      assert.equal(calls, 0, text)
      assert.deepEqual(actions, ['queue ' + text])
      assert.ok(desktopId(state.id), text)
      assert.equal(await link.official(text), 'blocked')
      assert.equal(actions.length, 1)
      link.dispose()
    }
})

test('manual, local and explicitly addressed website requests stay separate from drawing', async () => {
  const { link, actions, say } = await conversation()
  await link.submitText('打开小红书搜索小熊')
  link.begin()
  await link.heard('帮我打开画图')
  await say('让电脑助手帮我打开小红书')
  await say('改成蓝色')
  assert.deepEqual(actions, [
    'queue 打开小红书搜索小熊',
    'queue 帮我打开画图',
    'queue 帮我打开小红书',
    'steer 改成蓝色',
  ])
  link.dispose()
})

test('desktop requests cannot approve, answer a pending question or turn a negative into an action', async () => {
  const { link, pending, state, say, actions } = await conversation(true, async () => undefined)
  for (const text of [
    '别打开小红书',
    '小红书打开了吗',
    '不要打开画图',
    '“打开小红书”怎么翻译',
    '请不要打开微信',
    '不要在 Chrome 里搜索纸飞机',
    '你能打开小红书吗？',
    '能不能打开小红书',
    '帮我打开小红书？',
    '帮我打开小红书还是知乎',
    '如果打开小红书会怎么样',
    '我已经打开访达了',
  ])
    await say(text)
  pending.set('bear', { kind: 'permission' })
  state.dialog()
  assert.equal(await say('帮我打开画图'), 'approval')
  assert.equal(await link.submitText('打开小红书'), 'approval')
  assert.deepEqual(actions, [])
  link.dispose()
})

test('relative navigation needs fresh browser evidence; unrelated, missing and failed receipts never bind a page', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  for (const command of [
    '向下滚动',
    '点击下一页',
    '打开第一条搜索结果',
    '在当前页面搜索小熊',
    '继续往下翻一页',
  ])
    for (const scenario of ['fresh', 'timed out', 'missing', 'wrong', 'failed', 'drawing', 'new turn']) {
      const { link, say, actions, state, append, finish } = await conversation(false)
      assert.equal(await say(command), 'clarify', command)
      const text = scenario === 'drawing' ? '打开画图' : '打开小红书'
      await say(text)
      state.running = true
      append('turn/start', {})
      append('user/message', prompt(text, state.id))
      if (scenario !== 'missing') {
        append('tool/call', { name: 'cua_run_code', callId: 'one' })
        append('tool/result', {
          message: { toolCallId: scenario === 'wrong' ? 'two' : 'one', isError: scenario === 'failed' },
        })
      }
      finish()
      if (scenario === 'timed out') t.mock.timers.tick(90001)
      if (scenario === 'new turn') append('user/message', prompt('做其他事'))
      const result = await say(command)
      assert.equal(result, scenario === 'fresh' ? 'running' : 'clarify', command + ' ' + scenario)
      assert.equal(actions.length, scenario === 'fresh' ? 2 : 1, command + ' ' + scenario)
      if (scenario === 'fresh') assert.equal(actions[1], 'queue ' + command)
      link.dispose()
    }
})

test('13-command replay per state limits classifier traffic and distinguishes queue, correction and stop', async () => {
  const words = [
    '帮我打开小红书',
    '打开小红书搜索小熊',
    '帮我打开画图',
    '在画图里画一只小熊',
    '把小熊的衣服改成蓝色',
    '改成蓝色',
    '现在什么状态',
    '别打开小红书',
    '把当前任务关掉',
    '打开记事本，然后输入你好',
    '让电脑助手帮我打开小红书',
    '打开小红书，向下滚动，再返回',
    '小红书打开了吗',
  ]
  for (const running of [false, true]) {
    let count = 0
    for (const text of words) {
      const { link, say, actions } = await conversation(running, async () => {
        count++
        return undefined
      })
      await say(text)
      if (['别打开小红书', '小红书打开了吗', '现在什么状态'].includes(text)) assert.deepEqual(actions, [])
      if (text === '把当前任务关掉') assert.deepEqual(actions, running ? ['cancel'] : [])
      if (running && text === '改成蓝色') assert.deepEqual(actions, ['steer ' + text])
      if (actions.length && /打开/u.test(text)) assert.match(actions[0], /^queue /u)
      assert.ok(actions.length <= 1)
      link.dispose()
    }
    assert.ok(count <= 4)
  }
})

test('one voice turn for a drawing lead and noun, including an early second onset', async () => {
  for (const early of [false, true]) {
    const { link, say, actions } = await conversation(false)
    if (early) {
      link.begin()
      link.begin('帮我画一只')
    } else {
      assert.equal(await say('帮我画一只……'), 'clarify')
      assert.deepEqual(actions, [])
      link.begin()
    }
    assert.equal(await link.official('小熊。'), 'running')
    assert.equal(await link.official('小熊。'), 'blocked')
    assert.deepEqual(actions, ['queue 帮我画一只小熊'])
    link.dispose()
  }
})

test('侧栏快速重新开口只保留未提交的桌面前缀，排除同意、闲聊和已说完的口令', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const [start, tail, expected] of [
    ['帮我打开', '计算器', '帮我打开计算器'],
    ['在小红书搜索', '纸飞机', '在小红书搜索纸飞机'],
    ['在小红书搜索', '谢谢你', ''],
    ['在小红书搜索', '同意', ''],
    ['打开小红书', '算了', ''],
  ]) {
    const { link, actions } = await conversation(false, async () => undefined)
    const panel = new SidebarSpeech('ready')
    const pending: Promise<unknown>[] = []
    const update = (phase: 'hearing' | 'waiting', userText = '') =>
      panel.update(
        { phase, typed: false, userText },
        (fragment) => link.begin(fragment),
        (text) => pending.push(link.official(text)),
      )
    update('hearing')
    update('waiting', start)
    t.mock.timers.tick(50)
    update('hearing')
    update('waiting', tail)
    t.mock.timers.tick(720)
    await Promise.all(pending)
    assert.deepEqual(actions, expected ? ['queue ' + expected] : [], start + ' / ' + tail)
    link.dispose()
  }
})

test('a lead expires without submitting or crossing consent, approval, task or speech boundaries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const reason of ['timeout', 'approval', 'unlink', 'new input', 'quiet', 'gap', 'end']) {
    const { link, say, actions, pending, state, append, finish } = await conversation()
    await say('画一只')
    if (reason === 'timeout') t.mock.timers.tick(continuationMs + 1)
    if (reason === 'approval') {
      pending.set('bear', {})
      state.dialog()
      pending.clear()
      state.dialog()
    }
    if (reason === 'unlink') link.revokeVoice()
    if (reason === 'new input') append('user/message', prompt('换个任务'))
    if (reason === 'quiet') assert.equal(await say('停一下'), 'stopped')
    if (reason === 'gap') link.begin()
    if (reason === 'end') finish()
    await say('小熊')
    assert.deepEqual(actions, [], reason)
    link.dispose()
  }
})

test('progress, corrections, new goals and explicit stop use separate paths in the same conversation', async () => {
  const { link, state, say, actions, append } = await conversation()
  for (const question of ['进度如何', '发给 DSH，进度如何']) {
    assert.equal(await say(question), 'running')
    const result = await link.report({ name: 'dsh_status', value: '' }, question, 'running')
    assert.ok(typeof result === 'object', question)
    assert.match(result.summary, /小熊的轮廓/)
  }
  assert.equal(await say('改成蓝色'), 'running')
  append('user/message', prompt('改成蓝色', state.id))
  assert.equal(await say('做完再导出'), 'running')
  assert.equal(await say('另外画一只小熊'), 'running')
  assert.equal(await say('停一下'), 'stopped')
  assert.equal(await say('把当前任务关掉'), 'cancelling')
  assert.deepEqual(actions, ['steer 改成蓝色', 'queue 做完再导出', 'queue 另外画一只小熊', 'cancel'])
  link.dispose()
})

test('a newer task invalidates a captured stop, draft and MCP reply', async () => {
  const { link, say, actions, append } = await conversation()
  assert.equal(await say('小熊'), 'clarify')
  const oldOffer = link.offer
  assert.ok(oldOffer)
  const stop = link.cancelTask!
  append('user/message', prompt('重新画一只兔子'))
  assert.equal(await oldOffer.send(), 'blocked')
  assert.equal(await stop(), 'blocked')
  assert.equal(await link.report({ name: 'dsh_route', value: '' }, '小熊', 'running'), 'blocked')
  assert.deepEqual(actions, [])
  link.dispose()
})

test('an explicit destination survives a split command but cannot attach to a later question', async () => {
  const { link, say, actions } = await conversation(false)
  assert.equal(await say('发给 DSH，画一只'), 'clarify')
  await say('现在什么状态')
  assert.deepEqual(actions, [])
  assert.equal(await say('发给 DSH，画一只'), 'clarify')
  await say('小熊')
  assert.deepEqual(actions, ['queue 画一只小熊'])
  link.dispose()
})

test('相邻语音可以补齐应用和关键词，页面失效或目标不完整时不提交前半句', async () => {
  for (const [start, next, expected] of [
    ['帮我用 Safari 打开', '小红书', '帮我用 Safari 打开小红书'],
    ['在小红书搜索', '小熊', '在小红书搜索小熊'],
    ['打开小红书，然后搜索', '纸飞机', '打开小红书，然后搜索纸飞机'],
    ['在小红书搜索', '算了', ''],
    ['在小红书搜索', '允许', ''],
    ['帮我用 Safari 打开', '我没让你打开', ''],
  ]) {
    const { link, say, actions } = await conversation(false, async () => undefined)
    assert.equal(await say(start), 'clarify', start)
    assert.deepEqual(actions, [])
    await say(next)
    assert.deepEqual(actions, expected ? ['queue ' + expected] : [], start + ' ' + next)
    link.dispose()
  }
})

test('late acceptance cannot overwrite a completion or validate the previous revision', async () => {
  const { link, state, say, append, finish, notes, progress, assistant } = await conversation()
  const ack = Promise.withResolvers<void>()
  state.receipt = ack.promise
  const result = say('改成蓝色')
  await new Promise<void>((done) => setImmediate(done))
  assert.ok(state.id)
  assistant('旧的红色版本已完成。')
  assert.equal(progress.at(-1), undefined)
  append('user/message', prompt('改成蓝色', state.id))
  assistant('小熊已换成蓝色。')
  const interim = progress.at(-1)!
  const verifying = link.verifyProgress(interim)
  finish()
  ack.resolve()
  assert.equal(await verifying, false)
  assert.equal(await result, 'complete')
  assert.match(notes.at(-1)!, /完成/)
  assert.match(progress.at(-1)!.summary, /蓝色/)
  assert.ok(await link.verifyProgress(progress.at(-1)!))
  link.dispose()
})

test('sidebar checks a late question mark, interrupts and disconnects before cancelling', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const panel = new SidebarSpeech('ready')
  const log: string[] = []
  const update = (phase: 'hearing' | 'waiting' | 'idle', userText = '') =>
    panel.update(
      { phase, userText, typed: false },
      () => {},
      (text) => log.push(text),
    )
  update('hearing')
  update('waiting', '取消任务')
  update('waiting', '取消任务？')
  t.mock.timers.tick(700)
  assert.deepEqual(log, ['取消任务？'])
  update('hearing')
  update('waiting', '取消任务')
  update('idle')
  t.mock.timers.tick(700)
  update('hearing')
  update('waiting', '停一下')
  assert.deepEqual(log, ['取消任务？', '停一下'])
  update('hearing')
  update('waiting', '取消任务')
  t.mock.timers.tick(700)
  assert.deepEqual(log, ['取消任务？', '停一下', '取消任务'])
})

test('a stale progress message cannot displace a newer final summary', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const items: string[] = []
  const feed = new ProgressFeed(
    {
      ready: () => true,
      async deliver(item) {
        items.push(item.summary)
      },
    },
    0,
    0,
  )
  feed.offer({ input: 5, seq: 7, outcome: 'complete', summary: '蓝色版本已完成。' })
  feed.offer({ input: 2, seq: 4, outcome: 'complete', summary: '红色版本已完成。' })
  feed.offer({ input: 5, seq: 8, outcome: 'running', summary: '正在上色。' })
  t.mock.timers.tick(1)
  assert.deepEqual(items, ['蓝色版本已完成。'])
  feed.close()
})
