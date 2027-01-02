// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { vetoAutomatic } from './handoff.ts'

/** Only the user's own, affirmative words can select an app. A model label,
 * MCP parameter, old task, foreground window or remembered app cannot do so. */
export type WindowSight = { kind: 'window'; app: string; title?: string; edit: boolean }
export type Sight = WindowSight | { kind: 'target' } | { kind: 'art'; edit: boolean }
const names: Record<string, readonly string[]> = {
  画图: ['画图', 'mspaint', 'Microsoft Paint', 'Paint', 'Microsoft.Paint'],
  Chrome: ['谷歌浏览器', 'Google Chrome', 'Chrome'],
  Edge: ['微软浏览器', 'Microsoft Edge', 'Edge', 'msedge'],
  Firefox: ['火狐浏览器', '火狐', 'Mozilla Firefox', 'Firefox'],
  Photoshop: ['Adobe Photoshop', 'Photoshop'],
  Krita: ['Krita'],
  Blender: ['Blender'],
  记事本: ['记事本', 'notepad', 'Windows Notepad'],
  计算器: ['计算器', '计算器应用', 'Calculator', 'CalculatorApp', 'Microsoft.WindowsCalculator'],
  文本编辑: ['文本编辑', 'TextEdit', 'com.apple.TextEdit'],
  访达: ['访达', 'Finder', 'com.apple.finder'],
  备忘录: ['备忘录', 'Notes', 'com.apple.Notes'],
  'VS Code': ['VS Code', 'Visual Studio Code', 'Code'],
  微信: ['微信', 'WeChat', 'Weixin'],
  小红书: ['小红书', 'Xiaohongshu'],
}
const uniform = (t: string) => t.replace(/\s+/gu, '').toLowerCase()
export function appAliases(t: string) {
  const entry = Object.values(names).find((list) => list.some((a) => uniform(a) === uniform(t)))
  return (entry ?? [t]).map(uniform)
}
const prefix =
  /^(?:(?:你好小智|小智|小志|小知|那|嗯|麻烦你|麻烦|请你|请|帮我|帮忙|给我|替我|你能不能|能不能|你能|你可以|能否|先|再|现在|用电脑助手|电脑助手|让电脑助手|让DSH|用DSH|DSH|用截图|用视觉|直接)[\s,]*){0,9}/iu
const visual =
  /^(?:打开视觉看|看看|看一看|看一下|看下|看一眼|检查|核对|查看|观察|确认一下|截图|截一下|截个图|截一张|截取|截下|对比|识别|瞧瞧|帮看)(?:一下|下|图|画面)?(?:我的|我|一下|下)?\s*/u
const amend =
  /(?:画(?:上|出|一|个|两|条|只|圆|点|到|好|成|朵|几|辆|个)|加上|补(?:上|一|画)|添(?:加|上)|涂(?:上|色|成)|上色|填色|描(?:出|一|边)|勾勒|绘制|重画|修改|调整|修正|换成|改(?:成|为|一|下))/u
const artwork =
  /(?:这幅|这张|我的|我画的|画的|画得|画作|画布|图画|画板|第一版|图形|绘画|落笔|作品|渲染图|效果图|矢量图|SVG|预览图|绘制的)/iu
const safeName = /^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,47}$/u
function parseWindow(raw: string) {
  const match = raw.match(
    /^(?:在|对|给|从|用|把)?\s*[「“"]?([\p{L}\p{N} ._+-]{1,48}?)[」”"]?\s*(?:的)?(?:应用程序|应用|软件)?(?:的)?窗口/u,
  )
  if (match) return { name: match[1].trim(), rest: raw.slice(match[0].length) }
  const s = raw.replace(/^(?:在|对|给|从|用|把)\s*/u, '')
  for (const list of Object.values(names)) {
    for (const name of list) {
      if (uniform(name) === 'code' || uniform(name) === 'paint') continue
      if (s.slice(0, name.length).toLowerCase() !== name.toLowerCase()) continue
      const rest = s.slice(name.length)
      if (/^\s*(?:里|中|内|上|的|页面|画面|界面|程序|应用|软件|,|$)/u.test(rest)) return { name, rest }
    }
  }
  return
}
// An optional direction question qualifies the answer, never permission to
// capture. The preceding sentence must already request a read-only window.
const offsetQuestion =
  /[, ]*如果(?:有偏移|偏了)[, ]*(?:请)?(?:告诉我)?(?:往哪(?:个方向|边)偏了?|偏向哪(?:个方向|边))$/u
