// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { browserPrefix, rankedSearch, requestBody, type DesktopIntent } from './desktop-intent.ts'
import { desktopRequest } from './desktop-request.ts'

export type SiteRequest = {
  site: 'baidu' | 'bilibili' | 'xiaohongshu' | 'douyin'
  url: string
  query?: string
  browser: 'Chrome' | 'Edge' | 'auto'
}

const sites = {
  baidu: ['https://www.baidu.com/', 'https://www.baidu.com/s?wd='],
  douyin: ['https://www.douyin.com/', 'https://www.douyin.com/search/'],
  bilibili: ['https://www.bilibili.com/', 'https://search.bilibili.com/all?keyword='],
  xiaohongshu: ['https://www.xiaohongshu.com/', 'https://www.xiaohongshu.com/search_result?keyword='],
} as const

function siteUrl(site: SiteRequest['site'], query?: string) {
  const [home, lookup] = sites[site]
  return query === undefined ? home : lookup + encodeURIComponent(query)
}

export function validSiteRequest(input: SiteRequest): boolean {
  const { site, query, url, browser } = input
  if (!Object.hasOwn(sites, site) || !['Chrome', 'Edge', 'auto'].includes(browser)) return false
  if (
    query !== undefined &&
    (typeof query !== 'string' ||
      !query ||
      query.length > 24 ||
      rankedSearch(query) ||
      desktopRequest('在百度搜索' + query)?.query !== query)
  )
    return false
  return url === siteUrl(site, query)
}

// The host derives this from one admitted voice message. Tool arguments
// never supply a destination. Keep compound plans and app switches in DSH.
export function siteRequest(intent: DesktopIntent, text: string): SiteRequest | undefined {
  if ((intent.kind !== 'open' && intent.kind !== 'search') || intent.pages || !intent.target) return
  const name = intent.target.replaceAll(' ', '')
  const site = /^(?:百度|baidu)$/iu.test(name)
    ? 'baidu'
    : /^(?:小红书|xiaohongshu)$/iu.test(name)
      ? 'xiaohongshu'
      : /^(?:哔哩哔哩|B站|bilibili)$/iu.test(name)
        ? 'bilibili'
        : /^(?:抖音|douyin)$/iu.test(name)
          ? 'douyin'
          : undefined
  if (!site) return
  const body = requestBody(text)
  const via = browserPrefix.exec(body)?.[1]
  if (/切到|切换|调出|唤出|启动|\b(?:switch|launch)\b/iu.test(body)) return
  const browser =
    !via || via === '浏览器'
      ? 'auto'
      : /Chrome|谷歌浏览器/iu.test(via)
        ? 'Chrome'
        : /^Edge$/iu.test(via)
          ? 'Edge'
          : undefined
  if (!browser) return
  const { query } = intent
  const request: SiteRequest = { site, browser, url: siteUrl(site, query), ...(query ? { query } : {}) }
  return validSiteRequest(request) ? request : undefined
}
