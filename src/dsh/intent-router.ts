// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { encode, tokens } from './semantic.ts'
import { weights } from './semantic-weights.ts'
import { vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { taskControl, uncertainControl } from '../tasks/dsh/task-control.ts'
import { safeInput, type IntentInput, type Meaning } from './intent-contract.ts'

export const contextWindow = 90_000
export const followWindow = 15_000

const clean = (raw: string) =>
  raw
    .normalize('NFKC')
    .trim()
    .replace(/[ ,、]/gu, '')
    .replace(/[.!?。]+$/gu, '')
    .replace(/^(?:你好小智|小智)?(?:请你|请|帮我)?/u, '')

// Never synthesize the object of an abbreviated stop. Its only possible
// referent is the pinned, just-queried task, not an older model prediction.
export function ellipticalStop(raw: string) {
  // Ambiguous terminal punctuation can only trigger clarification. Do not
  // pass a stripped command to a model or the explicit DSH handoff path.
  if (uncertainControl(raw) && taskControl(clean(raw)) === 'cancel') return true
  return /^(?:那就|那|那还是|那先|还是|就)(?:先)?(?:取消|停掉|停下|关掉|停止)(?:吧|好了|了吧)?$/u.test(
    clean(raw),
  )
}
export function stopQuestion(recent: boolean) {
  return recent
    ? '要停止刚才查询的 DSH 任务吗？请说“取消任务”。'
    : '想停止播报，还是停止当前任务？请说“打断”或“取消任务”。'
}

type Hit = { layer: 'rule' | 'context'; value: Meaning }
const chat: Meaning = {
  label: 'chat',
  target: 'none',
  action: '',
  detail: '',
  link: 'none',
  missing: 'none',
}
const uncertain: Meaning = { ...chat, label: 'unclear', missing: 'intent' }

export function classifyLocal(text: string) {
  const { topic, coverage, margin, confidence } = encode(weights, tokens(text))
  return {
    topic,
    coverage,
    margin,
    confidence,
    confident: coverage >= 0.6 && confidence >= 0.88 && margin >= 0.35,
  }
}
export function freshContext(start?: number, now = performance.now()) {
  return start !== undefined && now >= start && now - start < contextWindow
}

// Only an explicit question about work may request actual session content.
// Neither classifier confidence nor a device tool proposal is a sharing grant.
export function asksForProgress(raw: string) {
  const s = clean(raw)
  return (
    !vetoAutomatic(raw) &&
    !/[“”"'‘’]|别的|其他|上个会话|如果|假如|假设|转述|不许|不要|不用|别说|故事|天气|歌词|造句|翻译|你在忙|你忙/u.test(
      raw,
    ) &&
    /进展|进度|进程|执行情况|完成多少|做到哪|到哪一步|做得怎么样|进行得怎么样|干得怎么样|刚才那个怎么样|任务.{0,6}(?:情况|状态|怎么样)|(?:画|处理|执行|完成)到哪/u.test(
      s,
    )
  )
}

export class TopicMemory {
  #until = 0
  #topic: 'audio' | 'chat' | 'work' = 'work'
  clear() {
    this.#topic = 'work'
    this.#until = 0
  }
  observe(raw: string, label?: string, now = performance.now()) {
    if (label === 'edit' || label === 'task' || label === 'status' || label === 'ask') {
      this.clear()
      return
    }
    if (label && label !== 'chat') return
    const result = classifyLocal(raw)
    if (
      /音量|声音|说话|朗读|大声|小声|语速|听不清|听不见|听不到|耳机/u.test(raw) ||
      (result.confident && result.topic === 'audio')
    )
      this.#topic = 'audio'
    else if (label === 'chat' && !(result.topic === 'art' && result.confident)) this.#topic = 'chat'
    else return
    this.#until = now + contextWindow
  }
  conflict(raw: string, now = performance.now()) {
    if (now >= this.#until || this.#topic === 'work' || !editSlots.some((p) => p.test(clean(raw)))) return
    return this.#topic === 'audio'
      ? '你是想调声音，还是修改作品？请说清楚要调整的对象。'
      : '你想改哪一个？请说出作品或对象的名字。'
  }
}
const editSlots = [
  /^(?:把它|把这个|再|给它)?(改成|换成|改为|换为|涂成|调成)((?:浅|深|淡|亮|天|草|粉|橘|湖|墨)?[红橙黄绿青蓝紫黑白灰粉棕]色)(?:吧|呀)?$/u,
  /^(?:把它|把这个|再|给它)?(放大|缩小|加粗|变细|加宽|缩窄|大|小|高|矮|亮|暗|粗|细|宽|窄)(一点点|一点儿|一点|一些)(?:吧|呀)?$/u,
  /^(?:把它|再|给它)?((?:往|向)[上下左右]移(?:动)?)(一点点|一点|一些|[一二三四五六七八九十两\d]{1,3}(?:毫米|厘米|像素))(?:吧|呀)?$/u,
]

export function localIntent(input: IntentInput, fresh: boolean): Hit | undefined {
  if (!safeInput(input)) return
  const { speech, brief, pending } = input
  const text = clean(speech)
  if (
    /^(?:暂时|现在|先|还是)?(?:不想|别|不要|不用|不必|不需要|请勿|不准)(?:再|帮我)?(?:转人工|退出任务|终止|取消|停止|关掉|关闭|结束|打断|发给DSH|提交)(?:当前|这个|现在)?(?:的)?(?:DSH|电脑助手)?(?:任务|工作)?(?:了|吧|啊)?$/iu.test(
      text,
    )
  )
    return { layer: 'rule', value: chat }
  if (pending || vetoAutomatic(speech)) return
  if (/^(?:你好|早上好|晚上好|晚安|谢谢你|谢谢|多谢|辛苦了|拜拜|再见)(?:呀|啊|啦|哦)?$/u.test(text))
    return { layer: 'rule', value: chat }
  if (
    text.length > 28 ||
    /[“”"'‘’。；,，、]|(?:如果|假设|或者|还是|然后|接着|但是|不要|取消|停止|关掉|关闭|授权|允许|审批|他说|她说|我说|怎么说|别的|其他)/u.test(
      speech.trim().replace(/[。！？!?]+$/gu, ''),
    )
  )
    return
  const active = brief.state === 'running' || brief.state === 'finished'
  if (
    fresh &&
    active &&
    !/[你我他她]|假如|举例|翻译|歌词|讲到|好不好|好看|作业|别说|别告诉|不要|允许|任务管理器/u.test(text) &&
    /(?:吗|没|了|呀|呢|啦|哪儿|哪里|没有|如何|进展|多少|哪一步|怎样)$/u.test(text)
  ) {
    const prediction = classifyLocal(text)
    if (
      prediction.confident &&
      prediction.topic === 'status' &&
      speech.includes(text) &&
      /进展|进度|到哪|进行|完成|做|工作|画完|干得|忙|卡住|处理|跑|弄完|刚才那个|执行|结束|有结果/u.test(
        text,
      )
    )
      return {
        layer: 'context',
        value: {
          ...chat,
          label: 'status',
          target: 'current',
          action: text.slice(0, 2),
          detail: text.slice(2),
        },
      }
  }
  if (/[?？]/u.test(speech)) return
  for (const pattern of editSlots) {
    const slots = pattern.exec(text)
    if (!slots) continue
    const [, action, detail] = slots
    if (!speech.includes(action + detail)) return
    // A persisted artifact has its own selection, ambiguity and version checks.
    if (brief.work && !fresh) return
    // No reuse of an expired or unbound implicit object.
    if (!fresh || !active || !brief.task)
      return { layer: 'context', value: { ...uncertain, missing: 'target' } }
    if (
      !/(?:画|图|设计|插画|模型|海报|卡片|图标|贴纸|配色|绘制|形状|SVG|3D)/iu.test(
        brief.task + ' ' + (brief.work ?? ''),
      )
    )
      return
    return { layer: 'context', value: { ...chat, label: 'edit', target: 'current', action, detail } }
  }
  return
}
