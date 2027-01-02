// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { locateProgram, decodeLocations, type LocateTarget } from '../src/dsh/window-photo.ts'

const chrome = { kind: 'window', app: 'Chrome', edit: false } as const
const save = { label: '保存', role: 'button' } as const
const link = { label: 'Learn more', role: 'link' } as const

test('macOS 编号控件树保留父级禁用状态，忽略焦点摘要，截断时不判唯一', async () => {
  const { s, run } = fixture(
    'AX scope=window offsets=UTF-16 bounds=global-points\n0 AXWindow "private"\n\t1 AXGroup disabled\n\t\t2 AXButton "保存" bounds=[-130,150,50,40]\n\t3 AXButton "保存" bounds=[-290,110,50,40]\nThe focused UI element is 3 AXButton "保存" bounds=[-290,110,50,40]',
  )
  const normal = (await run([save])).decoded
  assert.ok(normal.ok)
  assert.deepEqual(normal.locations, ['tl'])
  s.tree += '\nAccessibility tree truncated (maxDepth=8).'
  const truncated = (await run([save])).decoded
  assert.ok(truncated.ok)
  assert.deepEqual(truncated.locations, ['missing'])
})
const field = { label: '搜索', role: 'field' } as const
const image = {
  type: 'image',
  attachment: { attachmentId: 'fixture', mediaType: 'image/png', width: 600, height: 600, bytes: 42 },
}
function fixture(tree = '') {
  const row = {
    title: 'Private window',
    windowId: '7',
    isOnScreen: true,
    onCurrentSpace: true,
    bounds: { x: -300, y: 100, width: 300, height: 300 },
  }
  const s = {
    row,
    windows: [row],
    tree,
    opens: 0,
    reads: 0,
    photos: 0,
    locked: false as boolean | null,
    accessibility: true,
    recording: true,
    methods: ['listApps', 'getState', 'screenshot'],
    afterRead: () => {},
    afterShot: () => {},
  }
  const win = {
    windowId: row.windowId,
    async getAccessibilityTree(options: { details: boolean; showDiff: boolean; includeMenus: boolean }) {
      assert.equal(options.details, true)
      assert.equal(options.showDiff, false)
      assert.equal(options.includeMenus, false)
      s.reads++
      s.afterRead()
      return s.tree
    },
    async getScreenshot() {
      s.photos++
      s.afterShot()
      return image
    },
  }
  const cua = {
    async getCapabilities() {
      return {
        sessionLocked: s.locked,
        methods: s.methods,
        permissions: { accessibility: s.accessibility, screenRecording: s.recording },
      }
    },
    listApps: async () => [{ id: 'chrome.exe', isRunning: true }],
    async getApp(id: string) {
      s.opens++
      assert.equal(id, 'chrome.exe')
      return {
        getWindows: async () => s.windows,
        getWindow: async (id: string) => {
          assert.equal(id, '7')
          return win
        },
      }
    },
  }
  const run = async (items: readonly LocateTarget[], photo = false, pin?: string) => {
    const code = locateProgram(chrome, items, photo, pin)
    const content: unknown[] = []
    const inspect = (v: unknown) => content.push(typeof v === 'string' ? { type: 'text', text: v } : v)
    await runInNewContext('(async()=>{' + code + '})()', { cua, inspect })
    const raw = { isError: false, content }
    return { raw, decoded: decodeLocations(raw, items, photo) }
  }
  return { s, run }
}

test('批量读取一个 UIA 快照，偏移屏幕上的九宫格按窗口原点计算，不回传文字', async () => {
  const { s, run } = fixture()
  for (let y = 0; y < 3; y++) {
    s.tree = [
      '- [1/3] Button focused "保存" helpText="secret" patterns=["Invoke"] bounds=[-300,100,50,40]',
      '- [7] Hyperlink "Learn More" bounds=[-200,100,50,40]',
      '- [4] Edit selected=false valueWritable=true "搜索" = "private data" bounds=[-100,100,50,40]',
    ]
      .join('\n')
      .replaceAll(',100,', ',' + (100 + y * 100) + ',')
    const { raw, decoded } = await run([save, link, field], true)
    assert.ok(decoded.ok)
    assert.deepEqual(
      decoded.locations,
      ['l', 'c', 'r'].map((side) => 'tmb'[y] + side),
    )
    assert.doesNotMatch(JSON.stringify(raw), /保存|Learn|搜索|secret|private|窗口|chrome/iu)
  }
  assert.deepEqual([s.opens, s.reads, s.photos], [3, 3, 0])
})

