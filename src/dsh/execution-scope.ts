// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { assistantName, vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { sensitive } from '../tasks/dsh/summary.ts'
import { desktopIntent, requestBody } from './desktop-intent.ts'
import { assistantCalculation } from './app-context.ts'
import { desktopRequest } from './desktop-request.ts'

// A computer reference is evidence for classification, never permission to
// execute. Keep the original transcript intact for the normal DSH checks.
type Scope = 'assistant' | 'computer' | 'review'
const computer = /(?:电脑|计算机|桌面|本机|Mac(?:Book)?|Windows)/iu
const refusal =
  /(?:不(?:要|需要|想|用|必|许|准|可以|再|(?=使用|操作|打开|转交|交给|发给))|别|禁止|请勿|没有让|没让|不是让)(?:再|直接|帮我|给我|去|你)?/u
const declines = new RegExp(
  refusal.source +
    '(?:使用|用|拿|在|通过|打开|开|启动|操作|让|交给|转交给?|发给|发送给|转给|告诉|给|叫|调用|动)?(?:我的?|这台|当前的?|本地的?)?(?:' +
    computer.source +
    '|' +
    assistantName +
    ')',
  'iu',
)
// Check the complete transcript before any explicit handoff or shortcut.
// A model or a subsequent unsolicited tool call cannot override a refusal.
export function declinesComputer(raw: string) {
  const text = raw.normalize('NFKC').replace(/\s/gu, '')
  return (
    declines.test(text) ||
    /(?:别|不要|不许|禁止|请勿)(?:再)?(?:把|将)[^,。]{1,60}(?:发|转|交)给(?:电脑|DSH)/iu.test(text) ||
    /\b(?:do not|don't|never)\s+(?:use|open|send to|forward to)\s+(?:my |the )?(?:computer|desktop|DSH)\b/iu.test(
      raw,
    )
  )
}
const program =
  /(?:浏览器|网页|网站|客户端|软件|应用|播放器|音乐平台|网易云(?:音乐)?|QQ音乐|酷狗(?:音乐)?|酷我(?:音乐)?|汽水音乐|微信|飞书|钉钉|记事本|备忘录|计算器|百度|谷歌|小红书|哔哩哔哩|B站|Excel|Word|PPT|PowerPoint|Chrome|Safari|Edge|Firefox|Photoshop|Spotify|AppleMusic|YouTube|App)/iu
const local =
  /(?:本地(?:的)?(?:磁盘|图片|视频|音乐|照片|音频|文档|数据|项目)|磁盘|硬盘|文件|目录|剪贴板|回收站|系统设置|系统音量|屏幕亮度|工作区|仓库|终端|进程|项目代码)/u
const work =
  /(?:屏幕|窗口|页面|工程|项目|代码|源码|程序|脚本|插件|日志|文档|表格|幻灯片|演示文稿|PDF|建模|渲染|导出|编译|打包|截图|录屏|截屏|截个图|解压|重命名|粘贴|打印)|(?:设计|创建|生成|制作|做|开发|写|改).*(?:图|海报|模型|游戏|卡片|动画|原型|3d|小车|视频|报告)/iu
const action =
  /^(?:放(?=歌|音乐|首|一首|点)|点播|点(?=首|一首)|播|听|查|搜|找|导航|发起|安排|开(?=会|个会|一下)|翻译|计算|整理|统计|设置|设个|新建|创建|写|记下|记录|输入|编辑|修改|打开|启动|运行|保存|导出|下载|打印|截图|截屏|录屏|调节|调整|调大|调小|调高|调低|把|将|发送|发一|发个|发(?=消息|信息|条)|给.{1,12}发(?=消息|信息|条|一条)|添加|查看|看一下|看看|检查|清理|清空|列出|读取|读一下|总结|生成|制作|做一|做个).+/u
const standalone = /^(?:锁屏|锁定电脑|显示桌面)(?:一下|吧|呗)?$/u
// These common voice requests can skip the model entirely. Unknown requests
// still need independent computer evidence to start a new DSH task.
const everyday =
  /^(?:(?:我想要?|我要|再|继续|先|现在|随便|随机|直接|你自己|你)?(?:播放|播一|放一?首|放点|放个|放歌|点播|听|唱|来一首|换一首|换首|下一首|上一首|跳过这首|暂停播放|讲个|讲一个|讲一段|说个|说一个|陪我|翻译|算一下|算算|计算一下|提醒我|叫我|定时|计时|倒计时|报时|告诉我|解释一下|介绍一下|推荐|背诵|朗诵|写首|写一首)|play|sing|tellme|translate|remindme|set(?:an?)?(?:alarm|timer))|天气|气温|几点了|闹钟|提醒|计时器|汇率|笑话|故事|音量|语速|空调|灯光|灯泡|窗帘|风扇|电视|灯[吧呀啊]?$/iu

