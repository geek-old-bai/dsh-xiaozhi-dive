// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { validSiteRequest, type SiteRequest } from './site-request.ts'

type Outcome =
  | 'opened'
  | 'results'
  | 'navigated'
  | 'pending'
  | 'blocked'
  | 'international'
  | 'ambiguous'
  | 'unsupported'
  | 'changed'
  | 'unverified'
type Reply = { dispatched: boolean; foregroundChanged?: boolean | null }
type Cua = {
  getCapabilities(): Promise<{
    platform: string
    keyboard: string[]
    methods: string[]
    sessionLocked: boolean | null
    permissions: { accessibility: boolean }
  }>
  listApps(): Promise<{ id: string; identity?: string | null; isRunning: boolean; displayName: string }[]>
  getApp(id: string): Promise<{
    getWindows(): Promise<
      {
        windowId: string
        title: string
        isOnScreen: boolean
        onCurrentSpace?: boolean | null
        bounds: { x: number; y: number; width: number; height: number }
      }[]
    >
    getWindow(id: string): Promise<{
      windowId: string
      getAccessibilityTree(opts: { details: true; showDiff: false; includeMenus: false }): Promise<string>
      listActions(id: string): Promise<string[]>
      performAction(id: string, action: string): Promise<Reply>
      setValue(id: string, value: string): Promise<Reply>
      pressKey(name: string): Promise<Reply>
    }>
  }>
}
type Item = {
  id: string
  role: string
  flags: string
  name: string
  value?: string
  visible: boolean
  enabled: boolean
  row: string
}
type Target = SiteRequest & { host: string; path: string; key?: string }

