// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { sensitive } from '../tasks/dsh/summary.ts'

type Move = 'up' | 'down' | 'back' | 'top'
export type DesktopIntent = {
  kind: 'open' | 'search' | 'navigate' | 'sequence'
  target?: string
  query?: string
  moves?: Move[]
}

// These are spoken names, not launch specifications. A match only decides
// where the entire original utterance belongs. Never run a matching prefix.
const page =
  /^(?:小红书|哔哩哔哩|B站|百度|知乎|必应|谷歌|浏览器|谷歌浏览器|Xiaohongshu|Bilibili|Baidu|Google(?: Chrome)?|Bing|Chrome|(?:Microsoft )?Edge|Firefox|Safari)$/iu
const editor = /^(?:记事本|Notepad)$/iu
const app = /^(?:画图|计算器|Paint|Calculator)$/iu
const opener =
  /^(?:(?:用|使用)(?:浏览器|电脑) *)?(?:打开|访问|启动|进入|切换到|切到)(?:一下|下)? *|^(?:open|launch|switch to|go to) +/iu
const search = /^(?:搜索|搜一下|搜一搜|查找|搜) *|^search (?:for )?/iu
const join =
  /^(?:[,、] *(?:(?:然后|接着|再|and then |then |and ) *)?|(?:然后|接着|再|并|and then |then |and ) *)/iu

export function isPageIntent(intent: DesktopIntent): boolean {
  return intent.kind === 'navigate' || (!!intent.target && page.test(intent.target))
}

// Only short literal topics may skip classification. Complex queries,
// multiple instructions and private details need the ordinary route.
function topic(value: string) {
  const flat = value.replaceAll(' ', '')
  return (
    /^[\p{Script=Han}a-z][\p{Script=Han}a-z0-9 ]{0,23}$/iu.test(value) &&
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
    /^(.+?) *(?:[,、] *)?(?:然后|接着|再|and then |and |then ) *(返回(?:上一页)?|go back)$/iu.exec(text)
  const first = move(pair ? pair[1] : text, hasPage)
  if (!first || (pair && first === 'back')) return
  return pair ? [first, 'back'] : [first]
}

export function desktopIntent(text: string): DesktopIntent | undefined {
  if (!text || text.length > 120 || /[\p{C}\p{Zl}\p{Zp}]/u.test(text) || vetoAutomatic(text)) return
  const body = text
    .normalize('NFKC')
    .trim()
    .replace(/[。.!]$/u, '')
    .replace(/ +/gu, ' ')
    .replace(
      /^(?:你好小智|小智|xiaozhi\b)?[,、 ]*(?:麻烦你|请你|麻烦|请|please\b)?[,、 ]*(?:你?帮我|给我|替我|help me )? */iu,
      '',
    )
    .trim()
  if (!body || /[^\p{Script=Han}a-z0-9 ,、]/iu.test(body)) return

  const inSite = /^在 *|^search +/iu.exec(body)
  if (inSite) {
    const rest = body.slice(inSite[0].length)
    const here = /^当前(?:的)?(?:页面|网页|浏览器)(?:上|里|中)?[,、 ]*/u.exec(rest)
    if (here) {
      const moves = navigation(rest.slice(here[0].length), true)
      return moves ? { kind: 'navigate', moves } : undefined
    }
    const hit = /^(.+?)(?:(?:上|里|中)? *(?:搜索|搜一下|搜一搜|查找|搜) *| for )(.+)$/iu.exec(rest)
    if (hit && page.test(hit[1]) && topic(hit[2])) return { kind: 'search', target: hit[1], query: hit[2] }
    return
  }
  const opening = opener.exec(body)
  if (!opening) {
    const prefix = /^(?:把)?(?:当前|这个)?(?:网页|页面|浏览器)[,、 ]*/u.exec(body)
    const moves = navigation(body.slice(prefix?.[0].length ?? 0), !!prefix)
    return moves ? { kind: 'navigate', moves } : undefined
  }
  const rest = body.slice(opening[0].length)
  const split = /^(.+?)(?=[,、]|然后|接着|并|搜索|搜|查找|向|往|再| and | then |$)/iu.exec(rest)
  if (!split) return
  const tail = rest.slice(split[0].length).trim()
  const name = tail ? split[1].trim() : split[1].trim().replace(/吧$/u, '')
  const target = name.replace(/(?:首页|主页|官网|网站|网页版|应用|客户端)$/u, '')
  const web = page.test(target)
  if (
    !web &&
    (name !== target ||
      (!editor.test(name) && !app.test(name)) ||
      /浏览器|访问|进入|go to/iu.test(opening[0]))
  )
    return
  if (!tail) return { kind: 'open', target }
  const extra = tail.replace(join, '')
  if (editor.test(target)) {
    const input = /^(?:输入 *|type +)(.+)$/iu.exec(extra)
    if (input && topic(input[1])) return { kind: 'sequence', target }
  }
  if (!web) return
  const query = search.exec(extra)
  if (query) {
    const value = extra.slice(query[0].length)
    if (topic(value)) return { kind: 'search', target, query: value }
    return
  }
  const moves = navigation(extra, true)
  if (moves) return { kind: 'sequence', target, moves }
}
