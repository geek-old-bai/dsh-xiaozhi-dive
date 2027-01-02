// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { McpRegistry } from '#core/mcp/registry.ts'
import { createDiveHost, createDiveUI } from '../src/extensions.ts'
import type { DiveSnapshot, McpTool } from '../types/api.d.ts'

function panel() {
  const life = new AbortController()
  let opened = 0
  const bridge = createDiveUI({
    signal: life.signal,
    mode: () => 'external',
    openAssistant: () => {
      opened++
    },
  })
  return { bridge, api: bridge.api, life, opened: () => opened }
}

test('扩展只能观察固定字段，切换关联时清空路由，卸载取消排队通知', async () => {
  const { bridge, api, life, opened } = panel()
  assert.ok(Object.isFrozen(api))
  assert.deepEqual(Object.keys(api).sort(), [
    'openAssistant',
    'registerDraftAction',
    'snapshot',
    'subscribe',
  ])
  const initial = { mode: 'external', call: 'idle', assistant: 'unavailable', linked: false }
  assert.deepEqual(api.snapshot(), initial)
  const states: DiveSnapshot[] = []
  api.subscribe(() => {
    throw Error('broken plugin')
  })
  api.subscribe(async () => {
    throw Error('broken async plugin')
  })
  const off = api.subscribe((s) => states.push(s))
  api.openAssistant()
  assert.equal(opened(), 1)
  const route = { layer: 'rule', label: 'task', elapsedMs: 7, text: 'private' } as const
  bridge.update({ assistant: 'running', linked: true })
  bridge.update({ call: 'speaking', route })
  assert.equal(states.length, 0)
  await Promise.resolve()
  assert.deepEqual(states, [
    {
      mode: 'external',
      call: 'speaking',
      assistant: 'running',
      linked: true,
      route: { layer: 'rule', label: 'task', elapsedMs: 7 },
    },
  ])
  assert.ok(Object.isFrozen(states[0]) && Object.isFrozen(states[0].route))
  bridge.update({ call: 'speaking' })
  await Promise.resolve()
  assert.equal(states.length, 1)
  bridge.update({ assistant: 'unavailable', linked: false })
  assert.equal(api.snapshot().route, undefined)
  off()
  await Promise.resolve()
  assert.equal(states.length, 1)
  api.subscribe((s) => states.push(s))
  bridge.update({ call: 'ready' })
  life.abort()
  await Promise.resolve()
  assert.equal(states.length, 1)
  assert.deepEqual(api.snapshot(), initial)
  assert.throws(api.openAssistant)
  assert.equal(opened(), 1)
})

const shortcut = { id: 'example.summary', label: '整理要点', text: '请将当前结果整理成三点。' }

test('快捷操作只填空草稿，禁用、已输入、注销、重挂和卸载都防止遗留事件改写', () => {
  const { bridge, api, life } = panel()
  const buttons: HTMLButtonElement[] = []
  const host = {
    ownerDocument: { createElement: () => ({}) },
    querySelectorAll: () => buttons,
    append: (button: HTMLButtonElement) => buttons.push(button),
    replaceChildren: () => {
      buttons.length = 0
    },
  } as unknown as HTMLElement
  let focused = 0
  let refreshed = 0
  const draft = {
    disabled: true,
    value: '',
    focus: () => {
      focused++
    },
  } as HTMLTextAreaElement
  const mount = () =>
    bridge.mountDrafts(host, draft, () => {
      refreshed++
    })
  const input = { ...shortcut, label: '<strong>示例</strong>' }
  const unregister = api.registerDraftAction(input)
  input.text = 'changed after registration'
  const binding = mount()
  const first = buttons[0]
  assert.equal(first.type, 'button')
  assert.equal(first.textContent, input.label)
  assert.equal(first.disabled, true)
  const click = (btn: HTMLButtonElement) => btn.onclick!({} as PointerEvent)
  click(first)
  assert.equal(draft.value, '')
  draft.disabled = false
  binding.sync()
  assert.equal(first.disabled, false)
  draft.value = '保留当前内容'
  click(first)
  assert.equal(draft.value, '保留当前内容')
  draft.value = ''
  click(first)
  assert.equal(draft.value, shortcut.text)
  assert.equal(focused, 1)
  draft.value = ''
  unregister()
  assert.equal(buttons.length, 0)
  api.registerDraftAction(shortcut)
  unregister()
  click(first)
  assert.equal(draft.value, '')
  const old = buttons[0]
  binding.dispose()
  mount()
  click(old)
  assert.equal(draft.value, '')
  const last = buttons[0]
  life.abort()
  click(last)
  assert.equal(buttons.length, 0)
  assert.equal(draft.value, '')
  assert.equal(refreshed, 1)
  assert.throws(() => api.registerDraftAction(shortcut))
})

test('快捷操作只接受有限长度的静态文案并拒绝重复标识', () => {
  const { api, life } = panel()
  for (const invalid of [
    { id: 'invalid id' },
    { label: ' ' },
    { label: 'a'.repeat(41) },
    { text: '\u0000' },
    { text: '\u202eabc' },
    { text: ' ' },
    { text: 'x'.repeat(481) },
    { send: true },
  ])
    assert.throws(() => api.registerDraftAction({ ...shortcut, ...invalid }))
  api.registerDraftAction({ ...shortcut, text: 'x'.repeat(480) })
  assert.throws(() => api.registerDraftAction(shortcut))
  life.abort()
})

test('宿主只复用客户端 MCP 注册，保留校验、命名空间、调用中止与独立卸载', () => {
  const life = new AbortController()
  const registry = new McpRegistry()
  const api = createDiveHost(registry.api, life.signal)
  assert.deepEqual(Object.keys(api), ['mcp'])
  assert.deepEqual(Object.keys(api.mcp), ['registerTool'])
  const tool: McpTool = {
    name: 'example.test',
    description: '示例',
    inputSchema: { type: 'object', properties: {} },
  }
  const call = () => 'ok'
  const add = (name: string) => api.mcp.registerTool({ ...tool, name }, call)
  registry.api.registerTool({ ...tool, name: 'other.keep' }, call)
  for (const name of ['self.status', 'dsh_result', 'DSH_CONTEXT', 'invalid name', 'other.keep']) {
    assert.throws(() => add(name))
  }
  const dispose = add(tool.name)
  const old = registry.get(tool.name)!.lifetime.signal
  assert.throws(() => add(tool.name))
  dispose()
  assert.equal(old.aborted, true)
  add(tool.name)
  dispose()
  const active = registry.get(tool.name)!.lifetime.signal
  assert.equal(active.aborted, false)
  life.abort()
  assert.equal(active.aborted, true)
  assert.deepEqual(
    registry.list().map((t) => t.name),
    ['other.keep'],
  )
  assert.throws(() => add(tool.name))
})
