// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { desktopIntent, page } from './desktop-intent.ts'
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
export const termQuestion = '你想搜短剧视频，还是文案短句？可以说“视频”或“文案”。'

// Speech recognition cannot distinguish these homophones. Keep the
// approved site, browser, and prefix intact, and replace only the final word.
export function ambiguousSearch(text: string) {
  const intent = desktopRequest(text)
  return (
    intent?.kind === 'search' &&
    !intent.pages &&
    /^(?:抖音|douyin|哔哩哔哩|B *站|Bilibili|YouTube)$/iu.test(intent.target ?? '') &&
    /^(?:A *I *)?短句$/iu.test(intent.query ?? '') &&
    /短句[。.!！\s]*$/u.test(text)
  )
}

export function resolveSearchTerm(text: string, reply: string) {
  const term =
    /^(?:我说的?是|我要搜的是|我要的是|搜|是|选)?(?:AI)?(?:电视剧的剧|剧情的剧|视频短剧|短剧视频|短剧|视频|剧集|第一个|句子的句|文案短句|文案|短句|第二个)$/iu
  const answer = reply
    .normalize('NFKC')
    .replace(/\s/gu, '')
    .replace(/[。.!]$/u, '')
  if (!term.test(answer) || !ambiguousSearch(text)) return
  const word = /(?:句|文案|第二个)$/u.test(answer) ? '短句' : '短剧'
  const selected = text.replace(/短句(?=[。.!！\s]*$)/u, word)
  if (desktopRequest(selected)?.kind === 'search') return selected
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