test('AX 只读取标题，忽略输入内容、帮助、不可用父节点和窗外控件', async () => {
  const { s, run } = fixture(
    [
      '- [1] AXTextField subrole=AXSearchField focused valueWritable=true selectionWritable=true "搜索" = "保存" bounds=[-170.5,260,10,10]',
      '- [2] AXButton disabled "保存" bounds=[-300,100,50,40]',
      '- [3] AXGroup disabled',
      '  - [11] AXButton "保存" bounds=[-300,100,50,40]',
      '- [4] AXButton "保存" bounds=[500,160,80,20]',
      '- [5] AXButton "保存" bounds=[-240,160,0,10]',
      '- [6] AXButton "保存副本" help="保存" bounds=[-250,120,50,40]',
      '- [7] AXLink description="Learn more" bounds=[-230,100,30,40]',
      '- [8] AXLink "Learn more" actions=["AXPress"] bounds=[-110,320,50,50]',
      '- AXStaticText selectionWritable=false "用户指南"',
    ].join('\n'),
  )
  const { decoded } = await run([field, link, { label: '用户指南', role: 'text' }])
  assert.ok(decoded.ok)
  assert.deepEqual(decoded.locations, ['mc', 'br', 'found'])
  const absent = (await run([save, { ...save, role: 'text' }])).decoded
  assert.ok(absent.ok)
  assert.deepEqual(absent.locations, ['missing', 'missing'])
  assert.equal(s.photos, 0)
})

test('同名结果保留歧义，缺失和无坐标结果最多补一张同窗截图', async () => {
  const { s, run } = fixture('- [1] Button "保存"\n- [2] Button "保存"\n- [3] Hyperlink "Learn more"')
  const first = (await run([save], true)).decoded
  assert.ok(first.ok)
  assert.deepEqual(first.locations, ['ambiguous'])
  assert.equal(s.photos, 0)
  const second = (await run([save, field, link], true)).decoded
  assert.ok(second.ok)
  assert.deepEqual(second.locations, ['ambiguous', 'missing', 'found'])
  assert.equal(second.image, image)
  assert.equal(second.pin, first.pin)
  assert.equal(s.photos, 1)
  s.row.title = 'Changed'
  assert.deepEqual((await run([field], true, first.pin)).decoded, { ok: false, error: 'changed' })
  assert.equal(s.photos, 1)
  s.tree = '- [1] Button "保存" bounds=[-300,100,50,40]\n  [Child list incomplete.]'
  const incomplete = (await run([save])).decoded
  assert.ok(incomplete.ok)
  assert.deepEqual(incomplete.locations, ['missing'])
  assert.equal(s.photos, 1)
})

test('窗口不唯一、锁屏、权限不足、读树或截图过程中发生切换时均不返回结果', async () => {
  for (const cause of [
    'locked',
    'unknown',
    'choose',
    'denied',
    'recording',
    'move',
    'change',
    'lockAfter',
    'afterPhoto',
  ]) {
    const { s, run } = fixture()
    if (cause === 'locked') s.locked = true
    if (cause === 'unknown') s.locked = null
    if (cause === 'choose') s.windows.push({ ...s.row, windowId: '9' })
    if (cause === 'denied') s.accessibility = false
    if (cause === 'recording') s.recording = false
    if (cause === 'move')
      s.afterRead = () => {
        s.row.bounds.x++
      }
    if (cause === 'change')
      s.afterRead = () => {
        s.row.title = 'Another tab'
      }
    if (cause === 'lockAfter')
      s.afterRead = () => {
        s.locked = true
      }
    if (cause === 'afterPhoto')
      s.afterShot = () => {
        s.row.title = 'Another tab'
      }
    const { raw, decoded } = await run([save], true)
    assert.equal(decoded.ok, false, cause)
    assert.equal(raw.content.length, 1, cause)
    assert.equal(s.photos, cause === 'afterPhoto' ? 1 : 0, cause)
  }
  const { s, run } = fixture()
  s.afterRead = () => {
    throw Error('APP_ACCESS_DENIED')
  }
  await assert.rejects(run([save], true), /APP_ACCESS_DENIED/)
  assert.equal(s.photos, 0)
  s.afterRead = () => {}
  s.afterShot = () => {
    throw Error('WINDOW_CHANGED')
  }
  await assert.rejects(run([save], true), /WINDOW_CHANGED/)
  assert.equal(s.photos, 1)
})

test('拒绝无效查询、错序回执、重复消息、越权图片与缺失附件，保留 DSH 错误类型', async () => {
  for (const items of [
    [],
    [save, save],
    [save, field, link, save],
    [{ ...save, label: '  ' }],
    [{ ...field, label: '搜索\n' }],
  ])
    assert.throws(() => locateProgram(chrome, items, true))
  assert.throws(() => locateProgram({ ...chrome, edit: true }, [save], true))
  const { run } = fixture()
  const { raw } = await run([save, field], true)
  const marker = raw.content[0] as { type: string; text: string }
  for (const content of [
    [marker],
    [image, marker],
    [marker, marker, image],
    [marker, { ...image, offloaded: true }],
    [{ ...marker, text: marker.text.replace('missing,missing', 'tl') }],
    [{ ...marker, text: marker.text + 'junk' }, image],
  ])
    assert.equal(decodeLocations({ ...raw, content }, [save, field], true).ok, false)
  assert.equal(decodeLocations(raw, [field, save], true).ok, false)
  assert.equal(decodeLocations(raw, [save, field], false).ok, false)
  const plain = (await run([save])).raw
  assert.equal(decodeLocations({ ...plain, content: [...plain.content, image] }, [save], false).ok, false)
  assert.deepEqual(
    decodeLocations({ isError: true, error: { info: { code: 'APP_ACCESS_DENIED' } } }, [save], false),
    { ok: false, error: 'denied' },
  )
})
