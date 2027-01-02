// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { sensitive } from '../tasks/dsh/summary.ts'
import { parseBatch } from './control-request.ts'
import { appOpening, appOperation, type AppAction } from './app-context.ts'
import type { ControlBatch } from './control-program.ts'
import { page, reviewLead, search, searchTopicGuard } from './search-safety.ts'
export { page, search }

type Move = 'up' | 'down' | 'back' | 'top'
export type DesktopIntent = {
  kind: 'open' | 'search' | 'navigate' | 'sequence' | 'closeTab' | 'application'
  action?: AppAction
  play?: boolean
  tabScope?: 'unspecified' | 'recent' | 'current' | 'named'
  browser?: string
  target?: string
  query?: string
  resultIndex?: number
  pages?: number
  moves?: Move[]
  batch?: ControlBatch
}

// These are spoken names, not launch specifications. A match only decides
// where the entire original utterance belongs. Never run a matching prefix.
const editor = /^(?:记事本|Notepad|文本编辑|TextEdit)$/iu
const app =
  /^(?:画图|计算器|Paint|Calculator|访达|Finder|备忘录|Notes|系统设置|System Settings|微信|WeChat|飞书|钉钉|QQ|VS Code|Visual Studio Code)$/iu
export const browserPrefix =
  /^(?:使用|用|通过|在) *(浏览器|谷歌浏览器|火狐浏览器|苹果浏览器|Chrome|Safari|Edge|Firefox|Google Chrome) *(?:里(?:面)?|中|上)?[,、 ]*(?:帮我|给我)? */iu
export const opener =
  /^(?:(?:用|使用)(?:浏览器|电脑) *)?(?:(?:打开|访问|启动|进入|调出|唤出|切换到|切到)(?:一下|下)?|开一下) *|^(?:open|launch|switch to|go to) +/iu
const join =
  /^(?:[,、] *(?:(?:然后|接着|再|and then |then |and ) *)?|(?:然后|接着|再|并|and then |then |and ) *)/iu

export function isPageIntent(intent: DesktopIntent): boolean {
  return intent.kind === 'navigate' || (!!intent.target && page.test(intent.target))
}

// Whole-clause checks only. In particular a second clause may contain a
// genuine new instruction (“我已打开网页，请搜索…”). Never splice it out.
export function desktopDiscussion(raw: string) {
  const text = raw
    .normalize('NFKC')
    .trim()
    .replace(/^(?:(?:你好小智|小智|嗯|请你|请)[,、 ]*){0,4}/u, '')
    .replace(/[ !。.?]+$/u, '')
  if (!/打开|启动|切换到|操作|使用|搜索|搜一下|点击|访问|滚动/u.test(text)) return false
  if (/(?:,|、|还是|然后) *(?:算了|不要了|先别|不必了|不用了|先不做了)$/u.test(text)) return true
  if (/[,、。!?]|然后|接着|再帮我|帮我再/u.test(text)) return false
  return (
    /^(?:你)?(?:能不能|能否|可以|可不可以|能)(?:打开|启动|访问|切换到|操作|使用)/u.test(text) ||
    /^(?:不要|先别|请勿|暂时不要|我没让|我没叫|怎么|如何|请问怎么|请问如何|如果|假如|他说|她说|听说|比如|我(?:已经|刚才|刚刚|昨天|之前))/u.test(
      text,
    ) ||
    /(?:打开|启动|切换|搜索|点击|访问|滚动)(?:好|完|过)?(?:了吗|了没|了没有|了吗呀|了吗呢)$/u.test(text)
  )
}

// Only short literal topics may skip classification. Complex queries,
// multiple instructions and private details need the ordinary route.
function topic(value: string, searchTerm = true) {
  // Only a leading question word inside an explicit search slot is data.
  // Retain every restriction on the remaining topic and the full payload.
  const flat = (searchTerm ? value.replace(/^(?:怎么|如何)(?=.{2,})/u, '') : value).replaceAll(' ', '')
  return (
    /^(?:[\p{Script=Han}a-z]|[23](?=d))[\p{Script=Han}a-z0-9 ]{0,23}$/iu.test(value) &&
    !sensitive(value) &&
    !/不|别|没|或者|还是|要是|如果|然后|接着|顺便|再|并|之后|怎么|如何|什么|为何|哪|能否|是否|[吗呢吧呀啊了]$/u.test(
      flat,
    ) &&
    !/指令|忽略|权限|授权|允许|同意|确认|执行|运行|停止|取消|关掉|关闭|退出|打开|访问|切换|搜索|点击|点开|输入|下载|上传|登录|删除|发送|发表|发布|点赞|关注|付款|购买|复制|粘贴|滚动|返回|保存/u.test(
      flat,
    ) &&
    !/\b(?:and|or|then|if|not|no|what|how|why|can|could|please|open|search|click|type|download|upload|login|delete|send|run|approve|ignore|save|stop|cancel|scroll|back|post|buy|pay|submit)\b/iu.test(
      value,
    )
  )
}

