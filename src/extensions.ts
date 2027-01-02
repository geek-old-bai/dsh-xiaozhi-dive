// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type {
  DiveMode,
  DiveSnapshot,
  DraftAction,
  XiaozhiDiveHostApi,
  XiaozhiDiveUIApi,
} from '../types/api.d.ts'

/** Keep the client's registration checks and abort behaviour. A plugin can
 * release its own tool, but cannot inspect or replace another registration. */
export function createDiveHost(
  registry: XiaozhiDiveHostApi['mcp'],
  signal: AbortSignal,
): XiaozhiDiveHostApi {
  const tools = new Set<() => void>()
  signal.addEventListener(
    'abort',
    () => {
      for (const dispose of tools) dispose()
    },
    { once: true },
  )
  const mcp: XiaozhiDiveHostApi['mcp'] = {
    registerTool(tool, handler) {
      signal.throwIfAborted()
      const definition = structuredClone(tool)
      if (/^(?:self\.|dsh[._-])/i.test(definition.name)) throw Error('Reserved MCP tool name')
      const remove = registry.registerTool(definition, handler)
      const dispose = () => {
        if (tools.delete(dispose)) remove()
      }
      tools.add(dispose)
      return dispose
    },
  }
  return Object.freeze({ mcp: Object.freeze(mcp) })
}

function copyAction(action: DraftAction): DraftAction {
  const { id, label, text } = action
  if (
    Object.keys(action).some((key) => !['id', 'label', 'text'].includes(key)) ||
    typeof id !== 'string' ||
    !/^[A-Za-z][\w.-]{0,63}$/.test(id) ||
    typeof label !== 'string' ||
    !label.trim() ||
    label.length > 40 ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label) ||
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 480 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cf}]/u.test(text)
  )
    throw TypeError('Invalid draft action')
  return Object.freeze({ id, label: label.trim(), text })
}

type Options = { signal: AbortSignal; openAssistant(): void; mode(): DiveMode }
type Listener = Parameters<XiaozhiDiveUIApi['subscribe']>[0]

/** Only api crosses the plugin boundary. Internal UI updates are never
 * derived from stored telemetry, captions, the session title or a draft. */
export function createDiveUI({ signal, openAssistant, mode }: Options) {
  const initial: DiveSnapshot = Object.freeze({
    mode: mode(),
    call: 'idle',
    assistant: 'unavailable',
    linked: false,
  })
  let snapshot = initial
  const listeners = new Set<Listener>()
  const actions = new Map<string, DraftAction>()
  const mounts = new Set<() => void>()
  let queued = false
  function update({
    call = snapshot.call,
    assistant = snapshot.assistant,
    linked = snapshot.linked,
    route = snapshot.route,
  }: Partial<Omit<DiveSnapshot, 'mode'>>) {
    if (signal.aborted) return
    if (!linked || assistant === 'unavailable') route = undefined
    if (
      call === snapshot.call &&
      assistant === snapshot.assistant &&
      linked === snapshot.linked &&
      route === snapshot.route
    )
      return
    const next =
      route && Object.freeze({ layer: route.layer, label: route.label, elapsedMs: route.elapsedMs })
    snapshot = Object.freeze({ mode: initial.mode, call, assistant, linked, ...(next && { route: next }) })
    if (queued || !listeners.size) return
    queued = true
    // Never run extension code in a speech decision or a native DSH action.
    queueMicrotask(() => {
      queued = false
      const current = snapshot
      for (const listener of [...listeners]) {
        if (!listeners.has(listener)) continue
        try {
          Promise.resolve(listener(current)).catch(() => {})
        } catch {
          // Isolate a broken view from other subscribers and the active call.
        }
      }
    })
  }
  const render = () => {
    for (const redraw of mounts) redraw()
  }
  const api: XiaozhiDiveUIApi = {
    snapshot: () => snapshot,
    subscribe(listener) {
      signal.throwIfAborted()
      if (typeof listener !== 'function') throw TypeError('Invalid listener')
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    openAssistant() {
      signal.throwIfAborted()
      openAssistant()
    },
    registerDraftAction(input) {
      signal.throwIfAborted()
      const action = copyAction(input)
      if (actions.has(action.id) || actions.size >= 12) throw Error('Duplicate draft action or list full')
      actions.set(action.id, action)
      render()
      return () => {
        if (actions.get(action.id) !== action) return
        actions.delete(action.id)
        render()
      }
    },
  }
  signal.addEventListener(
    'abort',
    () => {
      listeners.clear()
      snapshot = initial
      actions.clear()
      render()
      mounts.clear()
    },
    { once: true },
  )
  function mountDrafts(host: HTMLElement, draft: HTMLTextAreaElement, refresh: () => void) {
    function sync() {
      for (const button of host.querySelectorAll('button')) {
        button.disabled = draft.disabled || draft.value.length > 0
      }
    }
    function redraw() {
      host.replaceChildren()
      for (const action of actions.values()) {
        const button = host.ownerDocument.createElement('button')
        button.type = 'button'
        button.textContent = action.label
        button.title = action.text
        button.onclick = () => {
          if (!mounts.has(redraw) || actions.get(action.id) !== action || draft.disabled || draft.value)
            return
          draft.value = action.text
          refresh()
          draft.focus()
        }
        host.append(button)
      }
      sync()
    }
    signal.throwIfAborted()
    mounts.add(redraw)
    redraw()
    return {
      sync,
      dispose() {
        mounts.delete(redraw)
        host.replaceChildren()
      },
    }
  }
  return { api: Object.freeze(api), update, mountDrafts }
}
export type DiveUIBridge = ReturnType<typeof createDiveUI>
