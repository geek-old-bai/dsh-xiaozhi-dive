// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { desktopIntent } from '../src/dsh/desktop-intent.ts'
import { desktopRequest } from '../src/dsh/desktop-request.ts'
import { searchGuard } from '../src/dsh/search-safety.ts'
import { siteRequest, validSiteRequest } from '../src/dsh/site-request.ts'
import { VoiceClauses } from '../src/dsh/voice-clauses.ts'
import { conversation } from './conversation-fixture.ts'

const privateTopics = ['我很难过', '我需要帮助', '请陪陪我', '小智，我有点难过']
const withdrawn = ['等一下', '停一下', '撤回', '打断一下', '我说错了', '先等等', '先别搜了', '取消任务']

test('搜索主题保护覆盖原话、标点、转交、浏览器和相对搜索，不允许模型或 MCP 重发', async (t) => {
  const classified: string[] = []
  const { say, link, actions } = await conversation(true, async (_, input) => {
    classified.push(input.speech)
    return 'task'
  })
  t.after(() => link.dispose())
  for (const topic of [...privateTopics, ...withdrawn]) {
    for (const text of [
      '打开百度搜' + topic,
      '打开百度搜。' + topic,
      '用 Chrome 打开百度。搜一下，' + topic,
      '在小红书里搜索，' + topic,
      '在当前页面搜索' + topic,
      '用浏览器查一下' + topic,
      '搜索，' + topic,
      'Search Bing for ' + topic,
      '发给 DSH，打开百度搜。' + topic,
      '打开百度搜，' + topic + '，交给电脑助手',
    ]) {
      assert.equal(searchGuard(text), privateTopics.includes(topic) ? 'private' : 'withdrawn', text)
      assert.equal(desktopIntent(text), undefined, text)
      assert.equal(desktopRequest(text), undefined, text)
      const result = await say(text)
      assert.equal(result, 'blocked', text)
      assert.equal(link.offer, undefined)
      assert.equal(await link.report({ name: 'dsh_route', value: '' }, text, result), 'blocked')
      assert.equal(await link.report({ name: 'dsh_chat', value: '打开百度' }, text, result), 'blocked')
    }
    assert.equal(
      validSiteRequest({
        site: 'baidu',
        browser: 'auto',
        query: topic,
        url: 'https://www.baidu.com/s?wd=' + encodeURIComponent(topic),
      }),
      false,
    )
  }
  assert.deepEqual(classified, [])
  assert.deepEqual(actions, [])
  assert.equal(await say('把上一句发给 DSH'), 'clarify')
  assert.deepEqual(actions, [])
})

test('附加阅读要求、口头撤回及本机和文字入口均不泄漏保护主题', async (t) => {
  const classified: string[] = []
  const { say, link, actions } = await conversation(false, async (_, input) => {
    classified.push(input.speech)
    return 'task'
  })
  t.after(() => link.dispose())
  for (const text of [
    '打开百度搜，我需要帮助查看前三页',
    '打开百度搜。搜一下，等一下',
    '在百度搜儿童AI课程撤回',
    '打开百度搜儿童 AI 课程 我说错啦',
    '小智，帮我在百度搜索我很难过可以吗？',
    '打开百度搜，我有点难过，打开第一条结果',
    '打开百度搜。你好小智我需要帮助',
    '发给 DSH，打开百度搜，密码123456',
    '发给 DSH，在百度查一下密码123456',
    '发给 DSH，在当前页面查找密码123456',
    '发给 DSH，用浏览器找一下密码123456',
    '发给电脑助手，请在小红书搜索我的手机号13812345678',
  ]) {
    assert.equal(await say(text), 'blocked', text)
    link.begin()
    await link.heard(text)
    assert.equal(await link.submitText(text), 'blocked', text)
    assert.equal(await link.submitText(text, true), 'blocked', text)
  }
  assert.deepEqual(classified, [])
  assert.deepEqual(actions, [])
})

test('相邻语音轮次只在有效的未完成搜索中处理撤回，明确打断与取消保持原有语义', async (t) => {
  const classified: string[] = []
  const { say, link, actions } = await conversation(true, async (_, input) => {
    classified.push(input.speech)
    return 'task'
  })
  t.after(() => link.dispose())
  for (const topic of ['我很难过', '我需要帮助', '请陪陪我', '撤回', '我说错了', '先别搜了']) {
    assert.equal(await say('打开百度搜'), 'clarify')
    assert.equal(await say(topic), 'blocked', topic)
  }
  for (const quiet of ['等一下', '停一下', '打断一下']) {
    assert.equal(await say('打开百度搜'), 'clarify')
    assert.equal(await say(quiet), 'stopped', quiet)
  }
  assert.deepEqual(actions, [])
  assert.equal(await say('打开百度搜'), 'clarify')
  assert.equal(await say('取消任务'), 'cancelling')
  assert.deepEqual(actions, ['cancel'])
  assert.deepEqual(classified, [])
  const clauses = new VoiceClauses()
  clauses.hold('打开百度搜', 1, 5)
  clauses.begin(2, 6)
  assert.equal(clauses.take('撤回', 2, 6), undefined)
  clauses.hold('打开百度搜', 2, 6)
  clauses.begin(4, 6)
  assert.equal(clauses.take('撤回', 4, 6), undefined)
})

test('搜索动词只在空主题的口头重新起头时合并一次，保留关键词与 DSH 原话', async (t) => {
  assert.equal(searchGuard('查一下文件夹路径'), undefined)
  const { say, link, actions } = await conversation(false)
  t.after(() => link.dispose())
  for (const [speech, term] of [
    ['打开百度搜，搜一下儿童AI课程。', '儿童AI课程'],
    ['打开百度搜。搜儿童ai课程。', '儿童ai课程'],
    ['在百度搜索，搜一下，儿童 AI 课程', '儿童 AI 课程'],
    ['打开百度搜，搜救犬', '搜救犬'],
    ['打开百度搜，搜狐视频', '搜狐视频'],
    ['在百度搜索如何撤回', '如何撤回'],
    ['打开百度搜，等一下的英文', '等一下的英文'],
    ['打开百度搜儿童 AI 课程', '儿童 AI 课程'],
  ]) {
    assert.equal(searchGuard(speech), undefined, speech)
    const intent = desktopRequest(speech)
    assert.equal(intent?.query, term, speech)
    assert.equal(
      siteRequest(intent!, speech)?.url,
      'https://www.baidu.com/s?wd=' + encodeURIComponent(term),
    )
  }
  const spoken = '打开百度搜，搜一下儿童AI课程。'
  assert.equal(await say(spoken), 'running')
  assert.deepEqual(actions, ['queue ' + spoken])
})
