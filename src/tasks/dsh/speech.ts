// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { confirmWords, decision, type Confirmation } from './confirmation.ts'
import { drawingRequest } from './drawing-request.ts'
import { spokenTask } from './route.ts'
import { uncertainControl } from './task-control.ts'
import { discussionOrRefusal, revisionRequest } from './follow-up.ts'

// In review mode a separate local grammar verifies the unedited draft.
// Real-time mode still intercepts these controls before routing a prompt.
export const conversationControls = {
  stop: ['退出语音', '关闭语音', '结束语音', '挂断'],
  cancel: ['停止当前任务', '停止任务', '取消任务', '停止这个任务', '取消当前任务'],
  quiet: ['停止', '停', '取消', '停一下', '暂停朗读', '停止朗读', '暂停一下', '打断', '先别说了'],
  status: ['查询任务进度', '任务进度', '任务状态', '做到哪里了', '查看任务状态'],
  read: ['读一下结果', '朗读结果', '读出回答', '读一下回答', '再读一遍'],
  again: ['上一轮讲了什么', '请继续', '继续', '换一种说法', '再说一遍'],
  create: ['新建会话', '新建专用会话'],
  resume: ['恢复上次会话', '恢复会话'],
} as const

// Keep personal disclosures out of task prompts, including explicit handoffs.
export function personalDisclosure(raw: string): boolean {
  const text = raw.normalize('NFKC').replace(/[\s，,。.!！?？、~～]/gu, '')
  return (
    /不想活|想死|想自杀|伤害自己|割腕|想跳楼|想消失/.test(text) ||
    /^(?:小智)?(?:请你|请|帮我|我想要|我想)?(?:找人陪我|我不开心|我有点难过|我很难过|我想找(?:人|大人|朋友|家人)(?:陪我?)?|请陪陪我|我需要帮助)(?:吧|呀|啦|吗)?$/u.test(
      text,
    )
  )
}
export type Control = keyof typeof conversationControls

// Both the local recognizer and the official STT must keep the microphone
// open on a bare interruption. Only an explicit end-of-call command may close it.
function audioControl(raw: string) {
  if (uncertainControl(raw)) return
  const text = raw
    .normalize('NFKC')
    .trim()
    .replace(/[ ,、]/gu, '')
    .replace(/[。.!]+$/u, '')
    .replace(/^(?:你好小智|小智)?(?:麻烦你|请你|请)?(?:帮我|给我)?(?:先)?/u, '')
  if (/^(?:挂断(?:小智|电话|通话)?|(?:关闭|退出|结束)(?:小智)?(?:语音|通话))(?:吧|啊)?$/u.test(text))
    return { kind: 'stop' as const, text: '结束语音' }
  if (
    /^(?:取消|打住|打断(?:一下|回答|播报|朗读|你)?|别说(?:话)?|别讲|不要说(?:话)?|不用说|停止(?:说话|回答|播放|播报|朗读)?|暂停(?:一下|播报|播放|朗读)?|停|停一停|停一下|停下(?:来)?|等一下|等等|等一等|听我说|让我说|先听我说)(?:了|吧|啊)?$/u.test(
      text,
    )
  )
    return { kind: 'quiet' as const, text }
}

export function controlText(text: string): { kind: Control | 'draft' | 'invalid'; text: string } {
  const clean = text
    .normalize('NFKC')
    .trim()
    .replace(/[。,.!?，！？、]+$/u, '')
    .trim()
  if (
    !clean ||
    clean.length > 480 ||
    /[\p{Cc}\p{Cf}]/u.test(clean) ||
    confirmWords.some((w) => w === clean)
  )
    return { kind: 'invalid', text: '' }
  const audio = audioControl(text)
  if (audio) return audio
  for (const [name, list] of Object.entries(conversationControls)) {
    // These local vocabulary hints must not bypass the full-utterance checks.
    if (name === 'stop' || name === 'quiet' || name === 'cancel') continue
    if (list.some((item) => item === clean)) return { kind: name as Control, text: clean }
  }
  const request = spokenTask(text)
  if (request) {
    if (request.name === 'dsh_cancel') return { kind: 'cancel', text: '' }
    if (request.name === 'dsh_status') return { kind: 'status', text: '' }
    if (request.name === 'dsh_result') return { kind: 'read', text: '' }
    if (request.name === 'dsh_session_create') return { kind: 'create', text: '' }
    if (request.name === 'dsh_session_resume') return { kind: 'resume', text: '' }
    if (request.name === 'dsh_chat' || request.name === 'dsh_steer')
      return { kind: 'draft', text: request.value }
  }
  return { kind: 'draft', text: clean }
}
export function voiceChoice(
  review: Confirmation,
  text: string,
  now: number,
  input: string,
  running: boolean,
) {
  if (conversationControls.cancel.some((v) => v === text))
    return review.steer &&
      running &&
      input === review.text &&
      now >= review.started &&
      now - review.started <= 30000
      ? 'cancel'
      : 'retry'
  return decision(review, text, now, input, running)
}

/** The cloud STT often includes "小智，" and end punctuation. Normalize only
 * complete controls. A quoted, negative or conditional stop is not a command. */
export function callControl(raw: string) {
  const text = raw.normalize('NFKC').trim()
  const original = controlText(text)
  if (original.kind !== 'draft') return original
  const plain = text.replace(/^(?:小智[,、 ]*)?(?:麻烦你|请你|请)? *(?:帮我)? */u, '')
  if (plain === text) return original
  const normalized = controlText(plain)
  if (normalized.kind !== 'draft' && normalized.kind !== 'cancel') return normalized
  return original
}

