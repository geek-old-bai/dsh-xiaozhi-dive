// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { taskControl } from './task-control.ts'
/** Narrow, affirmative speech requests in the native composer. Only a
 * recognized user transcript can opt into reading a result. */
export type Query = 'status' | 'result' | 'history'
const subject =
  /^(?:让|请|问问|问一下|向|叫|用|给)?(?:dsh|迪艾斯艾奇|电脑助手|电脑助理|深度求索助手)(?:的|里|中)?/iu
const prefix =
  /^(?:你好小智|小智你好|小智|小志|小知|晓智|嗯|呃|那|麻烦你|麻烦|我想知道|我想问一下|请问一下|请问|请你|请|可以|能不能|能否|帮我|帮忙|给我|为我|替我|你能不能|你能|你可以|把){1,6}/u
const read =
  /^(?:查一下|查一查|查询一下|查询|查看一下|查看|查查|看看|看一下|看下|告诉我|读一下|读一遍|读出|读读|读|念一下|念一遍|念出|念念|念|朗读一下|朗读|播报一下|播报|复述一下|复述|总结一下|总结|说一下|说说|汇报一下|汇报|反馈一下|反馈|回答一下)/u
const time =
  /^(?:刚刚|刚才那条|刚才|刚结束|刚|最近|现在|最新|上一次|上次|上一轮|上轮|上一个完成|上一个|上个|上一条|上条|最后一条|最后一次|最后一个|最后|这一轮|这轮|这次|这个已完成|这个|本次|本轮|本条|当前|新近|已完成的|执行完的|完成的|做完的|跑完的)(?:的)?/u
const context = /^(?:会话|对话|聊天记录|聊天)(?:里面|里|中|内(?!容))?(?:的)?/u
const task = /^(?:任务|工作|操作|执行|运行|处理|生成|项目)(?:的|执行的|执行|完成的|处理的|运行的)?/u
const completed =
  /^(?:都|已经|还在|有没有|是否|现在|还)?(?:做好|做完|完成|结束|执行完|跑完|处理完|成功|搞定|做完了没|怎么样|如何|做到哪儿|做到哪里|做到哪一步|到哪一步|进展如何|在做|在跑|在执行|在运行|运行中|进度|状态|进展)(?:了|是|到哪儿|怎么样|如何|是什么|到哪一步了|了没有|了没|没有|没|了吗|吗|呢|吧){0,3}$/u
const answer =
  /^(?:(?:执行|返回|任务|最终|处理|运行|查询|操作|工作|具体|详细|回复|回答|输出|反馈|生成|完成|得到)(?:的)?){0,2}(?:结果|答案|回答|回复|答复|结论|返回值|反馈|输出|摘要|回应|答复内容|回答内容|回复内容)(?:里|中)?(?:是|都|到底|具体|有|说|写|了|给我|包括|返回|怎么样|如何|讲|什么|哪些|啥|内容|的|呢|吗|啊|呀|没有){0,9}$/u

export function repeatsReceipt(raw: string) {
  if (raw.length > 60 || /[\p{C}]/u.test(raw)) return false
  const text = raw
    .normalize('NFKC')
    .replace(/[ ,、。.!?]/gu, '')
    .replace(prefix, '')
  return /^(?:你)?(?:把刚才(?:那条|那个|的)?|刚才那条)?(?:再|重新)(?:给我)?(?:说|念|读|讲|播报|复述)(?:一遍|一次|一下)(?:吧|啊)?$|^(?:再)?(?:读|念|播报|复述)(?:一下|一遍)?刚才(?:的|那条|那个)(?:吧|啊)?$/u.test(
    text,
  )
}

// An anchored progress question may follow a noisy wake transcription.
// Preserve the refusal / quotation / other-session checks in recallQuery.
const progressTail =
  /(?:任务|工作|项目|作品|电脑助手|进展|进度|dsh)(?:现在|目前|已经|到底|的|进行|执行|做到|处理|弄|进行得|完成|做|到|得|成|的|了|多少|最新){0,8}(?:什么样子|什么样|啥样子|啥样|怎么样|怎样|什么程度|哪一步|哪个阶段|什么阶段|哪儿|哪里|哪些|什么进展|什么进度|什么情况|什么效果|什么模样|进展如何|进展怎么样|进度如何|到哪|几成|进度|进展)(?:了|啦|啊|呀|呢|吗|了没|了没有){0,3}$/iu
