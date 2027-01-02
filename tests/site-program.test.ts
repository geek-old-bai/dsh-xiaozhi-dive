// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { siteProgram } from '../src/dsh/site-program.ts'
import { type SiteRequest, validSiteRequest } from '../src/dsh/site-request.ts'

const home: SiteRequest = { site: 'xiaohongshu', url: 'https://www.xiaohongshu.com/', browser: 'auto' }
const query = '纸飞机'
const searches: SiteRequest[] = [
  {
    site: 'xiaohongshu',
    browser: 'Chrome',
    query,
    url: 'https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent(query),
  },
  { site: 'baidu', browser: 'auto', query, url: 'https://www.baidu.com/s?wd=' + encodeURIComponent(query) },
  {
    site: 'bilibili',
    browser: 'Edge',
    query,
    url: 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(query),
  },
]
function fixture(req = home, mac = false) {
  const id = mac
    ? 'com.google.Chrome'
    : req.browser === 'Edge'
      ? 'C:\\Edge\\msedge.exe'
      : 'C:\\Chrome\\chrome.exe'
  const browser = { id, isRunning: true, displayName: mac ? 'Google Chrome' : 'browser' }
  const view = {
    windowId: 'w',
    title: 'Private',
    bounds: { x: 0, y: 0, width: 900, height: 800 },
    isOnScreen: true,
  }
  const s = {
    apps: [browser],
    windows: [view],
    lock: false,
    denied: false,
    writes: [] as string[],
    current: '',
    submitted: false,
    opened: false,
    change: (tree: string) => tree,
    alter: () => {},
    afterWrite: () => {},
    afterOpen: () => {},
    afterKey: () => {},
    confirmed: true,
    hideResults: false,
    login: false,
    reads: 0,
    throwOnWrite: false,
  }
  function tree() {
    const old = 'Private'
    const tab = s.submitted ? 'New Page' : 'New Tab'
    const addr = s.opened ? s.current : 'https://example.invalid/'
    const focus = s.opened && !s.submitted ? ' focused' : ''
    const fields = s.opened ? ['  - [8] TabItem selected=true "' + tab + '" bounds=[200,0,150,20]'] : []
    const rows = [
      '- [1] Window "Browser" bounds=[0,0,900,800]',
      '  - [2] Tab bounds=[0,0,900,40]',
      '    - [3] TabItem selected=' + String(!s.opened) + ' "' + old + '" bounds=[10,0,150,20]',
      ...fields.map((t) => '  ' + t),
      '    - [4] Button "New Tab" patterns=["Invoke"] bounds=[360,0,50,25]',
      '  - [5] ToolBar bounds=[0,40,900,45]',
      '    - [6] Edit' +
        focus +
        ' valueWritable=true "Address and search bar" = ' +
        JSON.stringify(addr) +
        ' patterns=["Value"] bounds=[10,45,780,30]',
      '  - [7] Document "' + (s.opened ? tab : old) + '" bounds=[0,90,900,700]',
      '    - [9] ToolBar bounds=[2,120,880,40]',
      '      - [10] Edit valueWritable=true "Address and search bar" = "" bounds=[20,130,300,20]',
      '    - [11] Button "New Tab" bounds=[40,180,200,40]',
    ]
    if (s.login) rows.push('    - [12] Text "请先登录" bounds=[60,270,100,30]')
    if (s.submitted && !s.hideResults && req.query)
      rows.push(
        '    - [13] Edit "搜索" = "' + query + '" bounds=[20,220,100,40]',
        '    - [14] Hyperlink "' + query + '折法" bounds=[80,320,200,30]',
        '    - [15] Hyperlink "制作纸飞机" bounds=[80,380,200,30]',
      )
    let value = rows.join('\n')
    if (mac)
      value =
        'AX scope=window offsets=UTF-16 bounds=global-points\n' +
        value
          .replace(
            /\] (Window|Button|Tab|TabItem|ToolBar|Edit|Document)\b/gu,
            (_, type: string) =>
              '] AX' +
              ({
                Tab: 'TabGroup',
                TabItem: 'RadioButton',
                ToolBar: 'Toolbar',
                Edit: 'TextField',
                Document: 'WebArea',
              }[type] ?? type),
          )
          .replace(' = ""', ' value=""') +
        '\n- AXMenuBar\n  - AXMenuBarItem "Menu"\nMenu contents omitted; request includeMenus=true to expand.'
    return s.change(value)
  }
  function submit() {
    s.submitted = true
    s.writes.push('confirm')
    s.afterKey()
    return { dispatched: true }
  }
  const win = {
    windowId: 'w',
    getAccessibilityTree() {
      s.reads++
      return tree()
    },
    listActions(id: string) {
      return id === '6' ? (s.confirmed ? ['AXConfirm'] : []) : [mac ? 'AXPress' : 'Invoke.Invoke']
    },
    performAction(id: string, kind: string) {
      if (mac && id === '6' && kind === 'AXConfirm') return submit()
      s.writes.push('new:' + id + ':' + kind)
      s.opened = true
      s.afterOpen()
      return { dispatched: true }
    },
    setValue(id: string, value: string) {
      s.writes.push('write:' + id + ':' + value)
      s.current = value
      s.afterWrite()
      if (s.throwOnWrite) throw Error('Private detail')
      return { dispatched: true }
    },
    pressKey(key: string) {
      if (mac || key !== 'Enter') throw Error('Wrong scope')
      return submit()
    },
  }
  const cua = {
    getCapabilities: () => ({
      platform: mac ? 'macos' : 'windows',
      sessionLocked: s.lock,
      permissions: { accessibility: true },
      methods: [
        'listApps',
        'getApp',
        'listWindows',
        'getState',
        'setValue',
        'listActions',
        'performAction',
        'pressKey',
      ],
      keyboard: mac ? ['app'] : ['window'],
    }),
    listApps: () => s.apps,
    getApp: (selector: string) => {
      if (s.denied || selector !== id) throw Error('Private')
      return { getWindows: () => s.windows, getWindow: () => win }
    },
  }
  const run = async () => {
    const out: string[] = []
    await runInNewContext('(async()=>{' + siteProgram(req) + '})()', {
      cua,
      inspect: (v: string) => out.push(v),
      setTimeout: (fn: () => void) => {
        s.alter()
        fn()
      },
    })
    assert.equal(out.length, 1)
    assert.match(out[0], /^XZSITE_[a-z]+_END$/u)
    return out[0]
  }
  return { s, run }
}

