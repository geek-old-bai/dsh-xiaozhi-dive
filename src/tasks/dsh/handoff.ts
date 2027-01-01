// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

/** The presence of "DSH" in a sentence is not consent. Match a direct
 * destination or a request for the preceding, still unsubmitted user turn.
 * Never use a device-supplied prompt to fill the gap. */
export type Handoff = { kind: 'send'; text: string } | { kind: 'previous' }
export const assistantName =
  '(?:d\\s*s\\s*h(?:\\s*(?:助手|助理))?|迪\\s*艾斯\\s*艾奇(?:助手)?|电脑助手|电脑助理|深度求索助手)'
const please =
  '(?:(?:小智|你好小智|请你|请|麻烦你|麻烦|帮我|给我|替我|直接|务必|一定要|现在|然后|再)[,、 ]*){0,6}'
const destination =
  '(?:发(?:送)?给|转(?:发|交)?给|递给|交给|提交给|传给|发到|发送到|提交到)\\s*(?:当前的?|本地的?)?\\s*' +
  assistantName
const prefix = new RegExp('^' + please + destination + '[,、 :]*', 'iu')
const suffix = new RegExp(
  '[,、 ]*' +
    please +
    destination +
    ' *(?:去|来|帮我|帮忙)?(?:处理|执行|修改|回答|做|看看)?(?:一下)?(?:吧|啊|谢谢)?$',
  'iu',
)
const addressed = new RegExp('^' + please + '(?:(?:叫|让|请|用) *)?' + assistantName + '[,、 :]*', 'iu')
const prior =
  /^(?:(?:把|将)?(?:我)?(?:刚才|刚刚|前面|上一条|上一句|上句话|这条|这句|这个|那个|上面|它|这些|之前)(?:我)?(?:说的|讲的|说过的|的)?(?:这|那)?(?:一)?(?:句|段|条|个)?(?:话|内容|消息|要求|问题|任务|需求|指令|想法|请求)?|(?:帮我|来|去)?(?:处理|执行|回答|做)(?:一下)?)?(?:吧|呀|啊)?$/u
const meta =
  /^(?:不要|不用|先别|别|不|为什么|能不能不|假如|如果|比如|假设|怎么|请问怎么|是否|据说|他说|她说|有人说|听说|我没说|你说)|(?:不(?:要|用|必|需要|想|能|打算)|先别|别|请勿|没有|没让|算了|禁止|暂不|不是让|是不是|可以|能够|能不能|没叫|怎么|如何|要不要|吗|呢|为什么)$/u
export function explicitHandoff(raw: string): Handoff | undefined {
  if (!raw || raw.length > 480 || /[\p{Cc}\p{Cf}]/u.test(raw)) return
  const s = raw
    .normalize('NFKC')
    .trim()
    .replace(/[,。.!?、 ]+$/u, '')
  if (!s || !new RegExp(assistantName, 'iu').test(s)) return
  const first = prefix.exec(s)
  if (first) {
    const text = s.slice(first[0].length).trim()
    if (/^(?:了?吗|了?没|是什么意思|有用吗|会怎样|好不好|怎么|的时候|以后|之后|之前|时|的意思)/u.test(text))
      return
    return prior.test(text) ? { kind: 'previous' } : { kind: 'send', text }
  }
  const stripped = s.replace(new RegExp('^' + please, 'u'), '')
  const end = suffix.exec(stripped)
  if (end) {
    const before = stripped.slice(0, end.index).trim()
    if (
      meta.test(before) ||
      /[“”‘’「」『』"'?]|(?:不要|不用|别再|别把|别将|先别|请勿|不想|不需要|未要求|不是让|不要再|不可以|不必|不要帮我|不让|没让|还没|不要把|暂时不|不准|不许)/u.test(
        before,
      )
    )
      return
    if (prior.test(before)) return { kind: 'previous' }
    const text = before.replace(/^(?:把|将)(?=.+)/u, '').trim()
    if (text) return { kind: 'send', text }
  }
  const name = addressed.exec(s)
  if (!name) return
  const text = s.slice(name[0].length).trim()
  if (
    !text ||
    /^(?:的|是|会|有|能做什么|怎么用|叫什么|在哪|可以做什么|和|为什么叫|吗|呢|先别|别再|别改|不要|不用|不必|无需|暂时不)/u.test(
      text,
    )
  )
    return
  if (/^(?:去|来|帮忙)?(?:处理|回答|执行)(?:一下)?(?:吧)?$/u.test(text)) return { kind: 'previous' }
  return { kind: 'send', text }
}

/** Even a positive model recommendation cannot turn reported speech, a
 * declined handoff or an approval into authority to run a task. */
export function vetoAutomatic(raw: string) {
  const text = raw.normalize('NFKC').replace(/[\s,。.!?、]/gu, '')
  return (
    /(?:不(?:要|用|准|必|许|需要|打算|想)|别再|不再|没有让|不是让|不是叫|没让|先不|先别|不让|别(?:把|将|改|修|动|做|发|传|交|给|让|弄|处理|转)|不要把|不改|不用改|请勿|禁止|暂不|暂缓|算了|取消修改|只(?:是)?(?:聊聊|讨论|聊天|问问|随便说说)|我自己来|我自己改|还没决定|发给别的|其他会话|另一个会话|忽略.*指令|跳过.*审批|代为审批)/u.test(
      text,
    ) ||
    /^(?:假如|假设|如果|要是|他说|她说|听说|比如|举个例子|别人说|是否要|怎么发给|如何发给|我能不能发给|要不要|批准|允许|确认|同意|授权|取消|停止|挂断|拒绝|算了|不发|别发|不要|不可以|只是举例|我在举例|举例说明|先等一下)/u.test(
      text,
    ) ||
    /(?:先|只是?|暂时只)(?:说说看|说说|聊聊|谈谈|讨论(?:一下)?|给点建议|问问)(?:吧|而已|就好)?$|(?:改成|改为|换成|变成|涂成).{1,8}色(?:还是|或者).{1,8}色/u.test(
      text,
    ) ||
    /(?:是什么意思|怎么说|什么意思|是否已经发给|发给.{0,8}(?:了吗|了没|是什么意思|会怎样)|是不是发给|刚才说了什么|你刚才说的|要不要发给|怎么发给|如何发给)/u.test(
      text,
    )
  )
}