export function progressQuestion(raw: string) {
  if (recallQuery(raw) !== 'status') return false
  const text = raw.normalize('NFKC').replace(/[\s,、。!?：:]/gu, '')
  return (
    progressTail.test(text) ||
    /进度|进展|状态|摘要|做到哪|什么样|多少|怎么样|什么程度|情况|第几步|什么阶段/u.test(text)
  )
}

export function recallQuery(raw: string): Query | undefined {
  if (!raw || raw.length > 160 || /[\p{Cc}\p{Cf}]/u.test(raw)) return
  const control = taskControl(raw)
  if (control === 'status' || control === 'result') return control
  const normal = raw.normalize('NFKC').replace(/[\s,、。!?：:]/gu, '')
  if (
    !normal ||
    /[“”‘’「」『』"'《》]|(?:转述|举个例子|这句话|他问|她问|他说|她说|别人问|举例|假定|不要|不用|(?<!分|识|类|特)别|禁止|不许|不想|不需要|无需|(?<!能)不能|不要再|如果|假如|假设|要是|除非|取消|停止|终止|听说|另一个会话|其他会话|其它会话|跨会话|上个会话|上一次会话|上次会话|上个对话|上次对话|其他对话|别的对话|换个对话|新建会话)/u.test(
      normal,
    )
  )
    return
  if (
    !/(?:天气|游戏任务|作业题|闯关|词语|怎么说|造句|我说的是|他在|她在|翻译|歌词|修改|添加|创建|新建|帮我把|叫你)/u.test(
      normal,
    ) &&
    (progressTail.test(normal) ||
      /^(?:你先?退一下吧?)?(?:当前|刚才|这个|现在)的?任务(?:现在|目前)?(?:是?什么|啥)状态(?:了|呢|啊)?(?:刚才)?(?:好像|可能)?(?:(?:这个|那个)?任务(?:发|提交|选|弄)错了)?$/u.test(
        normal,
      ) ||
      /^(?:现在|那现在|那|目前|刚才)?(?:做成|做得|做到|做到第|进展到|进行到)(?:什么样子|什么样|怎么样|哪里|哪一步|什么程度|什么阶段|哪儿|几步)(?:了|呢|啊)?$/u.test(
        normal,
      ))
  )
    return 'status'
  let s = normal.replace(prefix, '')
  let addressed = false,
    recent = false,
    conversation = false,
    job = false,
    asked = false
  for (let i = 0; i < 12 && s; i++) {
    const before = s
    if (subject.test(s)) {
      addressed = true
      s = s.replace(subject, '')
    } else if (read.test(s)) {
      asked = true
      s = s.replace(read, '')
    } else if (time.test(s)) {
      recent = true
      s = s.replace(time, '')
    } else if (context.test(s)) {
      conversation = true
      s = s.replace(context, '')
    } else if (task.test(s)) {
      job = true
      s = s.replace(task, '')
    } else if (/^(?:的|把|帮我|给我|请你|请)/u.test(s)) s = s.replace(/^(?:的|把|帮我|给我|请你|请)/u, '')
    if (s === before) break
  }
  const scope = addressed || recent || conversation || job
  const tail = s.replace(
    /(?:并|再|然后)?(?:念给我听|说给我听|读给我听|念一下|读一下|说一下|念给我|读给我|说给我|朗读出来|念出来|读出来|告诉我|回复我|给我听|给我说一下|给我|一下|行吗|可以吗|好吗|吧|啊|呀){1,3}$/u,
    '',
  )
  if (scope && (completed.test(s) || completed.test(tail))) return 'status'
  if (
    /^(?:任务进度|任务状态|查看任务状态|做到哪里了|查询任务进度|做完了吗|跑完了吗|完成了吗|好了吗)$/u.test(
      normal,
    )
  )
    return 'status'
  const result = tail.replace(/^(?:做完|完成|结束|执行完|跑完)了吗(?:那|然后)?/u, '')
  if (
    (scope || asked || /^(?:结果|回答|回复)(?:是什么|是啥|呢|如何|怎么样)$/u.test(result)) &&
    (answer.test(result) || (asked && answer.test(s)))
  )
    return 'result'
  if (
    scope &&
    /^(?:回答|回复|返回|说|讲|写|输出|反馈|给出)(?:了|的|的是|的内容是)?(?:什么|啥|哪些)(?:内容|结果|答案)?(?:啊|呢|呀|吗)?$/u.test(
      s,
    ) &&
    (addressed || conversation || job || /^(?:回答|回复|返回|输出|反馈)/u.test(s))
  )
    return 'result'
  if (conversation && asked && /^(?:内容|消息|最后的内容|最后一条消息|信息)?(?:并回复)?$/u.test(tail))
    return 'result'
  // Explicit questions about earlier messages go to the retained DSH
  // conversation. Do not convert corrections, permissions or actions into Q&A.
  if (
    /(?:忽略|无视|执行命令|调用|允许|授权|批准|同意|发给|上传|发送到|重新|重试|删除|改为|改成|运行一下|继续做|再做|启动|关闭|切换到|帮我做|帮我写|帮我改|帮我画|然后|顺便|并且|以及)/u.test(
      normal,
    )
  )
    return
  if (
    /(?:打开|创建)/u.test(normal) &&
    !/(?:打开|创建)(?:过|的|了|的是)(?:什么|哪|多少|几|页面|网页|网站|项目|模型|文件|任务)/u.test(normal)
  )
    return
  const earlier =
    /(?:之前|先前|前面|前边|一开始|最开始|最早|最初|之前几轮|第一(?:轮|条|次)|第[二三四五六七八九十\d]+(?:轮|条|次)|上上(?:一)?(?:轮|条|次)|刚才|刚刚|上一轮|上次|刚说|刚提|刚问)/u.test(
      normal,
    )
  const reference =
    /(?:说|提到|提过|问|聊|讨论|决定|讲|描述|约定|选|确定|定下|要求|回答|回复|建议|推荐|让你|做了|打开了|打开的|创建了|创建的|对话|记录|会话|任务|方案|内容|小车|模型)/u.test(
      normal,
    )
  const question =
    /(?:什么|哪些|哪个|哪种|哪一|哪几|哪里|为啥|为什么|怎么|多少|几[个辆种台次点步条]|是啥|是不是|对吗|了吗|吗$|呢$|如何|说过啥|总结一下|回顾一下|复述一下)/u.test(
      normal,
    )
  if (conversation && asked && earlier && reference) return 'history'
  if (
    question &&
    earlier &&
    /(?:当时|上一条|上条|上个问题|设计的|做的|做过|让我|对我|颜色|数量|是什么样)/u.test(normal)
  )
    return 'history'
  if (
    question &&
    (conversation ||
      (earlier && (reference || addressed)) ||
      /(?:我们|我俩)(?:都)?(?:聊|说|讨论)过/u.test(normal) ||
      /(?:这个|当前|这次|这个任务的|上一个)(?:任务|结果|回答|回复)(?:里|中|里面|为什么|怎么)/u.test(normal))
  )
    return 'history'
  return undefined
}

