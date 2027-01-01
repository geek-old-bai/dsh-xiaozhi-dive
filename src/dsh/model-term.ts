// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

/** Correct one homophone in a new voice instruction. Leave typed context,
 * the original transcript and ambiguous references to actual terrain alone. */
export function modelTerm(text: string) {
  if (
    !text ||
    text.length > 480 ||
    /[“”「」『』"'\x60\uFFFC]|原样|原文|逐字|保留|不要改|地形|地貌|山地车|自行车|越野|山路|山景|山区|爬山|山地环境|山地场景|山地公园|赛道|比赛|道路|景观|照片|山地公路|司机|驾驶员|骑行|山地小车的/.test(
      text,
    )
  )
    return
  const matches = [...text.matchAll(/山地|山的|三地|三的|三滴|三弟|三低|三位|尚未|三\s*[Dd]/gu)]
  if (matches.length !== 1) return
  const { 0: original, index } = matches[0]
  const context = text
    .slice(0, index)
    .split(/[。！？；，,;\n]/)
    .at(-1)!
    .trimEnd()
  const tail = text.slice(index + original.length)
  if (
    !/(?:创建|新建|生成|设计|制作|建模|绘制|渲染|导出|搭建|改成|换成|做|画|建)[^，。！？；\n]{0,16}$/.test(
      context,
    )
  )
    return
  const vehicle =
    /^\s*(?:小车|小汽车|汽车|跑车|卡车|火车|飞机|轮船|小船)(?=\s*(?:模型|建模|[，。！？,;.!?、；]|$))/.test(
      tail,
    )
  const modelling = /^\s*(?:建模|打印模型|渲染|(?:机器人|机械臂|建筑|房屋|房子)模型)/.test(tail)
  const explicit = /^(?:三滴|三弟|三低|三\s*[Dd])$/u.test(original) && /^\s*(?:模型|打印)/.test(tail)
  if (!vehicle && !modelling && !explicit) return
  if (/^(?:三位|尚未)$/.test(original) && !vehicle) return
  if (/^(?:尚未|山的|三的|三位)$/.test(original) && !/(?:个|辆|架|艘|台|成|建|做|画)$/.test(context)) return
  return { text: text.slice(0, index) + '3D' + tail, original, index }
}
