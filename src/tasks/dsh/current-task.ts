// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { callControl, linkedTask, personalDisclosure } from './speech.ts'
import { discussionOrRefusal, revisionRequest } from './follow-up.ts'
import { drawingRequest } from './drawing-request.ts'
import { revisionIntent } from './revision-intent.ts'

/** Match the official transcript, never free-form model arguments. Keep
 * session commands separate from casual questions and DSH approval UI. */
export function speechBody(raw: string) {
  return raw
    .normalize('NFKC')
    .trim()
    .replace(/[\s,、。.!?]+$/u, '')
    .replace(
      /^(?:(?:你好小智|小智你好|小智|嗯+|呃+|那个|那就|麻烦一下|我刚才说|我说的是|我说|帮个忙)[,、\s]*){1,4}/u,
      '',
    )
    .replace(
      /^(?:可不可以|能不能|能否|可以|你可以|你能|请你|请|麻烦你|麻烦)?[,、\s]*(?:给我|帮忙|帮我|替我)?[,、\s]*/u,
      '',
    )
}
const bare =
  /^(?:(?:创建|新建|建|生成|做|设计|画|绘制|建模)(?:一下)?\s*(?:(?:一|两|二|1|2)?[个辆架台张只])?\s*(?:3\s*d|三维|三\s*d)?|改成|改为|换成|调整为)$/iu
export function partialCommand(raw: string) {
  return bare.test(speechBody(raw)) || drawingRequest(raw)?.kind === 'lead'
}
function unsafeOrChat(body: string) {
  return (
    !body ||
    /^(?:不(?:要|用|必|想|能|是)|别|请勿|如果|假如|假设|为什么|是否|怎么|你会|你能做什么|今天|你好|在吗|早上好|谢谢|再见|刚才说了什么|讲个|讲一个|听个|说个|讲故事|聊天|唱歌|开玩笑|继续讲|换个笑话|天气|允许|同意|确认|取消|停止|挂断|打开新会话|恢复会话)/u.test(
      body,
    ) ||
    /(?:能不能|可不可以|可以吗|是真的吗|怎么说|什么意思|好不好听|好看吗|是什么|怎么样|吗|么|呢)$/u.test(
      body,
    )
  )
}
export function forwardable(raw: string) {
  const c = callControl(raw)
  return c.kind === 'draft' && c.text.length <= 480 && !personalDisclosure(raw) && !partialCommand(raw)
}
export function currentTask(raw: string, hasTask: boolean, withTool = false) {
  if (!forwardable(raw) || discussionOrRefusal(raw)) return
  const body = speechBody(raw)
  const control = callControl(raw)
  if (hasTask && revisionRequest(raw)) return control.text
  const natural = linkedTask(raw, hasTask)
  if (natural) return natural
  // A device hint cannot supply the missing subject of a follow-up.
  if ((!hasTask && revisionIntent(raw) === 'edit') || unsafeOrChat(body)) return
  const direct = linkedTask(body, hasTask)
  if (direct) return direct
  if (
    /^(?:建一个|建一辆|建两个|建两辆|搭一个|做一台|建个|做一张|做一份|做一款|搞一个|来一个|来一辆).*(?:3\s*d|小车|汽车|模型|游戏|网站|程序|图片|海报|卡片|网页|应用)/iu.test(
      body,
    )
  )
    return body
  if (
    hasTask &&
    /^(?:其中|另外一|另一辆|一辆用|一辆是|车身|第二辆|第一辆|把它|变成|做成|做两|换为|换一下|调成|调整为|添加|底色|背景色|尺寸|去掉|再来一辆|轮子|车轮|改小|更大|加个|加一|加两|上面加|重新做|重做|继续上次|继续这个|接着做|用蓝色|用红色|用绿色|蓝色的|红色的)/u.test(
      body,
    )
  )
    return control.text
  // A genuine dsh_chat/steer is an additional routing signal. It can resolve
  // indirect phrasing, but cannot introduce text, approvals, or cancellations.
  if (
    withTool &&
    (/(?:电脑助手|当前会话|这个项目|工作区|项目文件|代码|目录|文档|插件|3\s*d|三维|小车|立体模型|网页|原型|游戏|建模|渲染|动画|程序|卡片)/iu.test(
      body,
    ) ||
      /^(?:我想要|我要|帮忙|试着|尝试|看一下|处理一下|让它|发给|写个|写一个|做一|列出|统计|搜索|查找|对比|排查|整理|检查|分析|实现|再试|演示|给这|翻译成)/u.test(
        body,
      ) ||
      (hasTask &&
        /^(?:它的|它要|两个|两辆|第二个|只留|蓝色|红色|绿色|一样|上个|刚才|继续|改|再|继续用|别用)/u.test(
          body,
        )))
  )
    return control.text
  return
}