/** Recognize navigation language only. DSH chooses its own tool and still
 * owns application access prompts. No URLs or commands are executed here. */
export function browserRequest(text: string, context: boolean) {
  const words = text
    .normalize('NFKC')
    .trim()
    .replace(/[\s,.。!、]+$/u, '')
    .replace(
      /^(?:你好小智|小智)?[,、\s]*(?:请你|请|麻烦你|麻烦|你能不能|能不能)?[,、\s]*(?:帮我|给我|替我)?[,、\s]*/u,
      '',
    )
    .replace(/(?:一下|吧|好吗|可以吗|谢谢)[.。\s]*$/u, '')
    .replace(/\s/g, '')
  const open =
    /^(?:(?:使用|用|在|通过)(?:电脑|电脑操作|电脑上|自动电脑操作|CUA|浏览器|谷歌浏览器|Chrome|Edge)(?:上|里|中)?(?:帮我)?)?(?:打开|访问|进入|启动|切换到|切到)(?:一下|下|一个)?(?:电脑上的|网页版的?|浏览器中的?)?(?:小红书|哔哩哔哩|B站|百度|知乎|浏览器|谷歌浏览器|Chrome|Edge)(?:首页|主页|网页版|网站|官网|页面|应用|客户端|APP)?$/iu
  if (open.test(words)) return 'open'
  if (!context) return
  if (
    /^(?:(?:请|再|继续|页面|网页|把页面|把网页|小红书|浏览器|在小红书上|在小红书里|在当前页面)[,、]*){0,2}(?:(?:(?:向|往|朝)?[上下](?:滚动|滚|翻|滑动|滑)|(?:滚动|滚|翻|滑动|滑)(?:向|往)?[上下])(?:一页|一屏|一下|一点|半页|半屏|一段)?|(?:返回|回到|滚动到|滚到|滑到)(?:页面|网页)?(?:顶部|最上面|页首|首页)|返回上一页)$/u.test(
      words,
    )
  )
    return 'navigate'
  return
}

/** Recognition, never a device-proposed argument, is the source of an unreviewed
 * linked request. Plain small talk and intent to open/share/approve stay separate.
 * The direct local DSH channel accepts free conversation. */
export function linkedTask(raw: string, running: boolean, completed = false) {
  const phrase = raw.normalize('NFKC').trim()
  if (!phrase || phrase.length > 480 || /[\p{Cc}\p{Cf}]/u.test(phrase)) return
  if (personalDisclosure(phrase) || discussionOrRefusal(phrase)) return
  const request = spokenTask(phrase)
  if (request)
    return request.name === 'dsh_chat' || request.name === 'dsh_steer' ? request.value : undefined
  const c = controlText(phrase)
  if (c.kind !== 'draft') return
  const drawing = drawingRequest(phrase)
  if (drawing) return drawing.kind === 'request' ? c.text : undefined
  if (browserRequest(c.text, running)) return c.text
  if ((running || completed) && revisionRequest(phrase)) return c.text
  const body = c.text.replace(
    /^(?:小智[,、 ]*)?(?:我想要|我需要|我想|麻烦你|请你|请|(?:你)?(?:能不能|能否|可以|能)(?=帮我|给我))?\s*(?:帮我|给我)?\s*/u,
    '',
  )
  if (!body || /^(?:不必|如果|假如|可以吗|正在|能不能|怎么|为什么)/u.test(body)) return
  if (/^(?:不要|不用|别|不想)(?:再)?(?:停止|取消|中止|终止|挂断|打断|关闭)/u.test(body)) return
  // A running task does not make every conversational "继续" or "换个" a steer.
  if (
    /^(?:继续|再|换个|换一个|我要|还是|不要|不用|别|请)*(?:讲(?:个|一个)?(?:故事|笑话)|讲下去|告诉我|读给我听|陪我|唱歌|聊|说话|说了|笑话|故事|听故事|你说)/u.test(
      body,
    )
  )
    return
  if (/^(?:不要了|不用了|别了|我要休息|我要睡觉|我要走了|不对|错了|等等|再来一次|换一个)$/u.test(body))
    return
  if (
    /^(?:检查|查看|分析|看看|看一下|找一下|整理|总结|解释|测试|检查一下|打开|列出|运行).{0,24}(?:工作区|项目|目录|源码|代码|文件|工程|仓库|程序|构建|组件|插件|报错|日志|测试|模型|对话|会话)/u.test(
      body,
    )
  )
    return c.text
  if (
    /^(?:创建|新建|生成|设计|制作|建模|渲染|绘制|编写|编程|实现|开发|搭建|修复|调整|导出|修改|编辑|优化|绘画|做个|做一个|做两个|做一辆|画个|画一个|画一辆).+/u.test(
      body,
    )
  )
    return c.text
  if (/^把.{1,80}(?:改成|换成|改为|调整为|改一下|改下|放大|缩小|导出).*/u.test(body)) return c.text
  if (
    running &&
    /^(?:改成|改为|把|改一下|改下|改用|不要|不用|别用|只要|再加|加上|换成|换个|增加|追加|补充|更改|保留|去掉|颜色|数量|稍微|小一点|大一点|继续(?:做|执行|修改|刚才|完成|上一个|这个)|等等[, ]|不对|错了|应该是|还是用|再做|再来)/u.test(
      body,
    )
  )
    return c.text
  return
}