// Serialized for a single DSH cua_run_code. No general input, browser scripting,
// activation, simulated typing, clipboard or click coordinates. All URL writes
// target a native omnibox element by id on a newly observed, empty tab.
async function visit(cua: Cua, request: Target): Promise<Outcome> {
  let attempted = false
  let failure: Outcome | undefined
  function stop(reason: Outcome): never {
    failure = reason
    throw Error('stop')
  }
  try {
    async function unlocked() {
      const c = await cua.getCapabilities()
      if (c.sessionLocked !== false || c.permissions.accessibility !== true) stop('blocked')
      return c
    }
    const caps = await unlocked()
    const mac = caps.platform === 'macos'
    if (
      !mac &&
      (caps.platform !== 'windows' ||
        !caps.keyboard.includes('window') ||
        !caps.methods.includes('pressKey'))
    )
      return 'unsupported'
    if (
      !['listApps', 'getApp', 'listWindows', 'getState', 'listActions', 'setValue', 'performAction'].every(
        (m) => caps.methods.includes(m),
      )
    )
      return 'unsupported'
    const apps = (await cua.listApps()).filter((a) => {
      if (!a.isRunning || !a.id) return false
      const id = a.id.toLowerCase().split(/[\\/]/u).at(-1)
      const browser = mac
        ? id === 'com.google.chrome'
          ? 'Chrome'
          : id === 'com.microsoft.edgemac'
            ? 'Edge'
            : ''
        : id === 'chrome.exe'
          ? 'Chrome'
          : id === 'msedge.exe'
            ? 'Edge'
            : ''
      return browser && (request.browser === 'auto' || request.browser === browser)
    })
    if (!apps.length) return 'unsupported'
    if (apps.length !== 1) return 'ambiguous'
    const app = await cua.getApp(apps[0].id)
    async function view(initial = false) {
      const windows = (await app.getWindows()).filter((w) => w.isOnScreen && w.onCurrentSpace !== false)
      // A running browser may have only hidden windows. Hand back the
      // untouched request, just as for a browser that has not started yet.
      if (initial && !windows.length) stop('unsupported')
      if (windows.length !== 1) stop(attempted ? 'changed' : 'ambiguous')
      const w = windows[0],
        { x, y, width, height } = w.bounds
      if (!w.windowId || ![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
        stop('ambiguous')
      return w
    }
    const initial = await view(true)
    const win = await app.getWindow(initial.windowId)
    async function guard() {
      await unlocked()
      const now = await view()
      if (
        win.windowId !== initial.windowId ||
        now.windowId !== initial.windowId ||
        JSON.stringify(now.bounds) !== JSON.stringify(initial.bounds)
      )
        stop('changed')
      return now.title
    }
    const newTab =
      /^(?:新建标签页|新标签页|新建标签|New Tab|New tab|新しいタブ)(?:\s*\((?:Ctrl|⌘)\+?T\))?$/u
    const omni =
      /^(?:地址和搜索栏|地址栏和搜索栏|地址和搜索框|搜索或输入 Web 地址|地址栏|搜索或键入 Web 地址|Address and search bar|Search or enter web address|Address bar|アドレス検索バー)$/iu
    const button = mac ? 'AXPress' : 'Invoke.Invoke'
    const check = (result: Reply) => {
      if (!result.dispatched || result.foregroundChanged === true) stop('unverified')
    }
    const wait = async (ms: number) => {
      if (typeof setTimeout === 'function') await new Promise<void>((resolve) => setTimeout(resolve, ms))
    }
    // Display-only equivalence. Keep word boundaries in English and never
    // apply this to the address bar, its host, or the submitted parameter.
    const displayed = (text: string) =>
      text
        .normalize('NFKC')
        .trim()
        .toLowerCase()
        .replace(/(?<=\p{Script=Han}) +(?=[a-z0-9])|(?<=[a-z0-9]) +(?=\p{Script=Han})/gu, '')
        .replace(/(?<=\p{Script=Han})[a-z](?: +[a-z]){1,4}(?=\p{Script=Han})/gu, (letters) =>
          letters.replaceAll(' ', ''),
        )
    const term = request.query && displayed(request.query)
    // A link is only evidence, never a destination to follow. UIA may give
    // its target as Value, while macOS exposes the separate AXURL attribute.
    const resultPath = {
      baidu: /^https:\/\/www\.baidu\.com\/link\?url=[^&#\s]+/iu,
      douyin: /^https:\/\/www\.douyin\.com\/(?:video|note)\/\d+(?=[/?#]|$)/iu,
      bilibili: /^https:\/\/www\.bilibili\.com\/video\/(?:BV[a-z0-9]+|av\d+)(?=[/?#]|$)/iu,
      xiaohongshu: /^https:\/\/www\.xiaohongshu\.com\/(?:explore|search_result)\/[a-z0-9]+(?=[/?#]|$)/iu,
    }[request.site]
    function resultDestination(href: string | undefined, inResult: boolean) {
      if (!href) return inResult
      if (resultPath.test(href)) return true
      // A link back to the search host (suggestions, help or pagination)
      // is not a result just because it sits inside the result container.
      const host = /^https?:\/\/([a-z0-9.-]+)(?:[/?#]|$)/iu.exec(href)?.[1].toLowerCase()
      return inResult && !!host && host !== request.host && host !== request.site + '.com'
    }
    type Section = 'result' | 'exclude' | undefined
    function sectionOf(
      parent: Section,
      role: string,
      flags: string,
      name: string,
      identifier?: string,
    ): Section {
      if (
        parent === 'exclude' ||
        /^(?:AX)?(?:Tool[Bb]ar|TabGroup|Tab|MenuBar|ListBox|ComboBox|SearchField|TextField|Edit)$/u.test(
          role,
        ) ||
        /subrole=AXLandmark(?:Navigation|Search|Banner|ContentInfo|Complementary)\b/u.test(flags)
      )
        return 'exclude'
      if (role === 'AXHeading') return 'result'
      if (/^(?:AX)?(?:Group|List|Table|DataGrid)$/u.test(role)) {
        if (
          /^(?:导航|历史搜索|搜索历史|历史记录|搜索建议|相关搜索|大家还在搜|热搜榜?|搜索推荐|navigation|search history|search suggestions|related searches)$/iu.test(
            name.trim(),
          )
        )
          return 'exclude'
        if (
          /^(?:搜索结果(?:列表)?|网页搜索结果|search results?)$/iu.test(name.trim()) ||
          (request.site === 'baidu' && identifier === 'content_left')
        )
          return 'result'
      }
      return parent
    }
    // Ignore controls such as “查看…的历史搜索” without filtering titles
    // that merely discuss the same subject, e.g. “浏览器历史记录入门”.
    const auxiliary =
      /^(?:(?:查看|清空|管理|删除).*(?:历史搜索|搜索历史|搜索记录|历史记录)|(?:改搜|您是不是要找|你是不是要找|search instead for|did you mean).+|(?:百度)?(?:意见反馈|使用帮助|帮助中心|搜索建议|相关搜索|历史搜索|搜索历史|搜索记录|历史记录)|(?:回到|返回)?(?:百度)?首页|search history|help center)$/iu
    async function read() {
      const title = await guard()
      const tree = await win.getAccessibilityTree({ details: true, showDiff: false, includeMenus: false })
      if (title !== (await guard())) stop('changed')
      const rows = tree.trimEnd().split(/\r?\n/u)
      if (mac) {
        if (rows.shift() !== 'AX scope=window offsets=UTF-16 bounds=global-points') stop('ambiguous')
        if (rows.at(-1) === 'Menu contents omitted; request includeMenus=true to expand.') rows.pop()
        // Numbered diffs omit inline focus/selected state. They cannot prove
        // the intended keyboard target, so never write from such a snapshot.
        if (/^\d+ AXWindow\b/u.test(rows[0])) stop('unsupported')
      }
      const bars: Item[] = [],
        tabs: Item[] = [],
        buttons: Item[] = [],
        docs: Item[] = [],
        focused: Item[] = []
      const parents: { depth: number; role: string; enabled: boolean; section: Section }[] = []
      const ids = new Set<string>()
      const links = new Set<string>()
      const destinations = new Set<string>()
      const fields = new Set<string>()
      let signIn = false,
        menu = false
      for (const [index, row] of rows.entries()) {
        const m =
          /^( *)- (?:\[(-?\d+(?:\/-?\d+)*)\] )?(\w+)((?: (?:subrole=\w+|disabled|focused|selected(?:=\w+)?|(?:expanded|valueWritable|selectionWritable)=\w+))*)(?= |$)/u.exec(
            row,
          )
        if (!m || (!mac && !m[2])) stop('ambiguous')
        const [, indent, id, role, flags] = m
        if (id && ids.has(id)) stop('ambiguous')
        if (id) ids.add(id)
        if (mac && index && !indent && role === 'AXMenuBar' && !menu) {
          menu = true
          continue
        }
        if (menu) {
          if (indent && role === 'AXMenuBarItem') continue
          stop('ambiguous')
        }
        if (
          index === 0
            ? indent || role !== (mac ? 'AXWindow' : 'Window')
            : !indent || /^(?:AX)?Window$/u.test(role)
        )
          stop('ambiguous')
        if (
          /^(?:AX)?(?:Sheet|Menu|Dialog|Alert|Popover)$/u.test(role) ||
          /subrole=AX(?:(?:System)?Dialog|Sheet)\b/u.test(flags)
        )
          stop('blocked')
        while (parents.length && parents.at(-1)!.depth >= indent.length) parents.pop()
        const enabled = !flags.includes(' disabled') && (parents.at(-1)?.enabled ?? true)
        const inside = (name: string) => parents.some((p) => p.role === name)
        const page = inside(mac ? 'AXWebArea' : 'Document')
        const toolbar = inside(mac ? 'AXToolbar' : 'ToolBar')
        // DSH macOS details may place a placeholder before the AX description.
        // Consume it, but never use the placeholder as an element's name.
        const label =
          /^(?: ("(?:[^"\\]|\\.)*"))?(?:(?: = | value=)(?:("(?:[^"\\]|\\.)*")|unavailable))?(?: placeholder="(?:[^"\\]|\\.)*")?(?: description=("(?:[^"\\]|\\.)*"))?(?: help(?:Text)?="(?:[^"\\]|\\.)*")?(?: url=("(?:[^"\\]|\\.)*"))?(?: (?:automationId|id)=("(?:[^"\\]|\\.)*"))?/u.exec(
            row.slice(m[0].length),
          )!
        const name: string = JSON.parse(label[1] ?? label[3] ?? '""')
        const value: string | undefined = label[2] ? JSON.parse(label[2]) : undefined
        const identifier = label[5]?.slice(1, -1)
        const parent = parents.at(-1)?.section
        const section = page && term ? sectionOf(parent, role, flags, name, identifier) : undefined
        parents.push({ depth: indent.length, role, enabled, section })
        const b = / bounds=\[(-?[\d.]+),\s*(-?[\d.]+),\s*([\d.]+),\s*([\d.]+)\]$/u.exec(row)
        const [left, top, w, h] = b ? b.slice(1).map(Number) : []
        const { x, y, width, height } = initial.bounds
        const visible =
          w > 0 && h > 0 && left >= x && top >= y && left + w <= x + width && top + h <= y + height
        const item = { id, role, flags, name, value, visible, enabled, row }
        if (flags.includes(' focused')) focused.push(item)
        if (page) {
          if (visible && enabled) {
            if (
              /^(?:Edit|ComboBox|AXTextField|AXTextArea|AXSearchField|AXComboBox)$/u.test(role) &&
              term &&
              value &&
              (role === 'AXSearchField' ||
                /\bsubrole=AXSearchField\b/u.test(flags) ||
                (request.site === 'baidu' && identifier === 'kw') ||
                /^(?:(?:百度|站内|网页)?搜索(?:框|关键词|内容)?|关键词|百度一下|搜一搜|search(?: box| query)?)$/iu.test(
                  name.trim(),
                ))
            )
              fields.add(displayed(value))
            if (
              term &&
              section !== 'exclude' &&
              role === (mac ? 'AXLink' : 'Hyperlink') &&
              name.trim().length >= 4 &&
              !auxiliary.test(name.trim())
            ) {
              // A Windows UIA value can also be the text of the link itself.
              const href = mac ? label[4]?.slice(1, -1) : value && value !== name ? value : undefined
              const destination = href?.split('#')[0]
              if (resultDestination(href, section === 'result')) {
                if (!destination || !destinations.has(destination)) links.add(displayed(name))
                if (destination) destinations.add(destination)
              }
            }
            if (
              /^(?:请先登录|扫码登录|登录后查看|登录后继续|安全验证|请完成验证|验证码|Sign in to continue|Verify you are human)$/iu.test(
                name,
              )
            )
              signIn = true
          }
          continue
        }
        if (role === (mac ? 'AXWebArea' : 'Document')) docs.push(item)
        if (
          role === (mac ? 'AXButton' : 'Button') &&
          newTab.test(name) &&
          top < y + Math.min(180, height / 2)
        )
          buttons.push(item)
        if (mac ? role === 'AXRadioButton' && inside('AXTabGroup') : role === 'TabItem') tabs.push(item)
        if (toolbar && role === (mac ? 'AXTextField' : 'Edit') && omni.test(name) && top < y + height / 2)
          bars.push(item)
      }
      const selected = tabs.filter((t) => /(?:^| )selected(?:=true)?(?: |$)/u.test(t.flags))
      if (docs.length > 1 || bars.length > 1 || selected.length > 1 || buttons.length > 1) stop('ambiguous')
      if (!bars.length || !tabs.length || !selected.length) stop('unsupported')
      if (!bars[0].visible || !bars[0].id || !bars[0].enabled || !selected[0].enabled) stop('blocked')
      // Only links with result semantics count. Incomplete evidence stays
      // "navigated" even if the address and search box match exactly.
      const queryField = !!term && fields.size === 1 && fields.has(term)
      const related = !!term && links.size >= 2 && [...links].some((name) => name.includes(term))
      return {
        title,
        bar: bars[0],
        tabs,
        tab: selected[0],
        plus: buttons[0],
        focus: focused.length === 1 && focused[0] === bars[0],
        doc: docs[0],
        signIn,
        queryField,
        related,
      }
    }

    const first = await read()
    if (first.title !== initial.title) stop('changed')
    if (!first.plus) return 'unsupported'
    if (!first.plus.id || !first.plus.enabled || !first.plus.visible) stop('blocked')
    if (!first.bar.flags.includes('valueWritable=true')) return 'unsupported'
    if (mac && !(await win.listActions(first.bar.id)).includes('AXConfirm')) return 'unsupported'
    if (!(await win.listActions(first.plus.id)).includes(button)) return 'unsupported'
    const ref = await read()
    if (
      ref.title !== first.title ||
      ref.plus?.row !== first.plus.row ||
      ref.tab.row !== first.tab.row ||
      ref.bar.row !== first.bar.row
    )
      stop('changed')
    if ((await guard()) !== ref.title) stop('changed')
    attempted = true
    check(await win.performAction(ref.plus.id, button))
    const remaining = (state: typeof ref) =>
      state.tabs
        .filter((t) => t !== state.tab)
        .map((t) => t.name)
        .sort()
    const previous = JSON.stringify(ref.tabs.map((t) => t.name).sort())
    function ownTab(state: typeof ref) {
      return state.tabs.length === ref.tabs.length + 1 && JSON.stringify(remaining(state)) === previous
    }
    function blank(state: typeof ref, expected: string) {
      if (
        !ownTab(state) ||
        !newTab.test(state.tab.name) ||
        !state.focus ||
        !state.bar.flags.includes('valueWritable=true') ||
        state.bar.value !== expected
      )
        stop('changed')
    }
    await wait(160)
    let fresh = await read()
    if (fresh.tabs.length === ref.tabs.length) {
      await wait(260)
      fresh = await read()
    }
    blank(fresh, '')
    if (mac && !(await win.listActions(fresh.bar.id)).includes('AXConfirm')) stop('unverified')
    const ready = await read()
    blank(ready, '')
    if (fresh.bar.row !== ready.bar.row || ready.title !== fresh.title || ready.tab.row !== fresh.tab.row)
      stop('changed')
    check(await win.setValue(ready.bar.id, request.url))
    const typed = await read()
    blank(typed, request.url)
    if (typed.title !== ready.title || typed.bar.id !== ready.bar.id || typed.tab.row !== ready.tab.row)
      stop('changed')
    // On macOS keyboard dispatch is app-wide. Require an advertised native
    // confirm on this exact AX element; never send a key to the application.
    if (mac) {
      if (!(await win.listActions(typed.bar.id)).includes('AXConfirm') || (await guard()) !== typed.title)
        stop('unverified')
      check(await win.performAction(typed.bar.id, 'AXConfirm'))
    } else {
      check(await win.pressKey('Enter'))
    }
    let result: Outcome = 'pending'
    for (const ms of [180, 350, 650, 900]) {
      await wait(ms)
      const now = await read()
      if (!ownTab(now)) stop('changed')
      if (now.signIn) stop('blocked')
      if (newTab.test(now.tab.name) || !now.doc?.name || newTab.test(now.doc.name) || now.focus) continue
      const address = now.bar.value
      if (!address) continue
      const actual = /^(?:https:\/\/)?([a-z0-9.-]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/iu.exec(address)
      if (request.site === 'xiaohongshu' && actual && /^(?:www\.)?rednote\.com$/iu.test(actual[1]))
        stop('international')
      if (!actual || actual[1].toLowerCase() !== request.host) stop('changed')
      const path = actual[2] ?? '/'
      if (/^\/(?:login|passport|signin|captcha|verify)(?:\/|$)/iu.test(path)) stop('blocked')
      if (!request.query) {
        if (path === '/' || (request.site === 'xiaohongshu' && path === '/explore')) return 'opened'
        stop('changed')
      }
      if (request.site === 'douyin') {
        // Chrome may display the decoded CJK path. Never accept a landing
        // page, another query, or a matching query string on another path.
        if (
          !path.startsWith('/search/') ||
          decodeURIComponent(path.slice('/search/'.length)) !== request.query
        )
          stop('changed')
      } else {
        if (path !== request.path) stop('changed')
        const params = (actual[3] ?? '').split('&').filter((p) => p.startsWith(request.key + '='))
        if (
          params.length !== 1 ||
          decodeURIComponent(params[0].slice(request.key!.length + 1).replace(/\+/gu, ' ')) !==
            request.query
        )
          stop('changed')
      }
      if (now.queryField && now.related) return 'results'
      result = 'navigated'
    }
    return result
  } catch {
    if (attempted && failure === 'unsupported') return 'unverified'
    return failure ?? (attempted ? 'unverified' : 'blocked')
  }
}

export function siteProgram(request: SiteRequest): string {
  if (!validSiteRequest(request)) throw Error('Invalid site request')
  const { site, url, browser, query } = request
  const target = new URL(url)
  const input: Target = {
    site,
    url,
    browser,
    query,
    host: target.hostname,
    path: target.pathname,
    key: query && site !== 'douyin' ? (site === 'baidu' ? 'wd' : 'keyword') : undefined,
  }
  return 'inspect("XZSITE_"+await (' + visit.toString() + ')(cua,' + JSON.stringify(input) + ')+"_END")'
}
