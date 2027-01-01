// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { locales, lookup } from '#core/locale/report.ts'
import { extra, progressText, uiText } from '../src/localization.ts'
import { wakeHint } from '../src/audio/wake-hint.ts'

test('XiaozhiDive translations cover each language in the client dictionary order', () => {
  for (const [source, row] of Object.entries(extra)) {
    assert.equal(row.length, locales.length - 1, source)
    assert.ok(
      row.every((s) => s.trim()),
      source,
    )
  }
  for (const id of locales) {
    const t = (s: string) => uiText({ current: () => id, text: (key) => lookup(id, extra, key) }, s)
    for (const label of [
      '已完成',
      '已停止',
      '失败',
      '发送中',
      '唤醒',
      '通话控制',
      '可语音回答',
      '关麦',
      '发给 DSH',
      '连接中',
      '下一轮',
      '工作会话',
      '选择会话后，在这里查看任务进展。',
      '正在等待 DSH 返回进展…',
      '暂无任务摘要',
      '当前任务结束后发送',
    ]) {
      assert.equal(t(label) === label, id === 'zh', label)
    }
    const news = '当前进展，已完成'
    assert.equal(progressText(news, t), t('当前进展，') + '已完成')
    const word = '你好小智'
    const hint = wakeHint(word, undefined)
    assert.ok(t(hint).includes(word))
    assert.equal(t(hint).includes('请单独说'), id === 'zh')
  }
})