// Match the means of doing something, not a product mentioned in a title,
// a translation, or a discussion. A compound request stays with the model.
const channel =
  /^(?:我想让你|我想|请你|请)?(?:先|直接)?(?:用|使用|通过|在|去|让|操作|打开|启动|进入|访问)(?:一下)?(?:我的?|这台)?/u
const destination = new RegExp(
  '^(?:' +
    computer.source +
    '|' +
    program.source +
    '|(?!AI$|GPT$|VR$|AR$|DJ$|PDF$|MP3$)[a-z][a-z0-9.+-]{1,24}|[\\p{L}\\d]{1,20}(?:软件|应用|客户端|App|网页版|浏览器|播放器|地图|编辑器|工作台|会议|邮箱|网盘|笔记|日历|聊天工具))$',
  'iu',
)
const mediaAction =
  /^(?:剪辑|剪切|裁剪|抠图|修图|调色|调亮|调暗|渲染|加字幕|压缩|(?:给|为|把|将).{1,20}(?:加字幕|配音|调亮|调暗|剪辑|裁剪|去背景))/u
const method =
  /(?:语言|英语|英文|中文|普通话|方言|AI|人工智能|手机|平板|语气|方式|方法|声音|风格|文字|这个词|这句话|自己|小智)/iu
const declineMethod = new RegExp(
  refusal.source + '(?:使用|用|在|通过|让|操作|开|启动|播放|访问|转交|发送给|交给)',
  'u',
)
const excludedApp = /^(?:先)?(?:别|不要|不用|不需要|请勿)(?:使用|用|打开|开|启动|通过)?([^,、。]{1,26})$/u
function operationClause(body: string) {
  const clauses = body.split(/[,、。]/u)
  if (clauses.length === 2) {
    for (const i of [0, 1]) {
      const excluded = excludedApp.exec(clauses[i])?.[1]
      if (!excluded || !destination.test(excluded)) continue
      const positive = requestBody(clauses[1 - i], true)
      if (positive.includes(excluded)) return
      if (directedOperation(positive) || desktopIntent(positive)?.kind === 'open') return positive
      return
    }
  }
  if (declineMethod.test(body) || /不用(?:浏览器|网页|软件|应用)/u.test(body)) return
  return body
}
const localOutput =
  /(?:保存到?|存到|写入|导出到?|复制到|粘贴到|下载到|放到)(?:我的?|这台)?(?:桌面|电脑|本机|本地|剪贴板|.{0,12}(?:磁盘|硬盘|目录|文件夹))/u
function localOperation(body: string) {
  if (localOutput.test(body) || standalone.test(body)) return true
  if (!action.test(body)) return false
  return (
    local.test(body) ||
    /(?:电脑|本机|Mac|系统|屏幕)(?:上|里)?的?(?:还剩多少|剩余)?(?:音量|亮度|声音|设置|窗口|屏幕|应用|软件|图片|照片|视频|音乐|文档|配置|内存|空间|电量?)|桌面(?:上|图标|的)|^(?:整理|清空|显示)桌面$/iu.test(
      body,
    )
  )
}
function directedOperation(body: string) {
  const suffix = /^(.+?)[,、](?:使用|用|通过|在)(.+?)(?:上|里|来播|播放|就行|吧)?$/u.exec(body)
  if (suffix && action.test(suffix[1]) && destination.test(suffix[2])) return true
  const lead = channel.exec(body)
  if (!lead) return false
  const rest = body.slice(lead[0].length)
  for (let i = 1; i <= Math.min(rest.length, 32); i++) {
    const name = rest.slice(0, i)
    if (/[,、。]/u.test(name)) break
    const tail = rest.slice(i)
    const request = tail.replace(/^(?:上面?|里面?|中)?[,、]?(?:然后|再|来|去)?(?:帮我|给我)?/u, '')
    const media = mediaAction.test(request)
    const playback =
      /^(?:关闭|关掉|暂停|继续播放)(?:这首|这个|当前的?|正在播放的)?(?:歌|歌曲|音乐|视频|音频)(?:吧|一下)?$/u.test(
        request,
      )
    if (!action.test(request) && !standalone.test(request) && !media && !playback) continue
    if (destination.test(name) && !/手机|平板/u.test(name)) return true
    // Unknown application names need additional evidence, e.g. an in-app
    // location or a software-specific operation. A language is not an app.
    if (
      /^[\p{Script=Han}\da-z]{2,16}$/iu.test(name) &&
      !method.test(name) &&
      (media ||
        (/^(?:里|中|上面)/u.test(tail) &&
          /^(?:新建|创建|保存|导出|下载|编辑|修改|添加|发送|输入|记录)/u.test(request)))
    )
      return true
  }
  return false
}