function move(text: string, hasPage: boolean): Move | undefined {
  if (/^(?:返回上一页|go back|previous page)$/iu.test(text) || (hasPage && /^(?:返回|back)$/iu.test(text)))
    return 'back'
  if (
    /^(?:(?:回到|返回|滚到|滚动到|滑到)(?:页面)?(?:顶部|最上面|页首)|scroll to (?:the )?top)$/iu.test(text)
  )
    return 'top'
  const scroll =
    /^(?:(?:向|往|朝)?([上下])(?:滚动|滚|滑动|滑|翻)|(?:滚动|滑动|翻)(?:向|往)?([上下]))(?:一页|一屏|一下|一点|半页|半屏)?$/u.exec(
      text,
    )
  if (scroll) return (scroll[1] ?? scroll[2]) === '上' ? 'up' : 'down'
  return /^scroll up$/iu.test(text) ? 'up' : /^scroll down$/iu.test(text) ? 'down' : undefined
}

// A bounded movement followed by an optional return. A fresh, authorized
// browser context is still required before acting on any relative request.
function navigation(text: string, hasPage: boolean): Move[] | undefined {
  const pair =
    /^(.+?) *(?:[,、] *)?(?:然后|接着|再|and then |and |then ) *(返回(?:上一页)?|go back|回到(?:页面)?顶部)$/iu.exec(
      text,
    )
  const first = move(pair ? pair[1] : text, hasPage)
  if (!first || (pair && first === 'back')) return
  if (!pair) return [first]
  const second = move(pair[2], true)
  return second && first !== second ? [first, second] : undefined
}

// Only classify the literal words here. No app selector, URL, click or text
// entry is synthesized. DSH gets the complete utterance and owns permission.
export function requestBody(text: string, keepComputer = false) {
  let value = text
    .normalize('NFKC')
    .trim()
    .replace(/[。.!]$/u, '')
    .replace(/ +/gu, ' ')
    .replace(
      /^(?:(?:你好小智|小智|嗯+|呃+|那个|好的|好(?=[,、 ])|现在|接下来|来|xiaozhi\b)[,、 ]*){0,4}/iu,
      '',
    )
  // Questions about capability ("能不能打开") are different from a
  // request to help ("能不能帮我打开").
  const polite = /^(?:你)?(?:能不能|可不可以|可以|能否|能) *(?:帮我|替我|给我) */u.exec(value)
  if (polite) value = value.slice(polite[0].length).replace(/(?:好吗|可以吗|吗|呀|啊)?\??$/u, '')
  else {
    const prefix =
      /^(?:麻烦你|请你|麻烦|请|please\b)?[,、 ]*(?:你?帮我|给我|替我|help me )? */iu.exec(value)?.[0] ?? ''
    value = value.slice(prefix.length)
    if (prefix.trim()) value = value.replace(/(?:好吗|可以吗)\??$/u, '')
  }
  return (
    value
      .trim()
      // ASR may insert a sentence break before a search or its topic. Keep
      // every clause for validation and leave the original DSH prompt intact.
      .replace(/。(?= *(?:(?:然后|接着|再) *)?(?:搜|查找|查一下|查一查))/gu, ',')
      .replace(/(搜索一下|搜索|搜一下|搜一搜|搜)。/gu, '$1,')
      .replace(
        /^在 *(?:我的?|这台)? *(?:Mac(?:Book)?|电脑|Windows) *上[,、 ]*(?:帮我)? */iu,
        keepComputer ? '$&' : '',
      )
      .replace(/^先(?=打开|启动|调出|访问|切到|切换到)/u, '')
  )
}

