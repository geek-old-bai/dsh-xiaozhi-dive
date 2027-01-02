// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { sightRequest, type WindowSight } from '../src/tasks/dsh/sight.ts'
import { controlQuery, type ControlQuery } from '../src/dsh/window-control.ts'
import { cameraProgram, decodePhoto } from '../src/dsh/window-photo.ts'

const chrome: WindowSight = { kind: 'window', app: 'Chrome', edit: false }
const image = {
  type: 'image',
  attachment: { attachmentId: 'fixture', mediaType: 'image/png', width: 400, height: 300, bytes: 42 },
}
const text = (text: string) => ({ type: 'text', text })

test('问偏移方向是只读补充，假设授权、条件操作和否定仍不能触发截图', () => {
  const base = '看看 Chrome 窗口里的红色圆形是否居中'
  for (const tail of ['，如果有偏移，往哪个方向偏了？', '如果偏了请告诉我偏向哪边']) {
    assert.deepEqual(sightRequest(base + tail), chrome)
  }
  for (const s of [
    '如果打开了 Chrome 窗口，看看圆形是否居中',
    '如果有偏移，看看 Chrome 窗口',
    base + '，如果偏了就移动它',
    base + '，如果有偏移，往哪个方向偏了，再点一下',
    '不要' + base + '，如果有偏移，往哪个方向偏了',
    '他说' + base + '，如果有偏移，往哪个方向偏了',
    '看看 Chrome 窗口，如果有偏移就截图发给小智',
    '在 Chrome 窗口画个圆，如果有偏移，往哪个方向偏了',
  ])
    assert.equal(sightRequest(s), undefined, s)
})

test('只有明确的单一窗口和控件存在问题才走本地确认', () => {
  for (const [question, expected] of [
    ['看看 Chrome 窗口里有没有下一页按钮', 'next'],
    ['看看画图窗口有没有保存按钮', 'save'],
    ['检查 Chrome 窗口有没有搜索框', 'search'],
    ['小智，帮我看看 Chrome 窗口，是否有搜索框？', 'search'],
    ['请查看记事本窗口有保存按钮吗？', 'save'],
  ] as const) {
    const target = sightRequest(question)
    assert.ok(target?.kind === 'window', question)
    assert.equal(controlQuery(question, target), expected, question)
    assert.equal(controlQuery(question, { ...target, edit: true }), undefined)
    assert.equal(controlQuery(question, { ...target, app: 'other' }), undefined)
  }
  for (const question of [
    '看看当前窗口有没有下一页按钮',
    '看看 Chrome 窗口里的保存按钮在哪里',
    '看看 Chrome 窗口里的搜索框是什么颜色',
    '看看 Chrome 窗口里的保存按钮能不能用',
    '看看 Chrome 窗口有没有下一页按钮，点一下',
    '看看 Chrome 窗口有没有搜索框和保存按钮',
    '检查 Chrome 窗口有没有密码框',
    '打开 Chrome 窗口看看有没有搜索框',
    '请截图看看 Chrome 窗口有没有搜索框',
    '用视觉看看 Chrome 窗口有没有搜索框',
    '不要看看 Chrome 窗口有没有搜索框',
    '他说看看 Chrome 窗口有没有搜索框',
    '看看 Chrome 窗口有没有搜索框再输入苹果',
  ])
    assert.equal(controlQuery(question, chrome), undefined, question)
  assert.throws(() =>
    cameraProgram({ ...chrome, edit: true }, undefined, { control: 'next', allowPhoto: false }),
  )
  assert.throws(() => cameraProgram(chrome, 'a-b', { control: 'save', allowPhoto: false }))
})

function fixture() {
  const row = { windowId: 'w', title: 'private title', isOnScreen: true }
  const s = {
    reads: 0,
    opens: 0,
    photos: 0,
    tree: '',
    methods: ['listApps', 'getState', 'screenshot'],
    denied: false,
    locked: false,
    switched: false,
    windows: [row],
    content: [] as unknown[],
  }
  const win = {
    async getAccessibilityTree(opts: { showDiff: boolean }) {
      assert.equal(opts.showDiff, false)
      s.reads++
      if (s.denied) throw Error('APP_ACCESS_DENIED')
      if (s.switched) row.title = 'other'
      return s.tree
    },
    async getScreenshot() {
      s.photos++
      return image
    },
  }
  const cua = {
    async getCapabilities() {
      return { methods: s.methods, sessionLocked: s.locked }
    },
    async listApps() {
      return [{ id: 'chrome.exe', isRunning: true }]
    },
    async getApp(id: string) {
      assert.equal(id, 'chrome.exe')
      s.opens++
      return {
        getWindows: async () => s.windows,
        getWindow: async (w: string) => {
          assert.equal(w, 'w')
          return win
        },
      }
    },
  }
  async function check(control?: ControlQuery, allowPhoto = false) {
    const inspect = (item: unknown) => s.content.push(typeof item === 'string' ? text(item) : item)
    const program = cameraProgram(chrome, undefined, control ? { control, allowPhoto } : undefined)
    await runInNewContext('(async()=>{' + program + '})()', { cua, inspect })
    assert.doesNotMatch(JSON.stringify(s.content), /private|user-input|chrome\.exe/)
    return decodePhoto({ isError: false, content: s.content }, undefined, control)
  }
  return { s, check }
}

