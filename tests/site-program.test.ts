// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { siteProgram } from '../src/dsh/site-program.ts'
import { type SiteRequest, siteRequest, validSiteRequest } from '../src/dsh/site-request.ts'
import { desktopRequest } from '../src/dsh/desktop-request.ts'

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
  {
    site: 'douyin',
    browser: 'auto',
    query,
    url: 'https://www.douyin.com/search/' + encodeURIComponent(query),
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
        '    - [13] Edit "搜索" = "' + req.query + '" bounds=[20,220,100,40]',
        '    - [16] Group "搜索结果" bounds=[40,290,750,430]',
        '      - [14] Hyperlink "' + req.query + '折法" bounds=[80,320,200,30]',
        '      - [15] Hyperlink "制作纸飞机" bounds=[80,380,200,30]',
      )
    let value = rows.join('\n')
    if (mac)
      value =
        'AX scope=window offsets=UTF-16 bounds=global-points\n' +
        value
          .replace(
            /\] (Window|Button|Tab|TabItem|ToolBar|Edit|Document|Group|Hyperlink)\b/gu,
            (_, type: string) =>
              '] AX' +
              ({
                Tab: 'TabGroup',
                TabItem: 'RadioButton',
                ToolBar: 'Toolbar',
                Edit: 'TextField',
                Hyperlink: 'Link',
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

test('抖音站内搜索保留原词，核对解码路径、搜索框和结果，不进入文案筛选', async () => {
  for (const mac of [true, false]) {
    for (const text of [
      '打开抖音找AI短剧',
      '在抖音上找一下AI短剧',
      '抖音搜索AI短剧',
      '用浏览器打开抖音，搜索AI短剧',
    ]) {
      const req = siteRequest(desktopRequest(text)!, text)!
      assert.equal(req.url, 'https://www.douyin.com/search/' + encodeURIComponent('AI短剧'), text)
      const { s, run } = fixture(req, mac)
      s.afterKey = () => {
        s.current = decodeURIComponent(s.current) + '?type=general'
      }
      assert.equal(await run(), 'XZSITE_results_END')
      assert.equal(s.writes.length, 3)
      const wrong = fixture(req, mac)
      wrong.s.afterKey = () => {
        wrong.s.current = 'https://www.douyin.com/search/AI短句'
      }
      assert.equal(await wrong.run(), 'XZSITE_changed_END')
    }
  }
  for (const text of ['打开抖音找我的密码', '不要在抖音找短剧', '打开抖音找短剧，算了', '打开抖音找']) {
    assert.equal(desktopRequest(text), undefined, text)
  }
})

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
for (const mac of [false, true]) {
  test((mac ? 'Mac' : 'Windows') + ' · 百度混排查询只写一次原词，核实页面显示的搜索词和结果', async () => {
    for (const speech of [
      '打开百度搜儿童ai课程',
      '小智，帮我打开百度。搜儿童AI课程。',
      '打开百度，搜一下，儿童 AI 课程。',
      '打开百度搜，儿童AI课程。',
      '打开百度搜索。儿童 AI 课程。',
      '打开百度搜儿童 A I 课程。',
    ]) {
      const intent = desktopRequest(speech)
      assert.equal(intent?.kind, 'search', speech)
      const req = siteRequest(intent!, speech)!
      const term = speech.match(/儿童.*课程/u)![0]
      assert.equal(req.query, term)
      const { s, run } = fixture(req, mac)
      s.change = (tree) => {
        if (mac)
          tree = tree
            .replace(
              / "Address and search bar" = ("[^"]*")/u,
              ' = $1 placeholder="搜索或输入网址" description="地址栏和搜索栏"',
            )
            .replace('[13] AXTextField', '[13] AXComboBox')
        return tree
          .replace('"搜索" = "' + term + '"', '"搜索" = "儿童AI课程"')
          .replace(term + '折法', '儿童 ＡＩ 课程入门')
          .replace('制作纸飞机', '少儿编程和人工智能')
      }
      assert.equal(await run(), 'XZSITE_results_END', speech)
      assert.deepEqual(s.writes, [
        'new:4:' + (mac ? 'AXPress' : 'Invoke.Invoke'),
        'write:6:https://www.baidu.com/s?wd=' + encodeURIComponent(term),
        'confirm',
      ])
    }
  })
}

for (const mac of [false, true]) {
  const platform = mac ? 'Mac' : 'Windows'
  test(platform + ' · 结果列表有效也要独立核对搜索框及最终网址', async () => {
    for (const [term, field, label, expected] of [
      ['儿童ai课程', '成人AI课程', '搜索', 'navigated'],
      ['儿童ai课程', '儿童ai课程', '写评论', 'navigated'],
      ['AI class', 'AIclass', '搜索', 'navigated'],
      ['儿童 AI class 课程', '儿童 AIclass 课程', '搜索', 'navigated'],
      ['儿童ai课程', '儿童ai课程', '搜索', 'changed'],
    ]) {
      const text = '打开百度搜' + term
      const req = siteRequest(desktopRequest(text)!, text)!
      const { s, run } = fixture(req, mac)
      s.change = (tree) =>
        tree
          .replace('"搜索" = "' + term + '"', '"' + label + '" = "' + field + '"')
          .replace(term + '折法', term + '入门')
          .replace('制作纸飞机', term + '推荐')
      if (expected === 'changed')
        s.afterKey = () => {
          s.current = 'https://www.baidu.com/'
        }
      assert.equal(await run(), 'XZSITE_' + expected + '_END', field + label)
      assert.equal(s.writes.length, 3)
    }
  })

  test(platform + ' · 导航、建议、历史和改搜链接均不能冒充结果', async () => {
    const text = '打开百度搜儿童ai课程'
    const req = siteRequest(desktopRequest(text)!, text)!
    for (const [section, title, other] of [
      ['', '查看儿童 AI 课程的历史搜索', '回到百度首页'],
      ['', '改搜儿童 AI 课程', '百度意见反馈'],
      ['', '儿童 AI 课程', '儿童 AI 课程入门'],
      ['搜索建议', '儿童 AI 课程', '儿童 AI 课程入门'],
      ['搜索结果', '查看儿童 AI 课程的历史搜索', '育儿知识讲座'],
      ['搜索结果', '查看儿童 AI 课程搜索历史', '育儿知识讲座'],
      ['搜索结果', '改搜儿童 AI 课程', '课程选择指南'],
      ['搜索结果', '儿童 AI 课程入门', '百度使用帮助'],
      ['搜索结果', '游戏课程推荐', '育儿知识讲座'],
    ]) {
      const { s, run } = fixture(req, mac)
      s.change = (tree) =>
        tree.replace('儿童ai课程折法', title).replace('制作纸飞机', other).replace('搜索结果', section)
      assert.equal(await run(), 'XZSITE_navigated_END', section + title + other)
      assert.equal(s.writes.length, 3)
    }
  })

  test(platform + ' · 真实搜索标题允许讨论历史记录、使用帮助', async () => {
    for (const term of ['历史记录', '使用帮助']) {
      const text = '打开百度搜' + term
      const { s, run } = fixture(siteRequest(desktopRequest(text)!, text)!, mac)
      s.change = (tree) =>
        tree.replace(term + '折法', '浏览器' + term + '入门').replace('制作纸飞机', '手机' + term + '教程')
      assert.equal(await run(), 'XZSITE_results_END', term)
    }
  })

  test(platform + ' · 百度搜索框及内容区可由控件标识确认，不接受同站改搜链接或冲突查询框', async () => {
    for (const mode of ['valid', 'related', 'mismatch', 'no-region']) {
      const { s, run } = fixture(searches[1], mac)
      const id = mac ? ' id=' : ' automationId='
      const attr = mac ? ' url=' : ' = '
      s.change = (tree) =>
        tree
          .replace('"搜索" = "纸飞机"', '= "纸飞机"' + id + '"kw"')
          .replace('[13] AXTextField', '[13] AXTextArea')
          .replace('"搜索结果"', id.trimStart() + (mode === 'no-region' ? '"other"' : '"content_left"'))
          .replace(
            '"纸飞机折法"',
            mode === 'related'
              ? '"纸飞机折法"' + attr + '"https://www.baidu.com/s?wd=paper"'
              : '"纸飞机折法"',
          )
          .replace(
            '    - [16]',
            mode === 'mismatch'
              ? '    - [17] ' +
                  (mac ? 'AXTextField' : 'Edit') +
                  ' "搜索" = "小熊" bounds=[120,220,100,40]\n    - [16]'
              : '    - [16]',
          )
      assert.equal(await run(), mode === 'valid' ? 'XZSITE_results_END' : 'XZSITE_navigated_END', mode)
    }
  })

  test(platform + ' · 未命名区域仅认可站点结果路径，排除下拉建议和跨站伪装', async () => {
    for (const [req, prefix] of [
      [searches[0], 'https://www.xiaohongshu.com/explore/'],
      [searches[1], 'https://www.baidu.com/link?url='],
      [{ ...searches[2], browser: 'auto' }, 'https://www.bilibili.com/video/'],
    ] as const) {
      for (const mode of ['valid', 'fake', 'suggestions', 'duplicate']) {
        const { s, run } = fixture(req, mac)
        const dest = mode === 'fake' ? prefix.replace('.com/', '.com.invalid/') : prefix
        const attr = mac ? ' url=' : ' = '
        s.change = (tree) =>
          tree
            .replace('"搜索结果"', mode === 'suggestions' ? '"相关搜索"' : '""')
            .replace('"纸飞机折法"', '"纸飞机折法"' + attr + '"' + dest + 'BV1234567890"')
            .replace(
              '"制作纸飞机"',
              '"制作纸飞机"' +
                attr +
                '"' +
                dest +
                (mode === 'duplicate' ? 'BV1234567890' : 'BV0987654321') +
                '"',
            )
        assert.equal(
          await run(),
          mode === 'valid' ? 'XZSITE_results_END' : 'XZSITE_navigated_END',
          req.site + mode,
        )
      }
    }
  })
}

test('Mac · AXHeading 中的标题链接可独立证明结果，导航内的同名控件除外', async () => {
  for (const navigation of [false, true]) {
    const { s, run } = fixture(searches[1], true)
    s.change = (tree) =>
      tree
        .replace(
          'AXGroup "搜索结果"',
          navigation ? 'AXGroup subrole=AXLandmarkNavigation' : 'AXGroup subrole=AXLandmarkMain',
        )
        .replace('      - [14]', '      - [17] AXHeading\n        - [14]')
        .replace('      - [15]', '      - [18] AXHeading\n        - [15]')
    assert.equal(await run(), navigation ? 'XZSITE_navigated_END' : 'XZSITE_results_END')
  }
})

test('已运行浏览器只有隐藏窗口时原样交回 DSH，不派发快捷操作', async () => {
  for (const raw of [
    '打开小红书，找找到热度最高的今天的视频。',
    '在浏览器打开小红书，找到今天热度最高的视频。',
  ]) {
    const intent = desktopRequest(raw)
    assert.ok(intent)
    assert.equal(siteRequest(intent, raw), undefined)
  }
  const { s, run } = fixture(home, true)
  s.windows = Array.from({ length: 9 }, (_, i) => ({
    ...s.windows[0],
    windowId: String(i),
    isOnScreen: false,
  }))
  assert.equal(await run(), 'XZSITE_unsupported_END')
  assert.deepEqual(s.writes, [])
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
test('国内小红书被重定向到国际站时说明实际限制，拒绝近似地址，不重试', async () => {
  for (const host of ['www.rednote.com', 'rednote.com', 'rednote.com.invalid']) {
    const { s, run } = fixture(home, true)
    s.afterKey = () => {
      s.current = 'https://' + host + '/explore'
    }
    assert.equal(await run(), host.endsWith('invalid') ? 'XZSITE_changed_END' : 'XZSITE_international_END')
    assert.equal(s.writes.length, 3)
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
