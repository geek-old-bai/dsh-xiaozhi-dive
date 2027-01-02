// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import type { EventEntry } from '../src/dsh/api.ts'
import { latestProgress } from '../src/dsh/progress.ts'
import { speechTurn } from '../src/dsh/last-turn.ts'
import { editTarget, pictureEdit, pictureHint, pictureWork } from '../src/dsh/picture.ts'
import { renderedPair } from '../src/dsh/work-preview.ts'
import { conversation } from './conversation-fixture.ts'

function art(scenario: string) {
  const rows: EventEntry[] = []
  function push(type: string, data: Record<string, unknown>) {
    rows.push({ type: 'event', event: { type, seq: rows.length, data: { turn: 41, ...data } } })
  }
  const path = '/work/private-name-preview.png'
  const image = {
    type: 'image',
    attachment: { attachmentId: 'image', mediaType: 'image/png', bytes: 300, width: 32, height: 32 },
  }
  push('turn/start', {})
  push('user/message', {
    source: { kind: 'user', rpcId: 'xz-view-' + crypto.randomUUID() },
    content: [{ type: 'text', text: scenario === 'sensitive' ? '画我的身份证' : '画个苹果' }],
  })
  push('user/message', { source: { kind: 'skydive-vision', phase: 'art' } })
  push('tool/call', { step: 8, name: 'read_image', callId: 'read' })
  push('tool/result', {
    step: 8,
    meta: { path },
    message: {
      toolCallId: 'read',
      isError: scenario === 'readError',
      content: scenario === 'empty' ? [] : [image],
    },
  })
  if (scenario === 'write') push('tool/call', { name: 'write', callId: 'mutate' })
  push('tool/call', { step: 9, name: 'present', callId: 'publish' })
  const shown = {
    callId: scenario === 'wrongId' ? 'other' : 'publish',
    files: [
      {
        path: scenario === 'different' ? '/else/private-name-preview.png' : path,
        description: '星空下的像素风红苹果',
      },
      ...(scenario === 'pair' || scenario === 'unrelated'
        ? [{ path: scenario === 'pair' ? '/work/private-name.svg' : '/work/other.svg' }]
        : []),
    ],
  }
  push('deliverables/presented', shown)
  if (scenario === 'duplicate') push('deliverables/presented', shown)
  if (scenario !== 'missing')
    push('tool/result', {
      step: scenario === 'wrongStep' ? 10 : 9,
      message: { toolCallId: 'publish', isError: scenario === 'publishError', content: [] },
    })
  if (scenario === 'changed') push('tool/call', { name: 'bash', callId: 'changed' })
  push('assistant/message', {
    message: { content: [{ type: 'text', text: '不读模型正文\n视觉结论：符合' }] },
  })
  push('turn/end', { reason: { kind: scenario === 'aborted' ? 'aborted' : 'completed' } })
  if (scenario === 'wrongTurn') {
    for (const row of rows)
      if (row.event.type.startsWith('tool/') || row.event.type === 'deliverables/presented')
        (row.event.data as { turn: number }).turn = 40
  }
  return rows
}

test('同一作品的预览和源文件可整体续改，点名序号保留原始位置，不合并不同作品', async (t) => {
  const rows = art('pair')
  assert.equal(renderedPair(['/a/p.svg', '/a/p.png']), true)
  assert.equal(renderedPair(['/a/p.svg', '/a/p-preview.png']), true)
  for (const other of ['/b/p-preview.png', '/a/P-preview.png', '/a/p-other.png', '/a/p-preview.svg'])
    assert.equal(renderedPair(['/a/p.svg', other]), false)
  assert.equal(renderedPair(['/a/p.svg', '/a/p.png', '/a/p-preview.png']), false)
  const work = pictureWork(rows)!
  assert.match(pictureHint(work), /1张图片.*苹果/)
  assert.doesNotMatch(pictureHint(work), /private-name|星空/)
  assert.equal(work.files.length, 2)
  const selected = editTarget(rows, '改第二张图', false)
  assert.ok(selected?.kind === 'edit')
  assert.equal(selected.pin?.number, 2)
  assert.equal(editTarget(art('unrelated'), '改成绿色', false)?.kind, 'choose')
  assert.equal(pictureEdit(rows, '把这个小熊改成绿色')?.kind, 'mismatch')
  for (const text of [
    '把这个苹果改成青苹果',
    '呃,就改这个苹果,把它改成青苹果',
    '把这个红苹果改成青苹果',
    '改成绿色',
  ]) {
    const d = await conversation(false, async () => 'chat')
    t.after(() => d.link.dispose())
    for (const { event } of rows) {
      if (event.type === 'turn/start') d.state.running = true
      if (event.type === 'turn/end') d.state.running = false
      d.append(event.type, event.data)
    }
    assert.equal(await d.say(text), 'running', text)
    assert.equal(d.actions.length, 1)
    assert.ok(d.actions[0].endsWith(text))
    assert.doesNotMatch(d.state.id, /xz-pic-/)
  }
})

test('交付只能延续同一轮已读取图片的视觉核验，路径、正文和描述不会进入摘要', () => {
  assert.equal(speechTurn(art('ok')).text, '已交付绘图作品。画面符合要求。')
  assert.equal(latestProgress(art('sensitive')), undefined)
  assert.equal(latestProgress(art('aborted')), undefined)
  for (const scenario of [
    'write',
    'changed',
    'different',
    'duplicate',
    'wrongStep',
    'wrongTurn',
    'missing',
    'wrongId',
    'publishError',
    'readError',
    'empty',
  ]) {
    assert.equal(speechTurn(art(scenario)).text, '这次还没有可核实的画面。', scenario)
  }
})
