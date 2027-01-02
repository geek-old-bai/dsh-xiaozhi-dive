// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { callControl, personalDisclosure } from '../tasks/dsh/speech.ts'
import { explicitHandoff } from '../tasks/dsh/handoff.ts'
import { sensitive } from '../tasks/dsh/summary.ts'

type Guard = 'private' | 'withdrawn' | undefined
// Use the same list to classify a named site and to protect a search with
// a less specific verb, such as “在百度查一下”.
const siteName =
  /(?:小红书|哔哩哔哩|B *站|百度|知乎|必应|谷歌|浏览器|谷歌浏览器|火狐浏览器|苹果浏览器|淘宝|京东|微博|抖音|Douyin|维基百科|Wikipedia|Xiaohongshu|Bilibili|Baidu|Google(?: Chrome)?|Bing|Chrome|(?:Microsoft )?Edge|Firefox|Safari|GitHub|YouTube)/iu
export const page = new RegExp('^' + siteName.source + '$', 'iu')
const verb = '(?:搜索一下|搜索|搜一下|搜一搜|查找|查一下|查一查|找一下|找一找|找(?!到|回)|搜)'
const marker = new RegExp(verb + '|\\bsearch +(?:.{1,32}? +for +|for +)?', 'iu')

// Only accept one restart across a pause before any topic was supplied.
// Leave compounds intact. An ambiguous "搜索引擎" still needs the normal
// route instead of dispatching a search for "引擎".
const restart = '(?!搜(?:[狗狐救寻集查捕]|索(?:结果|引擎|算法)))' + verb
export const restartSearch = new RegExp('^' + restart + ' *[,，、]? *', 'u')
export const search = new RegExp(
  '^' + verb + ' *(?:[,、] *(?:' + restart + ' *(?:[,、] *)?)?)?|^search (?:for )?',
  'iu',
)
// The same topic boundary must apply before routing and during parsing, even
// when speech recognition does not place a comma before a page count.
export const reviewLead =
  /(?:(?:只看|筛选)(?:图文|视频|教程|文章|笔记|新闻|图片|最新|原创)[,、]? *)?(?:并|然后|接着|再)?(?:逐页|依次|分别)?(?:查看|浏览|阅读|看一下|看|翻看) *前 *(?=[零一二两三四五六七八九十百\d]+ *页)/u

// Check both the extracted topic and revised caption suffixes. Commands
// here withdraw this search only; they never authorize cancelling a task.
export function searchTopicGuard(query: string): Guard {
  const text = query.normalize('NFKC').replace(/^[\s,。.!?、]+|[\s,。.!?、]+$/gu, '')
  if (!text) return
  const spoken = text.replace(/^(?:你好 *小智|小智 *你好)[,、 ]*/u, '')
  if (personalDisclosure(spoken)) return 'private'
  const control = callControl(spoken).kind
  if (control === 'quiet' || control === 'stop' || control === 'cancel') return 'withdrawn'
  if (/^(?:先别|不要搜|别搜|不搜了|先不搜|不用搜|打住|算了|我说错了)/u.test(text)) return 'withdrawn'
  if (
    !/(?:怎么|如何|为什么)/u.test(text) &&
    /(?:撤回|收回|说错|算了|等一下|先等等|停一下|打断一下|别搜|不搜了)(?:了|吧|啦|啊)?$/u.test(text)
  )
    return 'withdrawn'
}

// This runs before any classifier or explicit forwarding. Even when a
// protected utterance is not a valid desktop request it must stay local.
export function searchGuard(raw: string): Guard {
  const normalized = raw.normalize('NFKC')
  if (!marker.test(normalized)) return
  const handoff = explicitHandoff(raw)
  const body = handoff?.kind === 'send' ? handoff.text : normalized
  const start = marker.exec(body)
  if (!start) return
  const tail = body.slice(start.index + start[0].length)
  // Explicit handoffs skip automatic classification. Apply the same privacy
  // check to search data here without blocking a generic local “查一下文件”.
  const context = body.slice(0, start.index)
  const web = siteName.test(context) || /当前(?:页面|网页)|站内|网页/u.test(context)
  if ((web || /^(?:搜|search\b)/iu.test(start[0])) && sensitive(tail)) return 'private'
  for (const part of tail.split(/[,。.!?、;:\n]|然后|接着/u)) {
    const clause = part
      .split(reviewLead, 1)[0]
      .trim()
      .replace(/(?:好吗|可以吗)$/u, '')
    const prefix = search.exec(clause)
    const issue = searchTopicGuard(clause) ?? (prefix && searchTopicGuard(clause.slice(prefix[0].length)))
    if (issue) return issue
  }
}
