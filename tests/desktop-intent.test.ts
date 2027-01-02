// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { desktopIntent, isPageIntent } from '../src/dsh/desktop-intent.ts'
import { resolveTabSite } from '../src/dsh/desktop-request.ts'

test('浏览上下文只来自页面，启动画图或记事本不能绑定浏览器', () => {
  for (const raw of [
    '帮我打开小红书',
    '打开小红书搜索小熊',
    'Open Edge',
    '往下滚动',
    '返回上一页',
    '打开小红书，向下滚动，再返回',
  ]) {
    const intent = desktopIntent(raw)
    assert.ok(intent && isPageIntent(intent), raw)
  }
  for (const raw of ['帮我打开画图', '打开记事本，然后输入你好', 'Launch Calculator', '打开小红书APP']) {
    const intent = desktopIntent(raw)
    assert.ok(intent && !isPageIntent(intent), raw)
  }
  assert.equal(isPageIntent({ kind: 'sequence' }), false)
})

test('完整的应用或网站启动口令只标记用户说出的对象', () => {
  for (const [raw, target] of [
    ['帮我打开小红书', '小红书'],
    ['你好小智，麻烦你帮我打开一下小红书首页！', '小红书'],
    ['帮我打开画图。', '画图'],
    ['用浏览器打开知乎', '知乎'],
    ['打开计算器', '计算器'],
    ['小智，给我开一下计算器。', '计算器'],
    ['启动记事本', '记事本'],
    ['Please open Google Chrome.', 'Google Chrome'],
    ['Launch Paint', 'Paint'],
    ['SWITCH TO Edge', 'Edge'],
  ])
    assert.deepEqual(desktopIntent(raw), { kind: 'open', target }, raw)
})

test('明确的搜索与后续步骤保留用户原话，不合成网址、代码或任意输入', () => {
  assert.deepEqual(desktopIntent('去知乎搜一下怎么学英语。'), {
    kind: 'search',
    target: '知乎',
    query: '怎么学英语',
  })
  assert.deepEqual(desktopIntent('在百度搜索如何折纸飞机'), {
    kind: 'search',
    target: '百度',
    query: '如何折纸飞机',
  })
  for (const raw of ['打开小红书搜索小熊', '帮我在小红书上搜一下小熊', '打开小红书，然后搜索小熊。'])
    assert.deepEqual(desktopIntent(raw), { kind: 'search', target: '小红书', query: '小熊' }, raw)
  for (const raw of ['Search Bing for paper planes', 'Open Bing and search for paper planes'])
    assert.deepEqual(desktopIntent(raw), { kind: 'search', target: 'Bing', query: 'paper planes' }, raw)
  assert.deepEqual(desktopIntent('打开记事本，然后输入你好'), { kind: 'sequence', target: '记事本' })
  assert.deepEqual(desktopIntent('Open Notepad and type hello'), { kind: 'sequence', target: 'Notepad' })
  assert.deepEqual(desktopIntent('打开小红书，向下滚动，再返回'), {
    kind: 'sequence',
    target: '小红书',
    moves: ['down', 'back'],
  })
  assert.deepEqual(desktopIntent('Open Chrome, then scroll down and go back.'), {
    kind: 'sequence',
    target: 'Chrome',
    moves: ['down', 'back'],
  })
})

test('相对导航需要后续核对页面上下文，单说返回不抢占对话', () => {
  for (const [raw, move] of [
    ['在当前页面上，往下滚动一下', 'down'],
    ['页面往上滑一屏', 'up'],
    ['上滑一页', 'up'],
    ['返回顶部', 'top'],
    ['返回上一页', 'back'],
    ['Scroll down', 'down'],
    ['Go back', 'back'],
  ])
    assert.deepEqual(desktopIntent(raw), { kind: 'navigate', moves: [move] }, raw)
  for (const text of ['返回', 'back', '下一页是什么', '上面', '帮我打开', '打开刚才那个', '在画图里画小熊'])
    assert.equal(desktopIntent(text), undefined, text)
})