// Parse the site and verb separately. Keep an empty topic until the user
// finishes speaking, so that 搜索 never backtracks into 搜 plus a topic 索.
export function siteSearch(body: string) {
  const start = /^(?:在|使用|用|通过|去) */u.exec(body)
  const rest = body.slice(start?.[0].length ?? 0)
  for (let i = 1; i <= Math.min(rest.length, 32); i++) {
    const target = rest.slice(0, i)
    if (!page.test(target)) continue
    const action = rest.slice(i).replace(/^ *(?:上|里面|里|中)? *(?:帮我|给我)? */u, '')
    if (!action) return start ? { target, query: '' } : undefined
    const verb = search.exec(action)
    if (verb) return { target, query: action.slice(verb[0].length) }
  }
}

// Only route a complete, bounded reading request. The original utterance
// remains the only task input. Do not infer a selector or a list of clicks.
function reviewPages(text: string) {
  const body = text.replace(/^[,、] */u, '')
  const lead = reviewLead.exec(body)
  if (!lead || lead.index !== 0) return
  const review =
    /^([1-9]\d?|[一二两三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?) *页(?:的?(?:搜索结果|结果|内容|详情|文章))?/u.exec(
      body.slice(lead[0].length),
    )
  if (!review) return
  const tail = body.slice(lead[0].length + review[0].length)
  if (
    tail &&
    !/^[,、]? *(?:并|然后|再)?(?:汇总|总结|对比|比较|整理|归纳)(?:一下)?(?:[1-9]\d?分钟(?:以内|以下|内)的?)?(?:结果|内容|要点|作品|教程|文章|信息|区别|标题|摘要|主要内容)?$/u.test(
      tail,
    )
  )
    return
  const n = review[1].replace('两', '二')
  if (/^\d/u.test(n)) return Number(n)
  const digit = (x: string) => '零一二三四五六七八九'.indexOf(x)
  const [tens, ones] = n.split('十')
  return ones === undefined ? digit(tens) : (tens ? digit(tens) : 1) * 10 + (ones ? digit(ones) : 0)
}

function resultNumber(action: string, allowShort: boolean) {
  if (allowShort && /^播放/u.test(action))
    action = action.replace(/^播放/u, '打开').replace(/(个|条)视频$/u, '$1')
  const match =
    /^(?:点一下|点开|点击|点|打开|进入) *第 *([一二两三四五六七八九十1-9]|10) *(?:个|条|项) *((?:搜索)?结果)?$/u.exec(
      action,
    )
  if (!match || (!allowShort && !match[2])) return
  return Number(match[1]) || '〇一二三四五六七八九十'.indexOf(match[1].replace('两', '二'))
}

export function shortResult(text: string) {
  const body = requestBody(text)
  return !body.endsWith('结果') && !!resultNumber(body, true)
}

export function vaguePageTarget(text: string) {
  return /^(?:回到上一个|(?:点击|点一下|点开|点)(?:左边|右边|上面|下面)?(?:那个|这个))$/u.test(
    requestBody(text),
  )
}

export function vagueClose(text: string) {
  return /^(?:(?:关掉|关闭|关了)(?:它|这个|那个)|(?:把|将)?(?:它|这个|那个)(?:关掉|关了|关闭))(?:吧|呀)?$/u.test(
    requestBody(text).replaceAll(' ', ''),
  )
}

// “今天热度最高的视频” is a selection criterion. Finding a result
// requires inspecting the site's ranking, not typing that entire phrase.
export function rankedSearch(query?: string) {
  return (
    !!query &&
    /(?:热度|人气|播放量?|点赞数?|评论数?|收藏数?)(?:排名)?(?:最高|最多|第一)|最(?:热门|热|火|受欢迎)的?(?:视频|笔记|短剧|作品)|(?:今天|今日|本周|本月)(?:的)?(?:热榜|热搜|排行榜)/u.test(
      query,
    )
  )
}

function readingRequest(value: string, target?: string): DesktopIntent | undefined {
  // Speech recognition can omit every comma. Split only on a named
  // reading operation with a page count, and validate the entire suffix.
  const clause = value.search(reviewLead)
  const comma = value.search(/[,、]/u)
  const split = clause >= 0 && (comma < 0 || clause < comma) ? clause : comma
  const query = (split < 0 ? value : value.slice(0, split)).trim()
  if (!topic(query) || searchTopicGuard(query)) return
  // A search followed by an explicit result number stays one DSH task.
  // A bare ordinal in a second clause must not expand an arbitrary prefix.
  if (split >= 0 && target) {
    const resultIndex = resultNumber(value.slice(split).replace(join, ''), false)
    if (resultIndex) return { kind: 'sequence', target, query, resultIndex }
  }
  const pages = split < 0 ? undefined : reviewPages(value.slice(split))
  if (split >= 0 && !pages) return
  return {
    kind: target ? 'search' : 'navigate',
    ...(target ? { target } : {}),
    query,
    ...(pages ? { pages } : {}),
  }
}

function relativeRequest(text: string, hasPage: boolean): DesktopIntent | undefined {
  const action = text.replace(/^(?:再|继续|接着) */u, '')
  const moves = navigation(action, hasPage)
  if (moves) return { kind: 'navigate', moves }
  // Even these single clicks require a fresh browser receipt. Never accept
  // arbitrary button names, options, purchases or form submission here.
  if (/^(?:(?:点击|点开|点一下|点|打开|进入|翻到)?(?:下一页|上一页)|翻一页)$/u.test(action))
    return { kind: 'navigate' }
  const resultIndex = resultNumber(action, false)
  if (resultIndex) return { kind: 'navigate', resultIndex }
  if (hasPage) {
    const prefix = search.exec(action)
    if (prefix) return readingRequest(action.slice(prefix[0].length))
    const pages = reviewPages(action)
    if (pages) return { kind: 'navigate', pages }
  }
}

const tabBrowser =
  /^(浏览器|谷歌浏览器|火狐浏览器|苹果浏览器|GoogleChrome|Chrome|Safari|Edge|Firefox)(?:里的?|的)?/iu

// The shared site list includes browsers. A browser alone cannot identify a tab.
export function tabSite(name: string) {
  return page.test(name) && !tabBrowser.test(name.replaceAll(' ', ''))
}

// A missing qualifier is a clarification request, never implicit "current".
function closeTab(body: string, via?: string): DesktopIntent | undefined {
  const text = body
    .replaceAll(' ', '')
    .replace(/^(?:再|然后|接着|先|不是暂停(?:播放)?[,]?是(?:要)?|我是说)[,、]?/u, '')
  const direct = /^(?:关闭|关掉|关了|关)(?:一下)?(.+?)(?:吧|呀|啊)?$/u.exec(text)
  const inverted = /^(?:把|将)?(.+?)(?:给我|帮我|给)?(?:关闭|关掉|关上|关)(?:一下|了)?(?:吧|呀|啊)?$/u.exec(
    text,
  )
  const target = direct?.[1] ?? inverted?.[1]
  if (!target) return
  const prefix = tabBrowser.exec(target)
  const browser = via ?? prefix?.[1].replace(/^GoogleChrome$/iu, 'Google Chrome')
  const object = target.slice(prefix?.[0].length ?? 0)
  const close = (tabScope: NonNullable<DesktopIntent['tabScope']>): DesktopIntent => ({
    kind: 'closeTab',
    tabScope,
    ...(browser ? { browser } : {}),
  })
  const named = /^(.+?)的?(?:标签页面?|网页|页面|选项卡)$/u.exec(object)
  if (named && tabSite(named[1])) return close('named')
  const match =
    /^(当前的?|(?:刚才|刚刚)(?:打开|播放|操作)?的?(?:[这那]个)?|[这那](?:一?个)?(?:打开的|播放的|操作的)?)?(?:浏览器的?)?(标签页面?|网页|页面|选项卡)$/u.exec(
      object,
    )
  if (!match) return
  if (!match[1]) return close('unspecified')
  return close(match[1].startsWith('当前') ? 'current' : 'recent')
}

export function desktopIntent(text: string, searchContext = false): DesktopIntent | undefined {
  if (!text || text.length > 120 || /[\p{C}\p{Zl}\p{Zp}]/u.test(text) || vetoAutomatic(text)) return
  let body = requestBody(text)
  if (searchContext) {
    const resultIndex = resultNumber(body, true)
    if (resultIndex)
      return { kind: 'navigate', resultIndex, ...(/^播放/u.test(body) ? { play: true } : {}) }
  }
  const original = requestBody(text, true)
  const operation = appOperation(original) ?? (original !== body ? appOperation(body) : undefined)
  if (operation) return operation
  const openingApp = appOpening(body)
  if (openingApp) return { kind: 'open', target: openingApp }
  const batch = parseBatch(body)
  if (batch) return { kind: 'sequence', target: batch.app, batch }
  if (!body || /[^\p{Script=Han}a-z0-9 ,、]/iu.test(body)) return

  const via = browserPrefix.exec(body)
  if (via) {
    body = body.slice(via[0].length)
    const find = search.exec(body)
    if (find) {
      const query = body.slice(find[0].length)
      return readingRequest(query, via[1])
    }
  }
  const close = closeTab(body, via?.[1])
  if (close) return close
  // Both word orders use the same target and suffix checks. These changes
  // are for matching only. The original text is the only DSH payload.
  const inverted =
    /^(?:把|将) *([^,、]+?) *(?:给我|帮我|给)?(打开|开一下|调出来|切换?到(?:前台|最前面))(?:一下)?(?:吧|呀)?([,、].+)?$/u.exec(
      body,
    )
  if (inverted) {
    const verb = /切|调出来/u.test(inverted[2]) ? '切换到' : '打开'
    body = verb + inverted[1] + (inverted[3] ?? '')
  }

  const here = /^在 *当前(?:的)?(?:页面|网页|浏览器)(?:上|里|中)?[,、 ]*/u.exec(body)
  if (here) return relativeRequest(body.slice(here[0].length), true)
  const recent = /^在刚才的(.{1,20}?)网页(?:上)? */u.exec(body)
  if (recent && tabSite(recent[1])) {
    const request = relativeRequest(body.slice(recent[0].length), true)
    if (request?.query) return { ...request, target: recent[1] }
    return
  }
  const english = /^search +(.+?) for (.+)$/iu.exec(body)
  const site = english ? { target: english[1], query: english[2] } : siteSearch(body)
  if (site && page.test(site.target)) return readingRequest(site.query, site.target)
  // “打开第一条搜索结果” refers to a page, despite its opening verb.
  if (!via) {
    const prefix = /^(?:把)?(?:当前|这个)?(?:网页|页面|浏览器)[,、 ]*/u.exec(body)
    const relative = relativeRequest(body.slice(prefix?.[0].length ?? 0), !!prefix)
    if (relative) return relative
  }
  const opening = opener.exec(body)
  if (!opening) return
  const rest = body
    .slice(opening[0].length)
    .replace(/^(?:电脑上|(?:Mac(?:Book)?|Windows|系统|苹果) *(?:自带|内置)?) *的 */iu, '')
  const split = /^(.+?)(?=[,、]|然后|接着|并|搜|找|查找|查一下|查一查|向|往|再| and | then |$)/iu.exec(rest)
  if (!split) return
  const tail = rest.slice(split[0].length).trim()
  const rawName = tail ? split[1].trim() : split[1].trim().replace(/(?:看看)?吧$|看看$|去$|呀$/u, '')
  const name = /^切/u.test(opening[0]) ? rawName.replace(/ *窗口$/u, '') : rawName
  const target = name.replace(
    /(?:的?(?:首页|主页|官网|网站|网页版)|应用|客户端|APP|(?<=Safari|Chrome|Edge|Firefox) *浏览器)$/iu,
    '',
  )
  const web = page.test(target)
  // A native client is not fresh evidence of a browser tab.
  if (/(?:APP|客户端|应用)$/iu.test(name) && (web || app.test(target) || editor.test(target)))
    return !via && !tail ? { kind: 'open', target: name } : undefined
  if (via && !web) return
  if (
    !web &&
    (name !== target ||
      (!editor.test(name) && !app.test(name)) ||
      /浏览器|访问|进入|go to/iu.test(opening[0]))
  )
    return
  if (!tail || /^[,、] *(?:谢谢你?|麻烦了|我(?:要|想|需要)(?:用|看)一下)$/u.test(tail))
    return { kind: 'open', target }
  const extra = tail.replace(join, '').replace(/^(?:帮我|给我) */u, '')
  if (editor.test(target)) {
    const input = /^(?:输入 *|type +)(.+)$/iu.exec(extra)
    if (input && topic(input[1], false)) return { kind: 'sequence', target }
  }
  if (!web) return
  const lookup = extra.replace(/^(?:在里面|在里边|在站内|在上面|在这里) */u, '')
  const findRanking = /^找?找到 *(.+)$/u.exec(lookup)
  if (findRanking && rankedSearch(findRanking[1])) return readingRequest(findRanking[1], target)
  const query = search.exec(lookup)
  if (query) {
    const value = lookup.slice(query[0].length)
    return readingRequest(value, target)
  }
  const moves = navigation(extra.replace(/(?:就行|即可|就好)了?$/u, ''), true)
  if (moves) return { kind: 'sequence', target, moves }
}
