// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { ControlBatch } from './control-program.ts'
import type { LocateTarget } from './window-photo.ts'
import type { WindowSight } from '../tasks/dsh/sight.ts'

// Unquoted speech is common. Do not let an apparent label swallow another
// instruction, negation, question, a credential or a choice of two actions.
function labelOf(raw: string) {
  const name = raw
    .trim()
    .replace(/^(?:「([^「」]+)」|“([^“”]+)”|"([^"]+)")$/u, (_, a, b, c) => a ?? b ?? c)
    .trim()
  if (
    !/^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,31}$/u.test(name) ||
    /(?:然后|接着|或者|还是|并且|点击|同时|再点|滚动|密码|账号|验证码|密钥|口令|授权|登录|令牌|私钥|支付码|\d{6}|\b(?:password|token|secret|then|and|or)\b)/iu.test(
      name,
    )
  )
    return
  return name
}

const browser = /^(?:Chrome|谷歌浏览器|Google Chrome|Edge|Microsoft Edge|Firefox|火狐浏览器|Safari)$/iu
const application =
  /^(?:画图|Microsoft Paint|Paint|记事本|Notepad|计算器|Calculator|文本编辑|TextEdit|访达|Finder|备忘录|Notes|VS Code|Visual Studio Code|微信|WeChat|飞书|钉钉|QQ|Krita|Photoshop|Blender)$/iu
// Only navigation, viewing and unambiguous everyday controls are eligible
// for a local plan. Other commands stay on the normal DSH planning path.
const quick =
  /^(?:下一页|上一页|首页|前一页|后一页|上一个|下一个|预览|帮助|目录|查找|搜索|查找下一个|查找上一个|放大|缩小|刷新|历史记录|侧边栏|工具栏|显示详情|查看详情|展开|折叠|更多|设置|搜索结果|返回顶部|Next(?: Page)?|Previous(?: Page)?|Home|Preview|Help|Find(?: Next| Previous)?|Search|Zoom (?:In|Out)|Refresh|History|Expand|Collapse|More|Settings|Show Details)$/iu
export function parseBatch(body: string): ControlBatch | undefined {
  const named =
    /^(?:在|用|使用)? *([\p{L}\p{N} ._+-]{1,40}?) *(?:(?:的)?窗口)?(?:里面|上|中|里)?[,、 ]*(?=(?:先)?(?:向|往|点击|点一下|点按|单击))/u.exec(
      body,
    )
  if (!named) return
  const app = named[1].trim()
  if (!browser.test(app) && !application.test(app)) return
  let tail = body.slice(named[0].length).replace(/^先/u, '')
  const moves: ControlBatch['moves'] = []
  while (browser.test(app)) {
    const scroll = /^(?:向|往)(上|下)(?:滚动|滚|滑动|滑|翻)(?:(一|二|两|三|1|2|3)(?:次|下|屏)|一下)?/u.exec(
      tail,
    )
    if (!scroll) break
    const count = /^[二两2]$/u.test(scroll[2]) ? 2 : /^[三3]$/u.test(scroll[2]) ? 3 : 1
    if (moves.length + count > 3) return
    for (let n = 0; n < count; n++) moves.push(scroll[1] === '下' ? 'down' : 'up')
    tail = tail.slice(scroll[0].length).trim()
    if (!tail) return { app, moves }
    const join = /^(?:[,、] *(?:然后|接着|再)?|然后|接着|再) */u.exec(tail)
    if (!join) return
    tail = tail.slice(join[0].length)
  }
  const press = /^(?:点击|点一下|点按|单击)(?:一下)? *(?:名为)? *(.+?)(?:的)?(按钮|链接)?$/u.exec(tail)
  if (!press) return
  const label = labelOf(press[1])
  if (
    !label ||
    (!quick.test(label) &&
      !(
        /^(计算器|calculator)$/iu.test(app) &&
        /^(?:[0-9]|[零一二三四五六七八九]|加|减|乘|除|等于|清除)$/u.test(label)
      ))
  )
    return
  const role = press[2] === '链接' ? 'link' : 'button'
  return { app, moves, press: { label, role } }
}

export const watching = (s: string) =>
  /^(?:(?:小智|请你|请|帮我|麻烦你|给我|现在)[, ]*){0,5}(?:持续观察|等一等)/u.test(
    s.normalize('NFKC').trim(),
  )
// This path reports positions, never commands or text discovered on screen.
export function locationQuery(text: string, target: WindowSight): LocateTarget[] | undefined {
  if (target.edit || target.title || text.length > 200) return
  const clean = text
    .normalize('NFKC')
    .trim()
    .replace(/[。.!? ]+$/u, '')
  const match =
    /^(?:(?:小智|请|请你|帮我|麻烦你|给我|现在)[, ]*){0,5}(看看|查看|检查|观察|持续观察|等一等|定位|找一下|找) *(?:在)? *([\p{L}\p{N} ._+-]{1,48}?)(?:的)?窗口 *(?:里面|里|中|内|上)?(?:的)?[, ]*(.+)$/u.exec(
      clean,
    )
  if (!match || match[2].trim().toLowerCase() !== target.app.toLowerCase()) return
  const suffix = /(?:分别)?(?:在什么位置|在哪个位置|在哪里|在哪儿|在哪|的位置|是否出现|出现了没|出现)$/u
  let tail = match[3].trim()
  if (
    !suffix.test(tail) &&
    !['定位', '找一下', '找'].includes(match[1]) &&
    !/^(?:有没有|是否有|查找|定位|找一下)/u.test(tail)
  )
    return
  tail = tail
    .replace(suffix, '')
    .replace(/^(?:有没有|是否有)/u, '')
    .trim()
  // “查找” can itself be the label of a Find button.
  if (!['定位', '找一下', '找'].includes(match[1]))
    tail = tail.replace(/^(?:查找|定位|找一下)(?!按钮|链接|$)/u, '').trim()
  const items: LocateTarget[] = []
  for (const part of tail.split(/(?:、|,|以及|和)/u)) {
    const m = /^(?:名为)?(.+?)(?:的)?(按钮|链接|文字|文本|搜索框|输入框)?$/u.exec(part.trim())
    if (!m || items.length >= 3) return
    const label = labelOf(m[1])
    if (!label) return
    const role =
      m[2] === '按钮'
        ? 'button'
        : m[2] === '链接'
          ? 'link'
          : m[2] === '搜索框' || m[2] === '输入框' || label === '搜索框'
            ? 'field'
            : 'text'
    items.push({ label: label === '搜索框' ? '搜索' : label, role })
  }
  return items.length && new Set(items.map((x) => x.label.toLowerCase())).size === items.length
    ? items
    : undefined
}
