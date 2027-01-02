// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { assistantName } from './handoff.ts'

/** Whole user utterances only. A device tool suggestion is never an input.
 * Normalize the spoken destination separately from the requested operation. */
const destination = new RegExp(assistantName, 'giu')
const polite =
  /^(?:嗯+|呃+|哎|那个|你好小智|小智|请你|请|麻烦你|麻烦|帮我|给我|替我|帮忙|再帮我|你帮我|我想要|我想|你能不能|能不能|可以帮我|现在|先|马上|赶紧|直接|来){0,8}/u
const scope =
  '(?:当前|这个|这项|现在|本次|本轮|这一轮|这次|这一个|正在(?:执行|进行|处理|运行|做|跑)(?:中)?)的?'
const target = '(?:' + scope + ')?(?:DSH的?)?(?:' + scope + ')?(?:任务|工作)'
const cancel = '(?:取消|停止|退出|中止|终止|结束|关闭|关掉|关了|停掉|停下|停了|打断|中断)(?:掉|一下|下来)?'
const stopRequest = new RegExp(
  '^(?:' +
    cancel +
    target +
    '|(?:把|将)' +
    target +
    '(?:给我|给|先|直接)?' +
    cancel +
    '|' +
    target +
    '(?:停掉|关掉|取消掉|停下来))(?:吧|啊|啦|谢谢){0,2}$',
  'u',
)
const read =
  /^(?:请问|帮我|给我|获取|读取|朗读|读出|读|念出|念|查询|查看|查查|查|看一下|看看|告诉我|说一下|说说|汇报|播报|报告|问一下|了解一下|我想知道)(?:一下|下)?/u
const readEnding = /(?:读给我听|念给我听|读出来|念出来|读一下|念一下|播报一下)(?:吧|好吗|可以吗)?$/u
const status =
  /^(?:是|处于|到了|在)?(?:什么|啥|怎样的|哪个)?(?:状态|进度|情况|阶段|进展)(?:是|到|有)?(?:什么|啥|如何|怎样|怎么样|多少|哪里|哪了|哪一步|怎么样了|什么样了)?(?:了|呢|啊|吗|吧|呀|啦|谢谢){0,2}$/u
// A progress receipt already includes the verified excerpt when available.
// ASR may render the list separator as a comma, “、”, or no punctuation.
const statusAndSummary =
  /^(?:(?:状态|进度|进展)(?:以及|还有|和|及|与|跟)?(?:任务|结果|进展|进度)?摘要|摘要(?:和|及|与|跟)?(?:状态|进度|进展))(?:是什么|呢|吧|谢谢)?$/u
const summary = /^(?:最新的?|结果)?摘要(?:是什么|呢|吧|谢谢)?$/u
// A speaker can repeat the same question with a second noun. Match both
// clauses in full. A trailing “摘要是什么” alone cannot override a refusal.
const currentReceipt =
  /^(?:好的?)?(?:当前|这次|本轮|刚才|现在)的?(?:任务的?)?(?:(?:结果|状态|进展)(?:是什么|是啥|怎么样了?|呢)?(?:和|还有|以及)?摘要|摘要(?:是什么|是啥|呢)?(?:和|还有|以及)?(?:结果|状态|进展))(?:是什么|是啥|怎么样了?|呢|读一下|读给我听)?$/u
// ASR often inserts fillers before a read request, or places the verb at
// the end. A pronoun without a named receipt never grants MCP disclosure.
const receipt =
  '(?:刚才|刚刚|上一次|上轮|上一轮|当前|这次|本轮|最后|最新)(?:的)?(?:那条|那个|这条|这个|那份)?(?:任务|回答|回复|回执)?的?(?:摘要|简要结果|简短总结|总结|结果|回执)(?:和(?:结果|摘要))?'
const repeatVerb =
  '(?:你)?(?:再)?(?:给我|帮我|为我)?(?:再)?(?:说|念|读|讲|读出|读取|朗读|播报|复述)(?:一下|下|一遍|一次|出来)?'
const readReceipt = new RegExp(
  '^(?:' +
    repeatVerb +
    receipt +
    '|(?:把|将)?' +
    receipt +
    repeatVerb +
    ')(?:给我听|给我|好吗|可以吗|吧|啊|呀)?$',
  'u',
)
const running =
  /^(?:还在(?:运行|执行|做|处理|跑)|(?:做到|进行到|执行到|到)(?:哪|哪儿|哪里|哪一步|什么阶段)|(?:完成|做完|结束|处理完|跑完|停下|停止|取消)(?:了没|没有|了吗|了没有)|怎么样)(?:了|呢|啊|吗|呀|啦){0,2}$/u

// Keep this evidence until the final transcript is known. Normalizing “取消任务？”
// or “取消任务……” into an imperative would turn a question or pause into consent.
export function uncertainControl(raw: string) {
  return /[?]|\.{2}|。{2}|[,、;]$/u.test(raw.normalize('NFKC').trim())
}

export function taskControl(raw: string): 'status' | 'result' | 'cancel' | undefined {
  if (!raw || raw.length > 128 || /[\p{Cc}\p{Cf}]/u.test(raw)) return
  const normalized = raw
    .normalize('NFKC')
    .trim()
    .replace(/[,.。!?、 ]+$/gu, '')
    .replace(/[ ,、]/gu, '')
    .replace(destination, 'DSH')
  const body = normalized
    .replace(polite, '')
    .replace(/^(?:让|请|叫|用)?DSH(?:的)?/u, '')
    .replace(polite, '')
    .replace(/^那就/u, '')
  // Strip a spoken acknowledgement only when reading. Never do this for
  // cancellation or let the last question erase an earlier instruction.
  const reading = body.replace(/^(?:好的?|我没听清|我没听到)/u, '').replace(polite, '')
  if (currentReceipt.test(reading.replace(/[。!?]/gu, ''))) return 'status'
  if (
    readReceipt.test(reading) ||
    /^(?:当前|刚才|刚刚|本轮|这次)的?(?:任务的?)?(?:计算)?(?:结果|摘要)(?:是什么|是啥|是多少|呢)(?:呀|啊|呢)?$/u.test(
      reading,
    )
  )
    return 'result'
  if (!uncertainControl(raw) && !/能不能|可以帮我/u.test(normalized) && stopRequest.test(body))
    return 'cancel'
  // Read-only requests allow a spoken filler or a missing syllable in
  // “DSH 任[务]状态”. Never repair a stop instruction by guessing its object.
  let tail = normalized.replace(polite, '')
  let topic = false
  let asked = readEnding.test(tail)
  if (asked) tail = tail.replace(/^(?:把|将)/u, '').replace(readEnding, '')
  for (let i = 0; i < 12 && tail; i++) {
    const before = tail
    tail = tail.replace(read, '')
    if (tail !== before) {
      asked = true
      continue
    }
    tail = tail.replace(
      /^(?:是?DSH|任务|工作|项目|进度条|任(?=状态|进度)|当前(?:的?(?:会话|对话)(?:里|中)?)?|本轮|目前|正在执行的任务|正在|还在进行中|现在|这次|这个|执行|运行|处理)(?:的)?/u,
      '',
    )
    if (tail === before) break
    topic = true
  }
  if ((topic || asked) && summary.test(tail)) return 'result'
  if (
    (topic || /现在|DSH|状态|进度|进展/u.test(normalized)) &&
    (status.test(tail) || statusAndSummary.test(tail) || (topic && running.test(tail)))
  )
    return 'status'
  return undefined
}