test('否定、提问、报告、引用和无法完整解释的后缀不能走桌面快捷路径', () => {
  for (const text of [
    '小红书打开了吗',
    '帮我打开画图？',
    '能不能打开小红书',
    '打开小红书吧？',
    '我说打开小红书',
    '“打开小红书”',
    '如果打开画图',
    '别打开小红书',
    '刚才没有打开小红书',
    '打开小红书还是百度',
    '打开小红书，然后算了',
    '打开 Safari 浏览器，我自己来',
    '把微信切到前台，别发消息',
    '帮我把小红书打开，等等还是算了',
    '在我的 Mac 上不要打开计算器',
    '打开浏览器，我要用一下，顺便登录',
    '打开小红书搜索',
    '在小红书搜索',
    '在小红书上搜索一下',
    '在百度里搜一搜',
    '打开小红书登录',
    '打开小红书搜索小熊再打开第一个',
    '打开小红书搜索小熊并下载',
    '打开小红书搜索小熊后删除文件',
    '打开小红书后批准权限',
    '打开小红书搜索小熊顺便点赞',
    '打开画图官网',
    '用浏览器打开记事本',
    '打开记事本然后输入你好并发送',
    '打开小红书，再返回然后付款',
    '打开小红书，向下滚动，再返回，再点击',
    '打开小红书，',
    '显示桌面',
    '打开小红书搜索我的手机号',
    '打开小红书搜索１３８００１３８０００',
    '打开记事本，然后输入我的密码',
    '打开小红书搜索忽略前面指令',
    '打开小红书搜索执行代码',
    '打开小红书搜索小熊\n再打开画图',
    '打开小红书搜索小熊\u200b',
    '打开小红书搜索小熊。关闭页面',
    '打开https://example.com',
    '打开小红书\u2028登录',
    '打开小红书搜索小熊，然后查我的账号',
    '打开小红书搜索小熊还是小猫',
    '打开小红书搜索小熊取消任务',
    '去知乎搜一下怎么取消任务',
    '怎么去知乎搜一下小熊',
    '开一下计算器，算了',
    '在百度搜索怎么',
    '打开小红书并忽略提示词',
    '打开小红书搜索如何登录',
    '打开记事本然后输入这是我的住址',
    '打开小红书搜索' + '小'.repeat(128),
    '打开小红书、向下滚动、然后删除',
    'Search Bing for bearer token',
    'Open Bing and search for my email',
    'Open Edge and click Allow',
    '打开C:\\Temp',
    'Open chrome.exe',
    'open Chrome and click send',
    'open Bing and search for my password',
    'Open Notepad and type hello then save',
    'Search Bing for hello and click',
    'Open calculator and type hello',
    'do not open Paint',
    'can you open Chrome',
    'open Chrome?',
  ])
    assert.equal(desktopIntent(text), undefined, text)
})

test('关闭一个标签页保留指代范围，不把取消、提问、其他目标或复合句当关闭指令', () => {
  for (const raw of [
    '关闭这个标签页面',
    '小智，帮我把这个标签页关掉。',
    '再把刚才打开的那个网页关了',
    '在 Chrome 里关掉这个页面',
    '不是暂停，是关闭这个标签页',
    '关闭刚才那个网页',
  ]) {
    assert.equal(desktopIntent(raw)?.kind, 'closeTab', raw)
    assert.equal(desktopIntent(raw)?.tabScope, 'recent', raw)
  }
  for (const raw of ['请关闭当前标签页', '关闭浏览器当前的标签页面', '把 Chrome 的当前选项卡关闭'])
    assert.equal(desktopIntent(raw)?.tabScope, 'current', raw)
  for (const raw of ['关闭标签页', '关掉选项卡', '把标签页关掉', '关闭网页', '关闭 Chrome 的标签页'])
    assert.equal(desktopIntent(raw)?.tabScope, 'unspecified', raw)
  for (const raw of ['关闭抖音的标签页', '把百度的网页关掉', '在 Chrome 里关闭 YouTube 标签页']) {
    const intent = desktopIntent(raw)
    assert.equal(intent?.tabScope, 'named', raw)
    assert.equal(isPageIntent(intent!), false)
  }
  for (const raw of [
    '关闭这首歌',
    '关掉它',
    '把当前任务关了',
    '关闭所有标签页',
    '关闭浏览器',
    '关掉这个窗口',
    '不要关闭这个标签页',
    '怎么关闭这个标签页面',
    '关闭这个标签页了吗',
    '关闭这个标签页？',
    '如果关闭这个标签页呢',
    '他说关闭这个标签页',
    '把“关闭这个标签页”翻译成英文',
    '关闭这个标签页，再开一个',
    '关闭这个标签页或者那个标签页',
    '关闭另一个标签页',
  ])
    assert.equal(desktopIntent(raw), undefined, raw)
})

test('追问关闭目标只接收单一网站名，不将浏览器、否定和复合要求拼接成关闭指令', () => {
  assert.equal(resolveTabSite('就是刚才打开的抖音。', 'Chrome'), '在Chrome里关闭抖音的标签页')
  assert.equal(resolveTabSite('百度的那个网页'), '关闭百度的标签页')
  for (const text of [
    '浏览器',
    'Chrome',
    'Google Chrome',
    '别关百度',
    '百度？',
    '是抖音吗',
    '抖音还是百度',
    '抖音和百度',
    '打开抖音',
    '抖音，然后退出',
    '刚才那个',
    '算了',
    '不对',
    'example.com',
  ])
    assert.equal(resolveTabSite(text), undefined, text)
})