for (const [control, tree] of [
  ['next', '  - [42/-7] Button "下一页" patterns=["Invoke"] bounds=[0,0,40,40]'],
  ['next', '- [3] AXButton focused "Next Page"'],
  ['save', '- [8] AXButton "Save" actions=["Press"]'],
  ['save', '- [-27/1] Button "\\u4FDD\\u5B58"'],
  ['search', '- [1/2] Edit valueWritable=true "搜索" = "user-input"'],
  [
    'search',
    '- [4] AXTextField subrole=AXSearchField valueWritable=true selectionWritable=true = "user-input"',
  ],
] as const) {
  test('控件可确认时只返回标记且不截图 · ' + tree, async () => {
    const { s, check } = fixture()
    s.methods.pop()
    s.tree = tree
    const result = await check(control, true)
    assert.ok(result.ok && 'control' in result && result.control === control && result.pin)
    assert.equal(s.content.length, 1)
    assert.deepEqual([s.opens, s.reads, s.photos], [1, 1, 0])
  })
}

test('页面文字、输入值、禁用控件和近似名称均不能证明命中', async () => {
  for (const tree of [
    '- [42] Text "下一页"',
    '- [1] Button disabled "下一页"',
    '- [1] Button "下一页不要打开"',
    '- [42] Edit "private" = "下一页"',
    '- [0] AXButton "private" help="下一页"',
    '- [0] AXButton "下一页\\n- [1] Button \\"下一页\\""',
    '- AXButton "下一页"',
    '',
  ]) {
    const { s, check } = fixture()
    s.tree = tree
    assert.deepEqual(await check('next'), { ok: false, error: 'model' }, tree)
    assert.deepEqual([s.opens, s.reads, s.photos], [1, 1, 0])
  }
})
test('控件不足时仅在允许后在原窗口回退一次，原有截图路径仍只截图', async () => {
  for (const control of ['next', undefined] as const) {
    const { s, check } = fixture()
    s.tree = '- [1] Button "private"'
    const result = await check(control, true)
    assert.ok(result.ok && 'image' in result && result.image === image)
    assert.deepEqual([s.opens, s.reads, s.photos], [1, control ? 1 : 0, 1])
  }
  const { s, check } = fixture()
  s.methods = ['listApps', 'screenshot']
  assert.deepEqual(await check('search'), { ok: false, error: 'model' })
  assert.equal(s.photos, 0)
})
test('锁屏、歧义、拒绝授权、窗口变化时不追加截图', async () => {
  for (const issue of ['locked', 'choose', 'denied', 'changed']) {
    const { s, check } = fixture()
    s.tree = '- [1] AXButton "Save"'
    if (issue === 'locked') s.locked = true
    if (issue === 'choose') s.windows.push({ ...s.windows[0], windowId: 'w2' })
    if (issue === 'denied') s.denied = true
    if (issue === 'changed') s.switched = true
    if (issue === 'denied') await assert.rejects(check('save', true), /DENIED/)
    else assert.deepEqual(await check('save', true), { ok: false, error: issue })
    assert.ok(s.opens <= 1)
    assert.equal(s.photos, 0)
  }
})
test('只接受与查询一致的唯一控件回执，不能用标记代替图片', () => {
  const marker = text('XZPHOTO_control_search_abc-x_END')
  const result = { isError: false, content: [marker] }
  assert.deepEqual(decodePhoto(result, undefined, 'search'), { ok: true, control: 'search', pin: 'abc-x' })
  assert.ok(!decodePhoto(result).ok)
  assert.ok(!decodePhoto(result, undefined, 'save').ok)
  assert.ok(!decodePhoto(result, 'abc-x', 'search').ok)
  for (const extra of [marker, image, text('XZPHOTO_ok_abc-x_END')]) {
    assert.ok(!decodePhoto({ ...result, content: [marker, extra] }, undefined, 'search').ok)
  }
})
