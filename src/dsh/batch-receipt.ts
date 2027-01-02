// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { isRecord } from '../tasks/voice-contract.ts'
import type { SiteRequest } from './site-request.ts'

const siteMessages = {
  opened: '已核实指定站点首页。',
  results: '已核实指定站点的搜索词和结果列表。',
  navigated: '搜索地址已匹配，尚未核实结果列表。已停止，未重试。',
  pending: '页面加载尚未确认。已停止，未重试。',
  ambiguous: '无法唯一确定浏览器窗口或地址栏。已停止，未重试。',
  international: '页面跳转到了小红书国际版，未到达国内站。已停止，未重试。',
  blocked: '浏览器访问受限或需要用户确认。已停止，未重试。',
  changed: '窗口、焦点或目标已改变。已停止，未重试。',
  unverified: '未核实网页结果。已停止，未重试。',
  unsupported: '当前浏览器不支持快捷导航，未发送任何操作。请由 DSH 按原请求核对并处理。',
} as const

function oneText(content: unknown) {
  if (!Array.isArray(content) || content.length !== 1 || !isRecord(content[0])) return
  const part = content[0]
  if (part.type === 'text' && typeof part.text === 'string') return part.text.trim()
}

export function siteReply(content: unknown[], request: SiteRequest) {
  const match = /^XZSITE_([a-z]+)_END$/u.exec(oneText(content) ?? '')
  if (!match || !Object.hasOwn(siteMessages, match[1])) return
  const status = match[1] as keyof typeof siteMessages
  if (status === 'international' && request.site !== 'xiaohongshu') return
  if (request.query ? status === 'opened' : status === 'results' || status === 'navigated') return
  return { text: siteMessages[status], defer: status === 'unsupported' }
}

export const updatedControl = '已点击指定控件，观察到同一窗口的控件发生变化。'

// DSH stores a successful tool invocation even when the operation stopped
// early. Only the exact positive receipts of our no-argument tool count.
export function batchEvidence(content: unknown) {
  const text = oneText(content)
  if (!text) return 'missing'
  if (text === siteMessages.unsupported) return 'deferred'
  if (text === siteMessages.opened || text === siteMessages.results) return 'verified'
  const rest = text.replace(/^已核实滚动 [1-3] 次。/u, '')
  return !rest || rest === updatedControl ? 'verified' : 'missing'
}
