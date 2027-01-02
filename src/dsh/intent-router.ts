// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { encode, tokens } from './semantic.ts'
import { weights } from './semantic-weights.ts'
import { desktopDiscussion } from './desktop-intent.ts'
import { isHandoffQuestion, vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { speechBody } from '../tasks/dsh/current-task.ts'
import { drawingRequest, drawingSubject } from '../tasks/dsh/drawing-request.ts'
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

// An unanswered choice must not fall through to a drawing or website
// heuristic when the classifier is unavailable.
export function nonAction(speech: string): Hit | undefined {
  // Asking for advice is not permission to resume or retry work.
  if (
    /^(?:那|现在)?(?:接下来|下一步|然后)(?:我|我们)?(?:该|应该|要|可以)?(?:怎么做|怎么办|做什么|干什么|如何处理)(?:呢|呀|啊)?$/u.test(
      clean(speech),
    )
  )
    return { layer: 'rule', value: chat }
  if (isHandoffQuestion(speech) || desktopDiscussion(speech)) return { layer: 'rule', value: chat }
  if (
    /(?:关掉|关闭|关了)/u.test(speech) &&
    /(?:标签页|选项卡|网页|页面)/u.test(speech) &&
    (/[?？]/u.test(speech) ||
      /^(?:怎么|如何|为什么|请问|你能|能否|可以|如果|假如|他说|她说|比如|先别|不要|别|请勿)|(?:了吗|了没|了没有)$/u.test(
        clean(speech),
      )) &&
    !/[,，、。].+/u.test(speech.trim().replace(/^(?:你好小智|小智)[,，、 ]*/u, ''))
  )
    return { layer: 'rule', value: chat }
  // Keep the original question marks and ability verbs. The older fallback
  // normalizes both away and could otherwise submit a capability question.
  if (
    /^(?:(?:你好小智|小智|帮我|麻烦你|请你|请)[，,、 ]*)*(?:打开|启动|访问|切换到|切到)[^，,。?？]{1,24}[?？]$/u.test(
      speech.trim(),
    )
  )
    return { layer: 'rule', value: uncertain }
  if (/(?:画|绘制|打开|启动|搜索|改成|换成).{1,24}(?:还是|或者|二选一)/u.test(speech))
    return { layer: 'rule', value: { ...uncertain, missing: 'target' } }
}

// A whole, affirmative command with both slots present does not need the
// model to repeat it. Feed the same evidence checker as model decisions.
function concreteWork(input: IntentInput, fresh: boolean): Hit | undefined {
  const { speech, brief } = input
  if (
    speech.length > 80 ||
    /[?？“”"'‘’「」『』]|假如|如果|比如|或者|还是|要不|也许|打算|以后|已经|怎么|是否|能否|好不好|想问|觉得|他说|她说|听说|审批|授权|允许|确认|取消|停止|登录|发送|上传|删除|脚本|命令/u.test(
      speech,
    )
  )
    return
  const text = speechBody(speech).replace(/吧$/u, '')
  const match = (
    label: 'task' | 'edit',
    target: 'new' | 'session' | 'current',
    action: string,
    detail: string,
  ): Hit | undefined => {
    if (!action || !detail || !speech.includes(action) || !speech.includes(detail)) return
    return {
      layer: label === 'task' ? 'rule' : 'context',
      value: { ...chat, label, target, action, detail },
    }
  }
  const drawing = drawingRequest(speech)
  if (
    drawing?.kind === 'request' &&
    /^(?:我想要|我要|我想|要|我需要|再)?(?:绘制|画)(?:一|个|只|张|幅|辆)/u.test(text)
  ) {
    const action = text.includes('绘制') ? '绘制' : '画'
    return match('task', 'new', action, drawing.subject)
  }
  const creation =
    /^(创建|新建|制作|生成|设计|做)(?:[一两二1-2]?[个辆幅张份款座])?((?:3 *D|三维|三 *D|SVG|矢量|立体)? *(?:小车|小汽车|汽车|车模|模型|图标|海报|网页|网站|游戏|卡片|动画)(?:模型|图片|插画)?)$/iu.exec(
      text,
    )
  if (creation) return match('task', 'new', creation[1], creation[2].trim())
  if (brief.state === 'empty' || brief.state === 'unavailable') return
  // An explicitly named project edit can follow a stopped turn. Never
  // attach it to a guessed file or resume the stopped instruction.
  const project =
    /^(?:来)?把(?:当前|这个)(?:的)?项目(?:给)?改(?:一下|了)[,、 ]*把([\p{L}\p{N} ]{1,16}?)(?:给)?改(?:一下|了)$/u.exec(
      text,
    )
  if (project) return match('edit', 'session', '改', project[1])
  if (
    !brief.task ||
    !/画|图|设计|模型|海报|卡片|作品|绘制|配色|SVG|3D/iu.test(brief.task + (brief.work ?? ''))
  )
    return
  // A named subject can refer to a completed drawing even after reconnect.
  // A pronoun only binds to an active, fresh conversational subject.
  const named = (subject: string) => {
    if (/^(?:它|它的|这个|这只)$/u.test(subject)) return fresh
    const name = subject.replace(/^(?:刚才|刚刚)?(?:的|这个|那个|这只|这辆|这张)?/u, '')
    return !!name && !!brief.task?.includes(name)
  }
  // A colour may modify a repeated noun (“红苹果改成青苹果”). Both the
  // delivered work and the two spoken references must agree on that noun.
  const recolor =
    /^(?:就改|把|将)?(?:刚才的?|刚刚的?)?(?:这个|那个|这只|这辆|这张)?([\p{Script=Han}]{1,10})(?:[,、 ]*把它)?(改成|换成|改为|换为)([红橙黄绿青蓝紫黑白灰粉棕]色?的?([\p{Script=Han}]{2,7}))$/u.exec(
      text,
    )
  if (brief.work && recolor) {
    const [, from, action, detail, noun] = recolor
    const same = from === noun || from.replace(/^[红橙黄绿青蓝紫黑白灰粉棕]色?的?/u, '') === noun
    if (
      (same || (fresh && from === '它')) &&
      (brief.task.includes(noun) || brief.work.includes('提到' + noun))
    )
      return match('edit', 'current', action, detail)
  }
  const color =
    /^(?:把|将)?([\p{L}\p{N} ]{1,18}?)(改成|换成|改为|换为|涂成|调成)((?:浅|深|淡|亮|天|草|粉|橘|湖|墨)?[红橙黄绿青蓝紫黑白灰粉棕]色)$/u.exec(
      text,
    )
  if (color && (named(color[1]) || /^(?:背景|底色|车身|外套|衣服|杯身|边框|轮廓)$/u.test(color[1])))
    return match('edit', 'current', color[2], color[3])
  const add =
    /^(?:给|在)(?:刚才的|这只|这个)?([\p{L}\p{N}]{1,12}?)(?:画里|图里|里面|上面|上|里)?(?:再)?(加上|加|添加|画上|穿上|戴上)([\p{L}\p{N} ]{1,20})$/u.exec(
      text,
    )
  if (
    add &&
    named(add[1]) &&
    drawingSubject(add[3]) &&
    !/^(?:一?[个只颗件位条张朵]?)(?:元素|东西|内容|什么|一点)?$/u.test(add[3]) &&
    !/不|没|别|说|提醒|许可|权限|然后|并且|文件|完了/u.test(add[3])
  )
    return match('edit', 'current', add[2], add[3])
}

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
  const command = concreteWork(input, fresh)
  if (command) return command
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
