// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { previewRequest } from '../tasks/dsh/follow-up.ts'
import { revisionIntent } from '../tasks/dsh/revision-intent.ts'
import { vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { sensitive, spokenSummary } from '../tasks/dsh/summary.ts'
import { sightRequest } from '../tasks/dsh/sight.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import type { EventEntry } from './api.ts'
import { lastTurn } from './last-turn.ts'
import { promptFacts } from './retry-context.ts'
import { deliveredFile, productsForTurn, renderedPair, type ProductTurn } from './work-preview.ts'

export type PicturePin = { end: number; latest: number; number: number }
export type PictureWork = Pick<ProductTurn, 'files' | 'input' | 'end'> & {
  latest: number
  description?: string
}
export type PictureEdit =
  | { kind: 'edit'; work: PictureWork; pin?: PicturePin }
  | { kind: 'choose'; work: PictureWork }
  | { kind: 'mismatch'; work: PictureWork }

export type SelectedPicture = Extract<PictureEdit, { kind: 'edit' }>

// Visible prose is used only for local matching. Discard references to a
// delivered image, then apply the ordinary whole-excerpt filter. Neither the
// original answer nor this cleaned text is a spoken result.
function description(text: string, files: ProductTurn['files']) {
  if (text.length > 3200) return
  const names = files.map((f) => f.name.toLowerCase())
  const lines = text.split(/\r?\n/u).filter((line) => {
    const lower = line.toLowerCase()
    return !names.some((name) => lower.includes(name))
  })
  return spokenSummary(lines.join('\n'))
}

// A delivered file's caption can still identify the subject when all visible
// prose is a link or the previous turn ended with a fixed visual verdict.
// Keep captions local, bounded and subject to the ordinary privacy filter.
function caption(entries: readonly EventEntry[], work: ProductTurn, at: number) {
  const file =
    work.files.length === 1
      ? work.files[0]
      : renderedPair(work.files.map((f) => f.path))
        ? work.files.find((f) => !/\.svg$/iu.test(f.path))
        : undefined
  if (!file) return
  for (let i = at + 1; i < entries.length; i++) {
    const row = entries[i],
      { seq, type, data } = row.event
    if (row.type !== 'event') continue
    if (seq >= work.end) break
    if (type !== 'deliverables/presented' || !isRecord(data) || !Array.isArray(data.files)) continue
    for (const item of data.files) {
      if (
        isRecord(item) &&
        typeof item.description === 'string' &&
        deliveredFile(item.path)?.path === file.path
      )
        return spokenSummary(item.description)
    }
  }
  return
}
export function pictureWork(entries: readonly EventEntry[]): PictureWork | undefined {
  const work = productsForTurn(entries)
  if (
    work.state !== 'complete' ||
    work.incomplete ||
    !work.files.length ||
    work.files.some((f) => f.kind !== 'image')
  )
    return
  const at = entries.findLastIndex((row) => row.type === 'event' && row.event.seq === work.input)
  const facts = promptFacts(entries, at, true)
  if (!facts || facts.privatePrompt || facts.history) return
  const last = lastTurn(entries, true)
  if (last.outcome !== 'complete' || last.end === undefined || last.privatePrompt) return
  const original =
    work.end === last.end
      ? last
      : lastTurn(
          entries.slice(
            0,
            entries.findLastIndex((row) => row.type === 'event' && row.event.seq === work.end) + 1,
          ),
          true,
        )
  if (original.outcome !== 'complete' || original.privatePrompt || original.end !== work.end) return
  return {
    files: work.files,
    input: work.input,
    end: work.end,
    latest: last.end,
    description:
      [description(original.text ?? '', work.files), caption(entries, work, at)]
        .filter(Boolean)
        .join('。') || undefined,
  }
}

// This closed vocabulary is a hint, never an inventory of permitted objects.
// Objects outside it can still match the user's words against local prose.
const topics: [string, RegExp][] = [
  ['苹果', /苹果(?!电脑|手机|浏览器|公司|系统)/u],
  ['杯子', /杯[子身口底把柄盖壁沿垫]|[水茶瓷纸酒咖啡马克玻璃]杯/u],
  ['汽车', /小车|汽车|车[子轮灯窗门身顶头尾]/u],
  ['房子', /房子|小屋|房屋|屋顶/u],
  ['花朵', /花朵|花瓣|鲜花|向日葵/u],
  ['小熊', /小熊|熊宝宝|玩具熊|泰迪熊|熊仔/u],
  ['小猫', /小猫|猫咪|猫[头耳尾]/u],
  ['小狗', /小狗|狗狗|狗[头耳尾]/u],
  ['机器人', /机器人/u],
]
const subjects = (value: string) => topics.filter(([, match]) => match.test(value)).map(([name]) => name)
export function pictureHint(work: PictureWork) {
  const names = subjects(work.description ?? '')
  return (
    (renderedPair(work.files.map((f) => f.path))
      ? '已交付1张图片，有预览和源文件'
      : '已交付' + work.files.length + '张图片') +
    (names.length ? '，图片说明提到' + names.join('、') : '') +
    '。'
  )
}

export function sameWork(a: PictureWork, b?: PictureWork) {
  return (
    !!b &&
    a.input === b.input &&
    a.end === b.end &&
    a.latest === b.latest &&
    a.files.length === b.files.length &&
    a.files.every((file, i) => b.files[i].path === file.path)
  )
}

export function choosePicture(work: PictureWork, number: number): PictureEdit {
  if (!Number.isSafeInteger(number) || number < 1 || number > work.files.length)
    return { kind: 'choose', work }
  return { kind: 'edit', work, pin: { end: work.end, latest: work.latest, number } }
}

export function pictureOrdinal(raw: string) {
  const s = raw.normalize('NFKC').replace(/[\s,。.!、]/gu, '')
  if (
    !/^(?:选|选择|就|我要|改|修改)?第(?:[一二两三四五六七八九十]|[1-9]|10)(?:个|张|幅)?(?:图|图片|画)?(?:吧|就行)?$/u.test(
      s,
    )
  )
    return
  return previewRequest(
    s
      .replace(/^(?:修改|改|选择)/u, '')
      .replace('幅', '张')
      .replace(/画(吧|就行)?$/u, '图$1'),
    true,
  )?.number
}

/** The session model already decided this is an edit. Select the artifact
 * by local identity only, without running a second intent classifier. */
export function editTarget(
  entries: readonly EventEntry[],
  raw: string,
  running: boolean,
): PictureEdit | undefined {
  if (running) return
  const work = pictureWork(entries)
  if (!work) return
  const orders = raw.normalize('NFKC').match(/第[\d一二两三四五六七八九十]+(?:张|幅|个)(?:图|图片|画)?/gu)
  if (orders?.length === 1) return choosePicture(work, pictureOrdinal(orders[0]) ?? 0)
  if (orders?.length) return { kind: 'choose', work }
  if (work.files.length === 1) return choosePicture(work, 1)
  // A rendered preview and its same-location vector source form one work.
  // Keep the whole pair for DSH instead of pinning one arbitrary format.
  if (renderedPair(work.files.map((f) => f.path))) return { kind: 'edit', work }
  return { kind: 'choose', work }
}

export function pictureEdit(
  entries: readonly EventEntry[],
  raw: string,
  running = false,
): PictureEdit | undefined {
  if (running || !raw || raw.length > 160 || sensitive(raw) || vetoAutomatic(raw)) return
  const sight = sightRequest(raw)
  if (sight && (sight.kind !== 'art' || !sight.edit)) return
  const normalized = raw
    .normalize('NFKC')
    .trim()
    .replace(/^(?:(?:嗯+|呃+|额|呢|唔|啊|诶|哎)[\s,、…]*){1,4}/u, '')
  // Normalize colour verbs for matching only. Submit exactly the recognized
  // instruction, including the user's description of what should stay put.
  const command = normalized.replace(/(?:涂成|刷成|染成|涂为|换为|调成|变成)(?=.{1,6}色)/u, '改成')
  const intent = revisionIntent(command)
  const text = command.replace(/[\s,。.!、…]/gu, '')
  // A bare Chinese imperative such as 杯身改成玫红色 is accepted only
  // with local evidence for the noun. Never infer it from a colour alone.
  const short =
    intent === undefined
      ? /^([\p{Script=Han}]{1,6})(?:改成|改为|换成)[\p{Script=Han}]{1,5}色(?:吧|呀|啊)?$/u.exec(text)?.[1]
      : undefined
  if (
    intent !== 'edit' &&
    (!short ||
      /我|你|他|她|说|要|想|让|把|会|先|应该|听|据|已经|等|下次|考虑/u.test(short) ||
      revisionIntent('把' + command) !== 'edit')
  )
    return
  if (
    /窗口|屏幕|桌面|网页|文档|代码|软件|程序|视频|音频|语音|系统设置|别的|另外|别处|新的任务|会话|指令|说过|转述|只问|等一下|还是|或者|二选一|你觉得|想知道|对不对/u.test(
      text,
    )
  )
    return
  const work = pictureWork(entries)
  if (!work) return
  if (work.files.length > 1 && /所有|全部|每一张|都改/u.test(text)) return { kind: 'choose', work }
  const orders = text.match(/第[\d一二两三四五六七八九十]+(?:张|幅|个)/gu)
  if (orders && orders.length > 1) return { kind: 'choose', work }
  const ordinal = orders?.[0]
  const number = ordinal && pictureOrdinal(ordinal)
  if (ordinal && !number) return { kind: 'choose', work }
  const target = text.split(
    /(?:改成|改为|改得|换成|换为|调整|重画|重绘|修改|修正|放大|缩小|调成|改[大小高低])/u,
  )[0]
  const description = work.description ?? ''
  const wanted = subjects(target)
  const known = subjects(description)
  const mismatch = wanted.length && known.length && wanted.some((name) => !known.includes(name))
  if (mismatch) return { kind: 'mismatch', work }
  const noun = target.match(/(?:把|将|给)(?:这|那)?(?:一?个|只|辆|张|幅|朵)?(.{2,15})$/u)?.[1]
  const matches =
    (noun && description.includes(noun)) ||
    wanted.some((name) => known.includes(name)) ||
    (short && description.includes(short))
  if (short && !matches) return
  const named = target.match(/(?:把|将)(?:这|那)(?:一?个|只|辆|朵|块|座)(.{2,12})$/u)?.[1]
  if (
    named &&
    !matches &&
    !number &&
    known.length &&
    !/作品|成品|图像|图案|图片|插画|配色|颜色|背景|底色|阴影|边框|轮廓|把手|托盘/u.test(named)
  )
    return { kind: 'mismatch', work }
  const refers =
    /(?:它|这个|那个|这张|那张|这幅|那幅|刚才|刚刚|上一轮|当前|上个|原来|图案|作品|图片|画面|背景|配色|底色|再改|再修|重画|重绘|继续修改)/u.test(
      text,
    )
  if (
    !matches &&
    !number &&
    !refers &&
    !/^(?:(?:请|帮我|再|继续|稍微|给我)){0,4}(?:改成|换成|改为|改一下|调成|缩小|放大|修正一下)/u.test(text)
  )
    return
  if (work.files.length > 1 && !number)
    return renderedPair(work.files.map((f) => f.path)) ? { kind: 'edit', work } : { kind: 'choose', work }
  return choosePicture(work, number || 1)
}

export const askPicture = (work: PictureWork, buttons = false) =>
  work.files.length === 1
    ? '上轮只有一张图。请确认要改哪张图。'
    : '上轮有' +
      work.files.length +
      '张图。请说“第一张”或“第二张”' +
      (buttons ? '，也可以点选要改的图。' : '。')
export const wrongPicture = '上轮的图片和你说的对象可能不一致。请先在当前会话指明要改的图。'
