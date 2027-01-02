// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

// Independent phrases, not a copy of the production recognizer. Count
// unique transcripts separately from state and classifier permutations.
const targets = [
  '计算器',
  '文本编辑',
  '访达',
  '备忘录',
  '系统设置',
  '微信',
  '飞书',
  '钉钉',
  '画图',
  '记事本',
  '小红书',
  '百度',
  '知乎',
  '浏览器',
  'Safari',
  'Chrome',
  'Edge',
  'GitHub',
]
const sites = ['小红书', '知乎', '百度', '哔哩哔哩', 'B站', '京东', '微博']
const topics = ['折纸飞机', '上海天气', '3D小车', '小熊', 'SVG 图标']
function distinct(samples: string[]) {
  if (new Set(samples).size !== samples.length) throw Error('Duplicate transcript')
  return samples
}

export const launches = distinct(
  targets.flatMap((t) => [
    '打开' + t,
    '小智，打开' + t,
    '请打开' + t,
    '来打开' + t,
    '帮我打开一下' + t,
    '嗯，帮我打开' + t + '。',
    '麻烦你启动' + t,
    '能帮我打开' + t + '吗？',
    '你能不能帮我打开' + t + '？',
    '把' + t + '打开',
    '请把' + t + '打开吧',
    '切换到' + t,
    '小智，切到' + t,
  ]),
)
export const searches = distinct(
  sites.flatMap((s) =>
    topics.flatMap((q) => [
      '打开' + s + '搜索' + q,
      '在' + s + '里搜一下' + q,
      '帮我在' + s + '上搜索' + q,
      '打开' + s + '，然后搜索' + q,
      '用 Safari 打开' + s + '，帮我搜一下' + q,
    ]),
  ),
)
export const abstain = distinct([
  ...targets.flatMap((t) => [
    '不要打开' + t,
    '先别打开' + t,
    '我没让你打开' + t,
    '如果打开' + t + '会怎样',
    '“打开' + t + '”用英语怎么说？',
    '他说帮我打开' + t,
    '你能打开' + t + '吗？',
    t + '打开了吗',
    '我已经打开' + t + '了',
    '打开' + t + '还是先问一下',
  ]),
  ...sites.flatMap((s) => [
    '在' + s + '搜索',
    '请不要在' + s + '搜索小熊',
    '怎么在' + s + '上搜索呢？',
    '我昨天在' + s + '搜索了小熊',
    '打开' + s + '，算了',
  ]),
])

export const spokenRequests = [
  '小智，麻烦把小红书网页版给我开一下。',
  '帮我用 Safari 打开百度。',
  '在我的 Mac 上打开计算器吧。',
  '帮我把访达调出来。',
  '切到谷歌浏览器去。',
  '请在小红书上搜一下小熊简笔画。',
  '能不能帮我把画图打开呀？',
  '打开记事本，输入今天画了一只小熊。',
  '给我打开哔哩哔哩，搜一下折纸小船。',
  '麻烦用浏览器打开知乎的首页。',
  '请把小红书打开，往下翻一屏再回到顶部。',
  '帮我在百度查一下苹果的英文。',
  '小智，打开 Safari 浏览器，我要用一下。',
  '帮我把电脑上的画图切到前台。',
  '你帮我打开小红书，然后往下滑一下。',
]
export const spokenDiscussion = [
  '我最近挺喜欢逛小红书的。',
  '你知道小红书是什么吗？',
  '你有在 Mac 上控制鼠标的能力吗？',
  '你能看见我现在打开的浏览器吗？',
  '要是我说打开画图，你会怎么做？',
  '先不用给我开小红书了，我自己来。',
  '算了，浏览器还是别打开了。',
  '我只是想知道 Safari 怎么打开新标签页。',
  '小朋友刚刚说想让我打开画图。',
  '老师说，打开记事本以后先想想要写什么。',
  '‘帮我打开小红书’用英语怎么讲？',
  '小智，你平时喜欢用哪个浏览器？',
  '我还没想好是打开百度还是去知乎。',
  '你刚才是不是把小红书打开了？',
  '今天先聊聊天吧，电脑就别动了。',
]

// Deliberately wrong but well-formed, with a verb and target that actually
// occur in the transcript. This exercises more than JSON validation.
export function wrongTask(speech: string) {
  const detail = [...targets, ...sites].find((name) => speech.includes(name))
  if (!detail) throw Error('Missing test subject')
  const action = speech.includes('打开') ? '打开' : '搜索'
  return { label: 'task', target: 'new', action, detail, link: 'none', missing: 'none' } as const
}
