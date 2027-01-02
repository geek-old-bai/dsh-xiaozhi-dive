// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { strict as assert } from 'node:assert'
import test from 'node:test'
import { decodeOcrLocations, locateText, locateTexts } from '../src/dsh/local-ocr.ts'

test('本机 OCR 只返回精确矩形及对应位置的状态', () => {
  assert.deepEqual(decodeOcrLocations('missing|565,289,625,308,720,400|ambiguous', 3), [
    'missing',
    { x: 565, y: 289, width: 60, height: 19, imageWidth: 720, imageHeight: 400 },
    'ambiguous',
  ])
  assert.deepEqual(decodeOcrLocations('565,289,625,308,720,400|missing', 1), ['unavailable'])
  assert.deepEqual(decodeOcrLocations('unavailable', 3), ['unavailable', 'unavailable', 'unavailable'])
})

test('拒绝无效范围、错序、含额外文本及损坏的本机 OCR 回执', () => {
  for (const value of [
    '1,2,3,4,5,6\nadditional text',
    '-1,2,3,4,5,6',
    '1,2,1,4,5,6',
    '1,3,4,3,5,6',
    '1,2,10,4,5,6',
    '1,2,3,10,5,6',
    '1,2,3,4,10000,10000',
    '1.5,2,3,4,5,6',
    '[1,2,3,4,5,6]',
    '0,0,0,0,0,0',
    '0,0,3,3,5,5,other',
    'missing|ambiguous',
    'xpath',
    '',
  ])
    assert.deepEqual(decodeOcrLocations(value, 1), ['unavailable'], value)
})

test('取消、非法图像、超长或带换行的标签直接返回，不启动系统识别', async () => {
  const head = Buffer.alloc(24)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(head)
  const active = new AbortController().signal
  assert.equal(await locateText(head, '下一页', AbortSignal.abort()), 'unavailable')
  assert.deepEqual(
    await locateTexts(head, ['a', 'b', 'c'], AbortSignal.abort()),
    Array(3).fill('unavailable'),
  )
  for (const label of [' ', '保存\n退出', 'a'.repeat(81), '确\u200b认']) {
    assert.equal(await locateText(head, label, active), 'unavailable')
  }
  assert.equal(await locateText(Buffer.alloc(25), '保存', active), 'unavailable')
  assert.deepEqual(await locateTexts(head, [], active), [])
  assert.deepEqual(await locateTexts(head, ['一', '二', '三', '四'], active), [])
})