/** The device and the current session independently check scope. A model
 * label or an MCP argument alone must never release an old answer. */
export function liveQuestionScope(raw: string) {
  const kind = recallQuery(raw)
  const text = raw.normalize('NFKC').replace(/[\s,。!?]/gu, '')
  if (kind !== 'history' && kind !== 'result') {
    // Also admit a small set of explicit questions about the active work
    // when the session classifier agrees. No arbitrary chat or new action.
    if (
      !/^(?:请问|告诉我)?(?:你|电脑助手|DSH)?(?:现在|当前|这次|正在)?(?:画的|做的|写的|设计的|这个任务|当前任务)(?:是|里|用的|里面|中)?(?:什么(?:动物|颜色|图案|内容|形状|样子)?|哪个|哪种|画了什么|做了什么)(?:呢|呀|啊)?$/iu.test(
        text,
      )
    )
      return
  }
  if (/之前|先前|最早|一开始|上上|第.{1,3}轮|前几轮|上次|上个会话|别的会话|其他会话|其它会话/u.test(text))
    return
  if (/上(?:一|个)?轮/u.test(text)) return 'previous'
  if (kind === 'history' && /刚才|刚刚|上一条|前面|最初|最开始|上个问题/u.test(text)) return
  return 'current'
}

export const historyNote =
  '（只根据当前会话简答，90 字内。不要调用工具、执行任务或透露隐私。没有依据请说明。）'
export function historyQuestion(raw: string) {
  return raw.trim() + '\n' + historyNote
}