test('Chrome、Edge 和唯一浏览器自动选择均只提交受限站点 URL，不触碰网页同名输入框', async () => {
  for (const req of [home, ...searches]) {
    assert.ok(validSiteRequest(req))
    const { s, run } = fixture(req)
    assert.equal(await run(), req.query ? 'XZSITE_results_END' : 'XZSITE_opened_END')
    assert.deepEqual(s.writes, ['new:4:Invoke.Invoke', 'write:6:' + req.url, 'confirm'])
  }
  for (const url of [
    'http://www.xiaohongshu.com/',
    'https://www.xiaohongshu.com.fake/',
    'javascript:alert(1)',
    'https://localhost/',
  ])
    assert.throws(() => siteProgram({ ...home, url }))
  assert.throws(() => siteProgram({ ...searches[0], query: '不同' }))
})
test('Mac 必须向地址栏元素发送 AXConfirm，绝不调用应用级按键', async () => {
  for (const confirmed of [false, true]) {
    const { s, run } = fixture(home, true)
    s.confirmed = confirmed
    assert.equal(await run(), confirmed ? 'XZSITE_opened_END' : 'XZSITE_unsupported_END')
    assert.deepEqual(s.writes, confirmed ? ['new:4:AXPress', 'write:6:' + home.url, 'confirm'] : [])
  }
})
test('未运行、歧义窗口、权限拒绝、页面伪造控件及无法确认的工具栏均不派发', async () => {
  for (const mode of ['none', 'multiple', 'popup', 'denied', 'lock', 'spoof', 'truncated', 'disabled']) {
    const { s, run } = fixture()
    if (mode === 'none') s.apps = []
    if (mode === 'multiple') s.apps.push({ ...s.apps[0], id: 'msedge.exe' })
    if (mode === 'popup') s.windows.push({ ...s.windows[0], windowId: 'other' })
    if (mode === 'denied') s.denied = true
    if (mode === 'lock') s.lock = true
    if (mode === 'spoof') s.change = (t) => t.replace('Address and search bar', 'Other')
    if (mode === 'truncated') s.change = (t) => t + '\nAccessibility tree truncated'
    if (mode === 'disabled') s.change = (t) => t.replace('Button "New Tab"', 'Button disabled "New Tab"')
    const status = await run()
    assert.match(status, ['none', 'spoof'].includes(mode) ? /unsupported/ : /blocked|ambiguous/, mode)
    assert.deepEqual(s.writes, [])
  }
})
test('新标签未出现、地址栏已有输入、焦点移动、切窗或撤销访问均停止，不能回退或重派', async () => {
  for (const mode of ['old', 'draft', 'form', 'changed', 'lock', 'gone']) {
    const { s, run } = fixture()
    s.afterOpen = () => {
      if (mode === 'old') s.opened = false
      if (mode === 'draft') s.current = 'other'
      if (mode === 'form')
        s.change = (t) =>
          t.replace('[6] Edit focused', '[6] Edit').replace('[10] Edit', '[10] Edit focused')
      if (mode === 'changed') s.windows[0].windowId = 'other'
      if (mode === 'lock') s.lock = true
      if (mode === 'gone') s.change = (t) => t.replace('Address and search bar', 'Other')
    }
    assert.match(await run(), /changed|unverified|blocked/, mode)
    assert.deepEqual(s.writes, ['new:4:Invoke.Invoke'])
  }
})
test('写值后须回读 URL、焦点与地址栏 ID；动作异常不给模型重试', async () => {
  for (const mode of ['url', 'focus', 'id', 'exception']) {
    const { s, run } = fixture()
    s.afterWrite = () => {
      if (mode === 'url') s.current += 'bad'
      if (mode === 'focus') s.change = (t) => t.replace(' focused', '')
      if (mode === 'id') s.change = (t) => t.replace('[6] Edit', '[80] Edit')
      if (mode === 'exception') s.throwOnWrite = true
    }
    assert.match(await run(), /changed|unverified/)
    assert.equal(s.writes.length, 2)
  }
})
test('拒绝把重定向、登录、查询词不符和空结果当作结果列表', async () => {
  for (const mode of ['login', 'redirect', 'wrong', 'empty', 'pending', 'plain', 'navigation']) {
    const { s, run } = fixture(searches[1])
    s.afterKey = () => {
      if (mode === 'login') s.login = true
      if (mode === 'redirect') s.current = s.current.replace('baidu.com', 'baidu.com.invalid')
      if (mode === 'wrong') s.current = s.current.replace('wd=', 'wd=wrong')
      if (mode === 'empty') s.hideResults = true
      if (mode === 'pending') s.submitted = false
      if (mode === 'plain') s.current = decodeURIComponent(s.current)
      if (mode === 'navigation')
        s.change = (t) => t.replace('纸飞机折法', '新手入门').replace('制作纸飞机', '关于我们')
    }
    assert.equal(
      await run(),
      'XZSITE_' +
        {
          login: 'blocked',
          redirect: 'changed',
          wrong: 'changed',
          empty: 'navigated',
          pending: 'pending',
          plain: 'results',
          navigation: 'navigated',
        }[mode] +
        '_END',
      mode,
    )
    assert.equal(s.writes.length, 3)
  }
})
