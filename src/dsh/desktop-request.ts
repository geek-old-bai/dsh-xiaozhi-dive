// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { desktopIntent, page, requestBody, tabSite } from './desktop-intent.ts'
import { vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { personalDisclosure } from '../tasks/dsh/speech.ts'
import { sensitive } from '../tasks/dsh/summary.ts'
import { preferFastDesktop } from '../settings-storage.ts'

// A tag selects DSH-side planning hints. It does not authorize a tool.
export const desktopId = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^xz-desktop-(?:fast-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value)

export function newDesktopId() {
  return (preferFastDesktop() ? 'xz-desktop-fast-' : 'xz-desktop-') + crypto.randomUUID()
}

export const missingPage = '未确认当前网页，请先说要打开哪个网站。'

// Complete only a pending close request. The reply must be one known
// website, never a URL, a browser, a command, or a choice between sites.
export function resolveTabSite(reply: string, browser?: string) {
  if (reply.length > 64 || /[\p{C}\p{Zl}\p{Zp}]/u.test(reply)) return
  const text = reply
    .normalize('NFKC')
    .trim()
    .replace(/[。.!]$/u, '')
    .trim()
  const name =
    /^(?:就是|我说的是|是)?(?:刚才|刚刚)?(?:你打开的|打开的|播放的)?(?:那个|这个)? *(.+?)(?:的?(?:那个|这个)?(?:标签页面?|网页|页面|选项卡))?(?:呀|啊)?$/u
      .exec(text)?.[1]
      .trim()
  if (!name || !tabSite(name)) return
  const prefix = browser ? '在' + browser + '里' : ''
  const selected = prefix + '关闭' + name + '的标签页'
  if (desktopRequest(selected)?.tabScope === 'named') return selected
}

export const termQuestion = '你想搜短剧视频，还是文案短句？可以说“视频”或“文案”。'

// Speech recognition cannot distinguish these homophones. Keep the
// approved site, browser, and prefix intact, and replace only the final word.
function videoSearch(text: string) {
  const intent = desktopRequest(text)
  return (
    (intent?.kind === 'search' || intent?.kind === 'navigate') &&
    !intent.pages &&
    /^(?:抖音|douyin|哔哩哔哩|B *站|Bilibili|YouTube)$/iu.test(intent.target ?? '') &&
    /^(?:A *I *)?短句$/iu.test(intent.query ?? '') &&
    /短句[。.!！\s]*$/u.test(text)
  )
}

// A noisy wake prefix can precede the actual command. Never execute a
// suffix. Offer a choice only for a single, bounded site/topic pair.
export function pendingSearch(text: string) {
  if (videoSearch(text)) return text
  if (text.length > 100 || sensitive(text) || personalDisclosure(text) || vetoAutomatic(text)) return
  const match =
    /^([\p{Script=Han} ,、]{0,26}?)(?:帮我|请你|给我)打开(?:那个|一下)?(?:网页|网页版)?(抖音|哔哩哔哩|B站|YouTube)[,、 ]*搜(?:索)? *(A *I *)?短句[。.!]?$/iu.exec(
      text.normalize('NFKC').trim(),
    )
  if (
    !match ||
    /不(?:能|行|可以|要|想|用|是|许|准|$)|(?<!识)别|没(?:有|叫|让|要|想|说|请|$)|无须|禁止|如果|假|例如|比如|说|问|教|怎么|如何|翻译|搜|找|打开|关闭|取消|任务|发给|执行|操作|审批|同意|允许|授权|提交|支付|删除|还是|或者|然后|再|接着|顺便|并/u.test(
      match[1],
    )
  )
    return
  const proposal = '打开' + match[2] + '，搜索' + (match[3] ?? '') + '短句'
  if (videoSearch(proposal)) return proposal
}

export function ambiguousSearch(text: string) {
  return !!pendingSearch(text)
}

export function siteContinuation(site: string, raw: string) {
  if (
    !tabSite(site) ||
    raw.length > 90 ||
    /[\p{C}\p{Zl}\p{Zp}]/u.test(raw) ||
    sensitive(raw) ||
    personalDisclosure(raw) ||
    vetoAutomatic(raw)
  )
    return
  const text = '在刚才的' + site + '网页' + requestBody(raw)
  const action = desktopRequest(text)
  if (action?.kind === 'navigate' && action.target === site && action.query) return text
}

export function resolveSearchTerm(text: string, reply: string) {
  const term =
    /^(?:我说的?是|我要搜的是|我要的是|搜|是|选)?(?:AI)?(?:电视剧的剧|剧情的剧|视频短剧|短剧视频|短剧|视频|剧集|第一个|句子的句|文案短句|文案|短句|第二个)$/iu
  const answer = reply
    .normalize('NFKC')
    .replace(/\s/gu, '')
    .replace(/[。.!]$/u, '')
  if (!term.test(answer) || !videoSearch(text)) return
  const word = /(?:句|文案|第二个)$/u.test(answer) ? '短句' : '短剧'
  const selected = text.replace(/短句(?=[。.!！\s]*$)/u, word)
  const kind = desktopRequest(selected)?.kind
  if (kind === 'search' || kind === 'navigate') return selected
}

export function vagueSiteCommand(raw: string) {
  const body = raw
    .normalize('NFKC')
    .replace(/\s/gu, '')
    .replace(/[。.!]$/u, '')
  const match =
    /^(?:(?:不要瞎猜|别猜了?|开始操作|直接操作|赶紧操作)[,。]?){0,2}(?:请|帮我|直接)?操作(?:我的?)?(?:浏览器|电脑)[,。]?([^,。]+)$/u.exec(
      body,
    )
  return !!match && page.test(match[1])
}
export function desktopRequest(text: string, searchContext = false) {
  const intent = desktopIntent(text, searchContext)
  if (!intent || personalDisclosure(text)) return
  // A polite opening verb is sensitive for sharing in a summary. Here we
  // only match an exact user request locally, without rewriting its payload.
  if (sensitive(text.replace(/请(?:你)?(?=打开|访问|点击)/u, ''))) return
  return intent
}
