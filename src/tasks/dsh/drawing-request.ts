// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { vetoAutomatic } from './handoff.ts'
import { sensitive } from './summary.ts'

// A short instruction can end at the verb or classifier. Keep the user's
// exact words for delivery. Neither a model's caption nor MCP arguments
// supply a subject. Joining across captions needs a self-contained noun.
const lead =
  /^(?:(?:嗯+|呃+|小智你好|你好小智|小智|我说的是|我说|那个|现在|接着|再)[,、 ]*){0,4}(?:(?:我想要|我需要|我想|我要|要|帮忙|麻烦你|请你|请|帮我|给我|替我|你帮我|你给我|我希望你|我让你|让你|你再|再|在(?:画板|画布|图)(?:上|里))[,、 ]*){0,4}(?:绘制|绘画|画)(?:一下|一个|一幅|一张|一辆|一朵|一棵|一条|一头|一只|一匹|一座|一颗|一本|一支|一杯|个|只|幅|张|辆)?[,、 ]*/u
function clean(value: string) {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/[。,!、\s]+$/gu, '')
}
export function drawingSubject(value: string) {
  const subject = clean(value)
  if (!/^[\p{Script=Han}A-Za-z0-9 ]{1,32}$/u.test(subject) || sensitive(subject)) return
  if (
    /^(?:[啊呀哦嗯好是行对停]|我|你|他|她|别|不|请|算了|小智|要|画|再|等|今|刚才|先|打开|关闭|停止|打断|挂断|中止|取消|暂停|中断|删除|清空|运行|执行|改|换|新增|新建|创建|生成|发送|设置|转给|发给|告诉|给我|让|帮|同意|确认|允许|批准|授权|拒绝|说|讲|聊天|听|唱|继续|撤销|任务|电脑|重新|那个|这个|那就|还没)/u.test(
      subject,
    )
  )
    return
  if (
    /(?:什么|怎么|意思|是否|可以吗|怎么样|好不好|好看吗|如何|如果|为什么|谁|哪|多久|能不能|任务|然后|并且|或者|取消|不要|先别|不会|不想|不了|审批|权限|命令|脚本|文件|算了|[吗呢么吧啊呀了]$)/u.test(
      subject,
    )
  )
    return
  return subject
}
export function drawingRequest(raw: string) {
  const line = clean(raw)
  if (!line || line.length > 120 || /[\p{Cc}\p{Cf}]/u.test(raw) || vetoAutomatic(line) || sensitive(line))
    return
  const start = lead.exec(line)?.[0]
  if (!start) return
  const target = line.slice(start.length)
  if (!target || target === '画') return { kind: 'lead' as const }
  const subject = drawingSubject(target.replace(/吧$/u, ''))
  if (
    !subject ||
    /^(?:板|画板|笔|纸|面|得|完|的是|的|一|了|图工具|图软件|图功能)(?:$|[上里下呢])/.test(subject)
  )
    return
  return { kind: 'request' as const, subject }
}
