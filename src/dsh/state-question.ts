// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { Outcome } from '../tasks/mcp/contract.ts'
import type { TurnContext } from '../tasks/mcp/context.ts'

export const previousAnswers = {
  none: 'lastNone',
  complete: 'lastComplete',
  cancelled: 'lastCancelled',
  failed: 'lastFailed',
  unknown: 'lastUnknown',
} as const satisfies Record<TurnContext['previous'], Outcome>
export const sessionAnswers = {
  first: 'sessionFirst',
  same: 'sessionSame',
  switched: 'sessionSwitched',
  unavailable: 'unavailable',
} as const satisfies Record<TurnContext['session'], Outcome>

// Narrow read-only questions. A request for content still goes through the
// validated summary path. Never turn a quoted phrase into an action.
export function stateQuestion(raw: string) {
  if (!raw || raw.length > 96 || /[\p{Cc}\p{Cf}]/u.test(raw)) return
  const text = raw
    .normalize('NFKC')
    .replace(/[\s,。!?、]/gu, '')
    .replace(/^(?:你好小智|小智|请问|请|帮我|告诉我|查一下|查看|查询|现在|DSH|电脑助手){1,5}/iu, '')
  if (
    /^(?:当前(?:会话|对话)(?:里|中)?的?)?上(?:一)?轮(?:的)?(?:(?:任务|对话|会话)(?:的)?)?(?:什么状态|状态(?:如何|是什么|怎么样)?|怎么样|是否完成|完成|做完|结束|成功|失败|停止|取消)(?:了|了吗|没有|了没|了没有|没|吗|呢|吧)?$/u.test(
      text,
    )
  )
    return 'previous'
  if (
    /^(?:我|我们)?(?:刚才|刚刚|现在)?(?:是不是|是否|已经)?(?:切换|换|切)(?:了|过|到)?(?:新的?|别的|其他|另一个)?(?:对话|会话)(?:了|过)?(?:吗|没|没有)$/u.test(
      text,
    )
  )
    return 'session'
}
