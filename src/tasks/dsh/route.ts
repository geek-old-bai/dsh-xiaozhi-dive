// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { taskControl } from './task-control.ts'
import { assistantName, explicitHandoff, isHandoffQuestion } from './handoff.ts'
import type { Action } from '../mcp/contract.ts'

/** Explicit, local command prefix. The rest of the conversation stays with XiaoZhi.
 * A recognized job is still a draft, even if the official model also requests a tool. */
export function spokenTask(text: string): Action | undefined {
  const clean = text
    .normalize('NFKC')
    .trim()
    .replace(/[,。.!?、]+$/u, '')
    .trim()
  if (!clean || /[\p{Cc}\p{Cf}]/u.test(clean)) return
  const control = taskControl(text)
  if (control === 'result') return { name: 'dsh_result', value: '' }
  if (control) return { name: control === 'cancel' ? 'dsh_cancel' : 'dsh_status', value: '' }
  if (isHandoffQuestion(text)) return
  const subject = assistantName
  const prefix = '^(?:小智[,， ]*)?(?:请你|请)? *(?:帮我)? *(?:让|叫|请|用|给|交给)? *'
  const query = clean.replace(
    new RegExp(prefix + '(?:查一下|查询|查看|告诉我|读出|播报|查查|查) *' + subject + ' *(?:的)? *', 'iu'),
    '',
  )
  if (query !== clean) {
    if (/^(?:当前)?(?:任务)?结果$/u.test(query)) return { name: 'dsh_result', value: '' }
    if (/^(?:当前)?(?:任务)?(?:进度|状态)$/u.test(query)) return { name: 'dsh_status', value: '' }
  }
  const handoff = explicitHandoff(text)
  const rest =
    handoff?.kind === 'send'
      ? handoff.text
      : clean.replace(new RegExp(prefix + subject + '[，,：: ]*', 'iu'), '')
  if (rest === clean || !rest || rest.length > 480) return
  if (
    /^(?:的|现在|当前)?(?:进度|查进度|查询进度|任务进度|状态|任务状态|做到哪了|做到哪里了|完成了吗)$/u.test(
      rest,
    )
  )
    return { name: 'dsh_status', value: '' }
  if (/^(?:的|查看|查询|告诉我|读出|播报)?(?:任务)?结果(?:是什么|怎么样)?$/u.test(rest))
    return { name: 'dsh_result', value: '' }
  if (/^(?:新建|创建|开)(?:一个)?(?:专用)?会话$/u.test(rest))
    return { name: 'dsh_session_create', value: '' }
  if (/^(?:恢复|继续)(?:上次|之前的)?(?:专用)?会话$/u.test(rest))
    return { name: 'dsh_session_resume', value: '' }
  // Sharing the handoff parser keeps the fallback from stripping a name
  // off a refusal or treating “处理一下” as a new standalone task.
  if (handoff?.kind !== 'send') return
  return {
    name: /^(?:改成|改为|调整|追加|更改|换成)/u.test(handoff.text) ? 'dsh_steer' : 'dsh_chat',
    value: handoff.text,
  }
}
