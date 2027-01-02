// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { agentPrompt } from '../src/agent-prompt.ts'
import { bindPromptPanel, promptPanel } from '../src/dsh/prompt-panel.ts'

function fixture(write: (value: string) => Promise<void>) {
  const nodes = new Map<string, HTMLElement>()
  for (const [, id] of promptPanel.matchAll(/ id="([^"]+)"/gu))
    nodes.set(id, { textContent: '' } as HTMLElement)
  const getElementById = (id: string) => nodes.get(id)!
  let index = -1
  const panel = bindPromptPanel(
    { getElementById },
    {
      text(key, dict) {
        const row = dict?.[key]
        assert.ok(row && row.length === 8 && row.every((str) => str.trim()), key)
        return index < 0 ? key : row[index]
      },
    },
    write,
  )
  const details = getElementById('agent-prompt') as HTMLDetailsElement
  const button = getElementById('prompt-copy') as HTMLButtonElement
  const field = getElementById('prompt-template') as HTMLTextAreaElement
  const status = getElementById('prompt-status')
  panel.translate()
  return {
    ...panel,
    details,
    field,
    button,
    status,
    getElementById,
    click: () => button.onclick!(new Event('click') as PointerEvent),
    language(i: number) {
      index = i
      panel.translate()
    },
  }
}

test('提示词默认折叠，九种界面语言复用同一份只读中文模板，点击才复制', async () => {
  const copies: string[] = []
  const ui = fixture(async (value) => {
    copies.push(value)
  })
  assert.match(promptPanel, /<details id="agent-prompt">/u)
  assert.match(
    promptPanel,
    /<textarea[^>]+readonly[^>]+aria-labelledby="prompt-title" aria-describedby="prompt-note"/u,
  )
  assert.ok(!promptPanel.includes(agentPrompt))
  assert.equal(ui.getElementById('prompt-title').textContent, '小智智能体提示词')
  assert.match(ui.getElementById('prompt-note').textContent!, /手动.*不会自动/u)
  await ui.click()
  assert.equal(copies.length, 0)
  ui.details.open = true
  await ui.click()
  assert.deepEqual(copies, [agentPrompt])
  assert.match(ui.status.textContent!, /已复制/u)
  for (let i = 0; i < 8; i++) {
    ui.language(i)
    assert.equal(ui.field.value, agentPrompt)
    assert.ok(ui.button.textContent && ui.status.textContent)
    assert.ok(ui.details.open)
  }
  assert.equal(copies.length, 1)
  ui.dispose()
  assert.equal(ui.button.onclick, null)
  assert.equal(ui.details.ontoggle, null)
})

test('剪贴板被禁用时保留可选文本，关闭或卸载后丢弃迟到的复制结果', async () => {
  const pending = Promise.withResolvers<void>()
  let attempts = 0
  const ui = fixture(() => {
    if (++attempts === 1) throw Error('blocked')
    return pending.promise
  })
  ui.details.open = true
  await ui.click()
  assert.match(ui.status.textContent!, /手动复制/u)
  assert.equal(ui.field.value, agentPrompt)
  assert.equal(ui.button.disabled, false)
  const copying = ui.click()
  await ui.click()
  assert.equal(attempts, 2)
  ui.details.open = false
  ui.details.ontoggle!(new Event('toggle') as ToggleEvent)
  ui.dispose()
  pending.resolve()
  await copying
  assert.equal(ui.status.textContent, '')
})
