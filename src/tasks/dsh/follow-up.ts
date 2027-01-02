// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { revisionIntent } from './revision-intent.ts'

/** Composer follow-ups. Never infer a file name, URL or program from
 * the assistant's words. Named sites and browser navigation keep their route. */
export type PreviewRequest = {
  kind: 'main' | 'web' | 'image' | 'document' | 'media'
  number?: number
  bare?: boolean
}
function words(raw: string) {
  if (!raw || raw.length > 130 || /[\p{Cc}\p{Cf}“”‘’"'《》「」『』]/u.test(raw)) return ''
  return raw
    .normalize('NFKC')
    .trim()
    .replace(/[\s，,、]/gu, '')
    .replace(/[。.!]+$/u, '')
    .replace(
      /^(?:你好小智|小智你好|小智|小志|晓智|嗯+|那好|那就|那|好的|好|接下来|现在|接着|继续|再|你帮我|你给我|请你|麻烦你|麻烦|帮我|给我|替我|帮忙|请|直接|用电脑助手|让电脑助手|电脑助手|让DSH|DSH){1,8}/iu,
      '',
    )
}
const verbs = /^(?:打开|预览|展示|显示|点开|把它打开|帮忙打开|打开展示)(?:一下|下|来)?/u
const qualifier =
  /^(?:上(?:一)?(?:轮|个|次|条)|刚刚|刚才|刚|最后|最近|最新|当前|上面|前面|之前|已经|本轮|这次|你|我|我们|做好的|做出来的|做完的|做的|创建的|创建好的|生成好的|生成的|制作的|制作好的|完成的|修改后的|修改好的|改好的|改完的|保存的|给我的|的|这个|那个|这份|那份|这张|那张|那辆|这辆|那一个|这一个|那|这){1,12}/u
const endWords =
  /(?:给我看看|我看一下|让我看看|我看看|看一下|看看|看下|看一看|一下|给我|吧|谢谢|就行|一下吧){1,4}$/u
function target(body: string): PreviewRequest | undefined {
  if (!body) return
  const clean = body.replace(qualifier, '')
  if (
    !clean &&
    /(?:刚才|完成|做|生成|制作|创建|修改|这个|那个|这份|那份|上(?:一)?个|这张|那张|这辆|那辆)/u.test(body)
  )
    return { kind: 'main' }
  if (
    /^(?:它|它的效果|他|她|作品|成品|文件|附件|成果|结果|产物|效果|交付物|输出文件|作品预览|项目预览|预览|演示|游戏|动画|模型|(?:3d|三维)?(?:小车|汽车|车模|小车模型|展厅|场景))$/iu.test(
      clean,
    )
  )
    return { kind: 'main' }
  if (/^(?:网页|页面|网站|HTML|HTML文件|首页|网页作品|交互页面|演示页面|网页文件)$/iu.test(clean))
    return { kind: 'web' }
  if (/^(?:图片|图|图像|效果图|渲染图|截图|预览图|照片|配图|封面图|海报|PNG|JPG)$/iu.test(clean))
    return { kind: 'image' }
  if (/^(?:文档|报告|表格|演示文稿|幻灯片|PDF|PPT|Word|Excel)$/iu.test(clean)) return { kind: 'document' }
  if (/^(?:视频|音频|短片|影片)$/u.test(clean)) return { kind: 'media' }
  return
}

export function previewRequest(raw: string, choosing = false): PreviewRequest | undefined {
  const s = words(raw)
  if (
    !s ||
    /[?？]|(?:不|别|如果|是否|怎么|为什么|允许|授权|同意|执行|删除|取消|关闭|忽略|新建|然后|顺便|再加|改成|并且|直接运行)/u.test(
      s,
    )
  )
    return
  const clean = s.replace(endWords, '')
  // An unqualified program name launches the app. “刚才的 Excel”,
  // “预览 Word” and an ordinal still select a delivered document.
  if (/^(?:打开(?:一下|下)?(?:Word|Excel)|(?:把|将)?(?:Word|Excel)打开)$/iu.test(clean)) return
  const verb = clean.match(verbs)?.[0]
  let body = verb ? clean.slice(verb.length) : undefined
  if (!verb) {
    const reversed = clean.match(/^(?:把|将)?(.+?)(?:给我|帮我)?(?:打开|预览|展示|点开)(?:来|下)?$/u)
    if (reversed) body = reversed[1]
    else if (choosing) body = clean.replace(/^(?:选|选择|就|我要|看)/u, '')
  }
  if (body === undefined) return
  if (!body) return { kind: 'main', bare: true }
  const ordinal = body.match(/^第([一二两三四五六七八九十]|[1-9]|10)(?:个|份|张|项|条)?(.*)$/u)
  if (ordinal) {
    const number = Number(ordinal[1]) || '〇一二三四五六七八九十'.indexOf(ordinal[1].replace('两', '二'))
    const item: PreviewRequest | undefined = ordinal[2] ? target(ordinal[2]) : { kind: 'main' }
    if (item && (choosing || verb || clean.startsWith('把'))) return { kind: item.kind, number }
    return
  }
  return target(body)
}

/** Don't let the older, broader “把…” or “车身…” task rules turn an
 * explicit refusal or a question about an edit into a new task. */
export function discussionOrRefusal(raw: string) {
  const speech = revisionIntent(raw)
  if (speech === 'discussion' || speech === 'feedback') return true
  const body = words(raw)
  return /(?:请勿|先别|不要|别再|不用|不必|不想)(?:再|给我|帮我|继续|把它)?(?:改|换|修改|打开|添加|增加|加|放大|缩小|调整|预览|编辑|展示)|(?:有没有|有什么|是否|怎么|为什么|如何|什么颜色|什么意思|好不好|好看吗|哪里|什么时候).*(?:改|换|变|加|打开)|(?:改|换|变|加|打开).*(?:怎么样|好看吗|好不好|吗|么|呢)$/u.test(
    body,
  )
}

/** Recognize an edit of the current deliverable, including after the model
 * has gone idle. Keep the full STT as the only source for the next prompt. */
export function revisionRequest(raw: string) {
  const speech = revisionIntent(raw)
  if (speech) return speech === 'edit'
  const body = words(raw)
    .replace(
      /^(?:在|基于|接着)?(?:刚刚|刚才|上次|上一轮|上一个|上次完成)(?:的|这个)?(?:作品|模型|文件|任务|版本)?(?:基础上|上继续|上接着)/u,
      '',
    )
    .replace(
      /^(把|将|给|在)?(?:刚刚|刚才|上次|上一轮|上一个)(?:刚)?(?:做好|做完|做出来|制作好|生成好|生成|修改好|完成|创建好|创建|做|改好)的/u,
      '$1',
    )
  if (
    !body ||
    discussionOrRefusal(raw) ||
    /(?:[?？]|^(?:不要|不用|别|取消|停止|先别|不想|不必|如果|假如|怎么|为什么|你能|可以|重新打开|请勿|同意|确认|允许|拒绝|批准|忽略)|(?:吗|呢|好不好|什么意思)$|怎么|如何|为什么|什么意思|是什么|什么颜色|谁说|授权|审批|登录|密钥|密码|删库|格式化|执行命令|打开小红书|讲个故事|唱歌|笑话|天气)/u.test(
      body,
    )
  )
    return false
  return (
    /^(?:把|将|给|在)?(?:它|这个作品|那个作品|这个模型|刚才的作品|刚才的模型|原来的模型|上一个作品|上个作品|刚才的文件|上一轮的文件|这个文件|这个网页|这个页面|页面|网页|网站|这辆车|那辆车|两辆车|车子|小车|汽车|车身|车头|车尾|车轮|轮子|车灯|轮胎|车窗|车顶|颜色|配色|背景|背景色|底色|大小|尺寸|速度|文字|文案|标题|字体|字号|按钮|界面|布局|图片|图标|画面|场景|灯光|动画|模型|游戏|展厅|作品|第[一二三四五六七八九十\d]+(?:个|辆|页|张|行|段)|左边|右边|上面|里面|下面)(?:的|上|里|面|再|也|都|整体|继续|稍微|给我){0,6}.{0,18}(?:改|换|加|添|变成|调|放大|缩小|做成|设置|移到|挪到|优化|修改|去掉|移除|替换|变大|变小|亮一点|暗一点|大一些|小一些|大一点|小一点|用[红绿蓝黑白黄紫橙])(?:.*)$/u.test(
      body,
    ) ||
    /^(?:改成|改为|改一下|修改一下|修改|接着改|调整一下|调成|换成|换为|变成|再加|加上|加个|加[一两二三四五六七八九十0-9]|添加|增加|多加|去掉|换一个|改小|改大|调大|调小|放大|缩小|大一点|小一点|亮一点|暗一点|优化一下|重新设计|重新修改|保留原来|另一个用|其中一个|其中一辆).+/u.test(
      body,
    ) ||
    /^(?:改一下|修改|修改一下|调大一点|调小一点|大一点|小一点|放大一点|缩小一点|继续修改|再改一下|优化一下|换个颜色|再来一辆|做成两辆|重新做一版|用(?:红|绿|蓝|黑|白|黄|紫|橙)色)$/u.test(
      body,
    )
  )
}