export function executionScope(raw: string): Scope | undefined {
  if (!raw || raw.length > 480) return
  if (declinesComputer(raw)) return 'assistant'
  if (desktopRequest(raw)?.kind === 'application') return 'computer'
  if (assistantCalculation(requestBody(raw, true))) return 'assistant'
  const normalized = raw.normalize('NFKC').replace(/《[^》]*》|“[^”]*”|「[^」]*」|"[^"]*"/gu, '引用')
  const whole = requestBody(normalized, true).replace(/\s/gu, '')
  // A scoped exclusion is only actionable with a complete positive alternative.
  // Keep the entire original utterance for the DSH request and privacy checks.
  const body = operationClause(whole)
  if (!body || /^(?:用|在|使用|通过)(?:我的?)?(?:手机|平板)/u.test(body)) return 'assistant'
  const machine = computer.test(body) || local.test(body)
  const named = program.test(body)
  const directed = body !== whole || directedOperation(body)
  const output = localOutput.test(body)
  if (
    /^(?:你能|你会|怎么|怎样|如何|为什么|我想知道|只想知道|我只想知道|如果|假如|比如|他说|她说)|用什么软件|用哪个|是什么意思$|行不行$/u.test(
      body,
    ) &&
    (machine || named || directed)
  )
    return 'assistant'
  if (!directed && /提醒我|提醒一下我|叫我记得|记得提醒/u.test(body)) return 'assistant'
  if (
    !directed &&
    !output &&
    (/^(?:推荐|讲个|讲一个|给我推荐|用AI写|用人工智能写)/iu.test(body) ||
      /(?:这|那)(?:[一二三四五六七八九十\d]+个字|个词|句话|段话|个字)/u.test(body) ||
      /^(?:把|将)?引用.*(?:翻译|译成|怎么说|什么意思)/u.test(body))
  )
    return 'assistant'
  // A computer can be the subject of a question rather than its destination.
  // "查查电脑是谁发明的" and "用浏览器查查电脑是谁发明的" have different owners.
  if (
    (machine || named) &&
    !directed &&
    !output &&
    !/当前任务|这个任务|上一轮|刚才|这次|刚刚|这个项目/u.test(body) &&
    (/是什么|是谁|什么时候发明|哪年发明|的原理|的历史|的区别|怎么|如何|要注意什么|怎么样|多少钱|价格|怎么选|怎么买|值得买|(?:买|选购).{0,8}(?:电脑|Mac)|行不行|的故事|关于.+(?:故事|歌曲|笑话|新闻|诗)/iu.test(
      body,
    ) ||
      (!local.test(body) &&
        /^(?:介绍|解释|推荐|讲讲|说说|翻译)|翻译成|译成|^(?:播放|放一?首).*(?:关于|有关)/u.test(body)))
  )
    return 'assistant'
  if (
    (directed || localOperation(body)) &&
    raw.length <= 100 &&
    !vetoAutomatic(body === whole ? raw : body) &&
    !/[“”"'‘’「」『』]/u.test(raw) &&
    !sensitive(raw.replace(/请(?:你)?(?=打开|访问)/u, '').replaceAll('文件夹', '文件')) &&
    !/[?]|[,、。].*[,、。]|别|不必|不许|怎么|如何|为什么|什么软件|哪个|是不是|能否|是否|还是|或者|如果|假如|已经|据说|他说|她说|我说|举例|授权|允许|审批|确认|取消|停止|算了|可以吗|[吗呢]$/u.test(
      body,
    )
  )
    return 'computer'
  if (directed || machine || named || work.test(body)) return 'review'
  if (everyday.test(body)) return 'assistant'
  if (
    /^(?:用|使用|通过|在)[\p{Script=Han}a-z\d]{2,16}(?:播放|查找|查一下|搜索|编辑|打开|修改|添加|创建|发送|整理|记录|导航|画|写|做)/iu.test(
      body,
    ) &&
    !method.test(body)
  )
    return 'review'
  if (/^(?:打开|启动|切换到|访问|点击|进入|安装|卸载)/u.test(body)) return 'review'
}