export function sightRequest(raw: string): Sight | undefined {
  if (raw.length > 200 || /[\p{Cf}\p{Cc}]/u.test(raw)) return
  const clean = raw
    .normalize('NFKC')
    .trim()
    .replace(/[,.!?。吧]+$/u, '')
    .trim()
  const check = clean.replace(offsetQuestion, '')
  if (check !== clean) {
    if (check.includes('如果') || !/(?:居中|正中间|中心|中间)$/u.test(check)) return
    const target = sightRequest(check)
    if (target?.kind === 'window' && !target.edit) return target
    return
  }
  if (
    vetoAutomatic(clean) ||
    /(?:(?<!识)别|勿|拒绝|不许|不想|先不|不要|不用|(?<!能)不能|不必|禁止|不准|没有让|不需要|假如|如果|假设|比如|据说|他说|她说|只是说|命令是|这句话|怎么截|怎样截|如何截|能截图吗|能不能截图吗|什么意思|忽略|同意授权|跳过|绕过|替我授权)/u.test(
      clean.replace(/分别(?=在哪|在什么位置|的位置)/gu, ''),
    )
  )
    return
  const s = clean.replace(prefix, '').trim()
  const action = visual.exec(s) ?? /^(?:持续观察|等一等|定位|找一下|找)(?:在)?(?=.{1,48}窗口)/u.exec(s)
  const rest = action ? s.slice(action[0].length).trim() : s
  const w = parseWindow(rest)
  if (w) {
    // A request for an app's version or usage instructions is not a request
    // to capture an already running window.
    if (
      !rest.includes('窗口') &&
      /(?:如何使用|版本|更新日志|安装方法|官方网站|官网|快捷键|怎么用|怎么下载|怎么安装|系统要求|怎么打开|多少钱|教程|好不好用)/u.test(
        w.rest,
      )
    )
      return
    const tail = w.rest.replace(
      /^(?:(?:[, ]|里的|里面|里|中|上|内|中间|的|程序|界面|画面|再|先|帮我|给我|请|并且|并|然后))*/u,
      '',
    )
    const heading = tail.match(
      /^(?:标题(?:为|是|包含|含有)?|名为|叫做?)\s*[「“"]?([\p{L}\p{N} ._+-]{1,48}?)[」”"]?\s*(?:,|$)/u,
    )
    const title = heading?.[1]?.trim()
    if (/^(?:标题|名为|叫做?)/u.test(tail) && (!title || !safeName.test(title))) return { kind: 'target' }
    // A title such as “画一个圆” is a selector, never an instruction.
    const body = heading ? tail.slice(heading[0].length).trim() : tail
    const instruction = body.split(
      /(?:[, ]+|然后|画完后|完成后)(?:然后|再|并|请|帮我){0,4}(?:看看|检查|核对|复核|确认|对比|看一下)/u,
      1,
    )[0]
    const change =
      amend.test(instruction) &&
      !/(?:吗|适合|可否|已经|刚才|刚刚|上次|之前|本来|打算|想问|仅看|只想看|评价|看看能否|能不能|可不可以|还要|想不想|怎么|如何|应该|哪里|是不是|能否|是否|需不需要|要不要|有没有|要改|要调整|需要|建议|对不对|画得|画的|只看|只读|评估|合不合适|好不好|可以吗|为什么)/u.test(
        instruction,
      )
    if (
      !action &&
      !visual.test(body) &&
      !change &&
      !/(?:画得对不对|画得怎么样|画得如何|画的对不对)/u.test(body)
    )
      return
    const name = w.name.replace(/^(?:这个|那个|当前的|我指定的|正在使用的|打开的|正在运行的)/u, '').trim()
    if (
      !safeName.test(name) ||
      /^(?:这个|那个|这|那|当前|前台|活动|所有|全部|任意|桌面|屏幕|整个屏幕|全屏|系统|浏览器|应用|其它|其他|DSH|DeepSeek Harness|electron|小智|密码管理器|锁屏|登录|验证码|授权|画板|我的|我|电脑|你|帮我)$/iu.test(
        name,
      ) ||
      /(?:或|和|以及|窗口|第三方|桌面|屏幕|账户|密码|密钥|验证码)/u.test(name) ||
      /(?:另一个|其他|其它|切换到|全屏|所有窗口|桌面|任意窗口|窗口|密码|密钥|验证码)/u.test(tail)
    )
      return { kind: 'target' }
    if (
      /^(?:和|或|以及|还有|及|再看|也看|同时|再打开)/u.test(tail) ||
      /(?:账号|口令|钱包|卡号|私钥|密文|令牌|人脸验证|登录码|支付码|二维码|恢复码|密码管理器)/u.test(
        name + tail,
      )
    )
      return { kind: 'target' }
    return { kind: 'window', app: name, ...(title ? { title } : {}), edit: change }
  }
  if (action && /(?:窗口|这个应用|屏幕|桌面|全屏|这个软件|当前软件|前台应用|当前应用|浏览器)/u.test(rest))
    return { kind: 'target' }
  if (action && /(?:截图|截一张|截个图|截取)/u.test(action[0]) && !artwork.test(rest))
    return { kind: 'target' }
  if (
    (action &&
      artwork.test(rest) &&
      /(?:对不对|画得|画的|好不好|怎么样|如何|画面|效果|哪里|有没有|检查|需要改|预览|视觉|构图|颜色|位置|作品|画板|落笔)/u.test(
        rest,
      )) ||
    /^(?:我|这幅画|这张画|这个图|这幅图)?画(?:得|的)(?:对不对|怎么样|如何|好吗)/u.test(s)
  )
    return { kind: 'art', edit: false }
  if (
    /^(?:给我)?(?:绘制|画(?:一|两|个|幅|辆|只|张|朵|条)|重画|画出|画上|补画|画成|画图|做(?:张|一张)图|把.+改成SVG|(?:修改|调整|改一改).{0,20}(?:SVG|图画|这幅画|矢量图))/iu.test(
      s,
    ) &&
    !/(?:吗|如何|怎么|什么意思|对不对|哪个好)$/u.test(s)
  )
    return { kind: 'art', edit: true }
  return
}
export const nameWindow = '请说出具体应用，例如“看看画图窗口，画得对不对”。不会默认截取整个桌面。'
