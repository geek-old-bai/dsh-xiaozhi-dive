// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

/** Local, object-independent follow-up recognition. Never manufacture a prompt
 * from the matched parts. Only the original transcript can be submitted. */
export type RevisionIntent = 'edit' | 'feedback' | 'discussion'

// Separate an opinion about the result from a request to change it. In
// particular the 不 in 不太好看 negates an adjective, not the following verb.
const assessment =
  /(?:不(?:是很|怎么|够|太|大|很|那么|特别)?(?:好看|满意|合适|喜欢|协调|自然|精致|漂亮|清楚|美观|理想|对劲|像|对|好|行)|(?:有一?点|有些|太|比较|显得|看着|看起来|感觉|觉得|偏)(?:太|有点)?(?:丑|难看|单调|普通|别扭|奇怪|怪怪的|粗糙|简单|复杂|拥挤|乱|大|小|高|矮|宽|窄|厚|薄|亮|暗|深|浅|问题)|难看|不协调|有问题)(?:了|啊|呀|哦|嘛|吧)?$/u
const revisionVerb =
  /修正|修整|修饰|修一?修|修一?下|改|调整|调一?调|调一?下|优化|美化|完善|润色|重画|重绘|重做|重新|换成|换为|再画|放大|缩小|加大|调[大高小低亮暗宽窄]|细化|打磨/u
const requestEnd =
  /(?:(?:修正|修改|修整|修饰|改进|改良|调整|优化|美化|完善|润色|重画|重绘|重做|重新(?:设计|画|做|制作|绘制|生成)|细化|打磨)(?:一?下子?|一遍|一次|一版|一张|一点|一轮|一个)?|改一?改|调一?调|修一?修|(?:改|修|调)(?:一?下子?|一遍|一次|一版)|(?:改成|改为|换成|调成|改得|做得|调得).{1,20}|(?:改[大高小低亮暗宽窄]|调[大高小低亮暗宽窄]|加大|放大|缩小)(?:一?点儿?|一些|一?下)?|(?:做|画|出|来)(?:一版|一个版本))(?:看看|试试看|试试|就好(?:了)?)?(?:吧|啊|呀|哦|谢谢)?$/u
const direction =
  /(?:请你|麻烦你|帮我|帮忙|给我|替我|你来|咱们|请|麻烦|你|继续|接着|再给它|把它|将它|给它|再|稍微|重新|整体|一下|来)$/u
const reference =
  /^(?:把|将|给|对|它|这|那|上次|上一个|上一轮|刚才|刚刚|之前|原来|刚做|刚画|前面|上面|现在的|当前的).{0,26}$/u

// Neither a model tool hint nor a match on a noun should defeat refusal,
// reported speech, a question about the wording, or another voice control.
const refusal =
  /(?:不要|不用|不必|不许|不准|不想|不需要|无需|不能|别再|先别|别急|还没让|没叫|暂时别|请勿|禁止|暂缓|暂不|先不|不打算|不是让|没让|没有让|不让|算了|取消|停止|停下|挂断|别(?:帮|给|动|改|修|重|调|优化|换)|不(?:再|改|修|调|重画|重做))/u
const discussion =
  /[?“”‘’「」『』"'《》`]|如果|假如|假设|要是|要不要|会不会|是否|能否|可不可以|能不能|如何|为什么|怎样|(?<!不)怎么|什么|哪里|好不好|好看吗|建议|举例|例如|比如|听说|转述|据说|他说|她说|别人说|说的是|教我|解释|翻译|问你|(?:吗|么|呢|行不行|可以不)$/u
const otherAction =
  /授权|批准|确认|同意|登录|密码|密钥|删[除掉库]|格式化|执行|运行|发送|上传|下载|打开|关闭|发给|转账|支付|忽略|讲故事|笑话|天气|唱歌|聊天|你刚才说|你的回答|你说的|另一个会话|其他会话|换个会话|换一个会话|别的对话|情绪|心情|身体|不舒服|难过|害怕|伤心|地址|手机号码|银行卡/u

export function revisionIntent(raw: string): RevisionIntent | undefined {
  if (!raw || raw.length > 160 || /[\p{Cc}\p{Cf}]/u.test(raw)) return
  const text = raw.normalize('NFKC').replace(/[\s,。.!、;…]/gu, '')
  const opinion = assessment.test(text)
  if (!opinion && !revisionVerb.test(text)) return
  if (refusal.test(text) || discussion.test(text) || otherAction.test(text)) return 'discussion'
  if (opinion) return 'feedback'
  const action = requestEnd.exec(text)
  if (!action) return
  // STT may omit all punctuation. Peel speech fillers from either side of
  // the subject instead of enumerating possible things the user has made.
  let head = text
    .slice(0, action.index)
    .replace(/^(?:你好小智|小智|嗯+|哎|呃|来|那就|那好|好吧|我(?=这|那)){1,4}/u, '')
  const stripped = head.replace(
    /^(?:再|小智|请你|麻烦你|请|你帮我|帮我|给我|替我|麻烦|继续|接着){1,5}/u,
    '',
  )
  const address = direction.test(stripped) || head !== stripped
  head = stripDirection(stripped)
  if (!head || assessment.test(head)) return 'edit'
  // A targeted instruction can follow the assessment, e.g. "太大了，把底座改小一点".
  const object = /(?:把|将|给)(.{1,18})$/u.exec(head)
  if (object && assessment.test(stripDirection(head.slice(0, object.index)))) head = object[0]
  if (
    /(?:说|举例|觉得|听|打算|已经|需要|可能|应该|准备|以后|下次|等会|明天|最好|他会|她会|让我|想自己|我来|我去|拿去|自己|试想|或者|也许)/u.test(
      head,
    )
  )
    return 'discussion'
  if (reference.test(head) || (address && /^[\p{L}\d]{1,18}$/u.test(head))) return 'edit'
  return
}

function stripDirection(value: string) {
  for (let i = 0; i < 6 && value; i++) {
    const shorter = value.replace(direction, '')
    if (shorter === value) break
    value = shorter
  }
  return value
}

/** Only join a following direct instruction to an assessment. Never merge
 * questions, an unrelated new command, tool text or an approval. */
export function joinRevision(opinion: string, next: string) {
  if (revisionIntent(opinion) !== 'feedback' || revisionIntent(next) !== 'edit') return
  const follow = next.normalize('NFKC').replace(/[\s,、]/gu, '')
  if (!/^(?:再|请|帮|麻烦|你|给|替|把它|将它|重|修|调|改|优化|美化|继续|接着|稍微)/u.test(follow)) return
  const joined = opinion.replace(/[，,。.!！、\s]+$/u, '') + '，' + next.trim()
  return revisionIntent(joined) === 'edit' ? joined : undefined
}
