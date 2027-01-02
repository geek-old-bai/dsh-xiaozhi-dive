// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { createPreferences, settingsComponent, type Preferences } from '../src/preferences.ts'
import { bindComposerSlot } from '../src/composer.ts'
import { bindPreferences } from '../src/shared-panel.ts'
import { preferFastDesktop } from '../src/settings-storage.ts'

const defaults = { sidebar: true, composer: false, floating: true, reports: true, fastDesktop: true }

function storage() {
  const entries = new Map<string, string>()
  const failures = { read: false, write: false }
  const host = () => {
    const target = new EventTarget()
    return Object.assign(target, {
      localStorage: {
        getItem(key: string) {
          if (failures.read) throw Error('blocked')
          return entries.get(key) ?? null
        },
        setItem(key: string, value: string) {
          if (failures.write) throw Error('quota')
          entries.set(key, value)
        },
      },
      notify(key: string | null) {
        target.dispatchEvent(Object.assign(new Event('storage'), { key }))
      },
    })
  }
  return { host, failures, entries }
}

test('the renamed plugin preserves disabled features until a newer preference overrides them', () => {
  const { host, entries } = storage()
  const legacy = 'dsh-xiaozhi-skydive.preferences.v1.'
  entries.set(legacy + 'reports', 'false')
  entries.set(legacy + 'sidebar', 'false')
  const target = host()
  const prefs = createPreferences(target)
  assert.deepEqual(prefs.get(), { ...defaults, sidebar: false, reports: false })
  assert.equal(entries.size, 2)
  assert.ok(prefs.set('sidebar', true))
  assert.equal(entries.get('dsh-xiaozhi-dive.preferences.v1.sidebar'), 'true')
  assert.equal(entries.get(legacy + 'sidebar'), 'false')
  target.notify(legacy + 'sidebar')
  assert.ok(prefs.get().sidebar)
  entries.set(legacy + 'floating', 'false')
  target.notify(legacy + 'floating')
  assert.equal(prefs.get().floating, false)
  prefs.dispose()
})

test('one scoped override tracks just the two client entries and restores them on unload', () => {
  const { host, entries } = storage()
  entries.set('dsh-xiaozhi-dive.preferences.v1.sidebar', 'false')
  const prefs = createPreferences(host())
  const events: unknown[] = []
  const unbind = bindPreferences(
    {},
    {
      controlVisibility(initial) {
        events.push(['attach', initial])
        return {
          update: (value) => {
            events.push(['update', value])
          },
          dispose: () => {
            events.push('dispose')
          },
        }
      },
    },
    prefs,
  )
  prefs.set('composer', false)
  prefs.set('reports', false)
  prefs.set('fastDesktop', false)
  prefs.set('floating', false)
  prefs.set('sidebar', true)
  unbind()
  assert.equal(prefs.set('sidebar', false), false)
  assert.deepEqual(events, [
    ['attach', { sidebar: false, floating: true }],
    ['update', { sidebar: false, floating: false }],
    ['update', { sidebar: true, floating: false }],
    'dispose',
  ])
})

test('the input button stays unregistered on fresh installs and upgrades until explicitly enabled', () => {
  const oldDive = 'dsh-xiaozhi-dive.preferences.v1.composer'
  const oldSkydive = 'dsh-xiaozhi-skydive.preferences.v1.composer'
  for (const old of [[], [oldDive], [oldSkydive], [oldDive, oldSkydive]]) {
    const { host, entries } = storage()
    for (const key of old) entries.set(key, 'true')
    const first = host()
    const prefs = createPreferences(first)
    const events: string[] = []
    const stop = bindComposerSlot(prefs, () => {
      events.push('register')
      return () => events.push('unregister')
    })
    assert.deepEqual(prefs.get(), defaults)
    first.notify(oldDive)
    first.notify(oldSkydive)
    prefs.set('floating', false)
    prefs.set('floating', true)
    assert.deepEqual(events, [])
    assert.ok(prefs.set('composer', true))
    prefs.set('sidebar', false)
    prefs.set('reports', false)
    assert.deepEqual(events, ['register'])
    const reopened = createPreferences(host())
    assert.equal(reopened.get().composer, true)
    assert.ok(reopened.set('composer', false))
    first.notify('dsh-xiaozhi-dive.preferences.v2.composer')
    assert.deepEqual(events, ['register', 'unregister'])
    assert.deepEqual(prefs.get(), { ...defaults, sidebar: false, reports: false })
    for (const key of old) assert.equal(entries.get(key), 'true')
    stop()
    prefs.set('composer', true)
    assert.equal(events.length, 2)
    reopened.dispose()
    prefs.dispose()
  }
})

test('an opted-in shortcut registers once and is removed on slot disposal', () => {
  const { host } = storage()
  const prefs = createPreferences(host())
  prefs.set('composer', true)
  let slots = 0
  const stop = bindComposerSlot(prefs, () => {
    slots++
    return () => {
      slots--
    }
  })
  assert.equal(slots, 1)
  prefs.set('composer', false)
  assert.equal(slots, 0)
  prefs.set('composer', true)
  assert.equal(slots, 1)
  stop()
  stop()
  assert.equal(slots, 0)
  prefs.dispose()
})

test('defaults hide the composer without writing to the Xiaozhi client settings', () => {
  const { host, entries } = storage()
  entries.set('xiaozhi-client.call.v1', '{"floating":false}')
  const prefs = createPreferences(host())
  assert.deepEqual(prefs.get(), defaults)
  assert.ok(Object.isFrozen(prefs.get()))
  assert.equal(entries.size, 1)
  const events: Readonly<Preferences>[] = []
  const off = prefs.subscribe((value) => events.push(value))
  assert.equal(prefs.set('sidebar', false), true)
  assert.equal(prefs.set('sidebar', false), true)
  assert.deepEqual(events, [{ ...defaults, sidebar: false }])
  assert.ok(prefs.get().floating)
  off()
  prefs.set('reports', false)
  assert.equal(events.length, 1)
  prefs.dispose()
  const restored = createPreferences(host())
  assert.deepEqual(restored.get(), { ...defaults, sidebar: false, reports: false })
  assert.equal(entries.get('xiaozhi-client.call.v1'), '{"floating":false}')
  restored.dispose()
})

test('two DSH windows preserve independent edits and observe reset without echoing changes', () => {
  const { host, entries } = storage()
  const a = host(),
    b = host()
  const first = createPreferences(a),
    second = createPreferences(b)
  const events: Readonly<Preferences>[] = []
  first.subscribe((v) => events.push(v))
  first.set('composer', true)
  second.set('floating', false)
  const [composer, floating] = [...entries.keys()]
  b.notify(composer)
  a.notify('another-app')
  assert.equal(events.length, 1)
  a.notify(floating)
  a.notify(floating)
  assert.equal(events.length, 2)
  assert.deepEqual(first.get(), { ...defaults, composer: true, floating: false })
  assert.deepEqual(second.get(), first.get())
  entries.clear()
  a.notify(null)
  assert.deepEqual(first.get(), defaults)
  assert.equal(entries.size, 0)
  second.dispose()
  b.notify(null)
  assert.equal(second.get().floating, false)
  assert.equal(second.set('sidebar', false), false)
  assert.equal(entries.size, 0)
  first.dispose()
})

test('desktop routing reads the saved switch before cross-window notifications and rejects malformed values', () => {
  const { host, entries, failures } = storage()
  const a = host(),
    b = host()
  const key = 'dsh-xiaozhi-dive.preferences.v1.fastDesktop'
  const first = createPreferences(a),
    second = createPreferences(b)
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: b.localStorage })
    assert.equal(preferFastDesktop(), true)
    assert.equal(first.set('fastDesktop', false), true)
    assert.equal(entries.get(key), 'false')
    assert.equal(second.get().fastDesktop, true)
    assert.equal(preferFastDesktop(), false)
    b.notify(key)
    assert.equal(second.get().fastDesktop, false)
    assert.ok(second.set('fastDesktop', true))
    assert.equal(preferFastDesktop(), true)
    for (const invalid of ['invalid', '1', 'TRUE', '', 'true ']) {
      entries.set(key, invalid)
      b.notify(key)
      assert.equal(second.get().fastDesktop, false)
      assert.equal(preferFastDesktop(), false)
    }
    entries.delete(key)
    b.notify(null)
    assert.equal(second.get().fastDesktop, true)
    assert.equal(preferFastDesktop(), true)
    failures.read = true
    assert.equal(preferFastDesktop(), false)
    failures.read = false
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw Error('blocked')
      },
    })
    assert.equal(preferFastDesktop(), false)
    Reflect.deleteProperty(globalThis, 'localStorage')
    assert.equal(preferFastDesktop(), false)
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
    first.dispose()
    second.dispose()
  }
})

test('storage failure falls back to normal planning, preserves other choices and permits retry', () => {
  const { host, failures, entries } = storage()
  const scope = host()
  const prefs = createPreferences(scope)
  prefs.set('reports', false)
  const previous = prefs.get()
  failures.write = true
  assert.equal(prefs.set('reports', true), false)
  assert.equal(prefs.get(), previous)
  failures.read = true
  scope.notify(null)
  assert.deepEqual(prefs.get(), { ...previous, fastDesktop: false })
  failures.write = failures.read = false
  assert.equal(prefs.set('reports', true), true)
  assert.deepEqual(prefs.get(), defaults)
  prefs.set('sidebar', false)
  const [reports] = [...entries.keys()]
  entries.set(reports, 'invalid')
  scope.notify(reports)
  assert.deepEqual(prefs.get(), { ...defaults, sidebar: false })
  prefs.dispose()
})

test('settings keep old clients compatible, translate live and roll back failed saves', () => {
  const { host, failures } = storage()
  const prefs = createPreferences(host())
  for (const mode of ['legacy', 'external', 'embedded']) {
    const embedded = mode === 'embedded'
    const modern = mode !== 'legacy'
    const serviceEvents: string[] = []
    const nodes = new Map<string, HTMLInputElement>()
    const element = (id: string) => {
      if (!nodes.has(id)) nodes.set(id, { disabled: false, hidden: true } as HTMLInputElement)
      return nodes.get(id)!
    }
    const shadowRoot = { innerHTML: '', getElementById: element, replaceChildren: () => nodes.clear() }
    let cleanup = () => {}
    let changeLanguage = () => {}
    let index = -1
    const react = {
      createElement: () => null,
      useRef: () => ({ current: { shadowRoot } }),
      useEffect(fn: () => () => void) {
        cleanup = fn()
      },
    } as unknown as Parameters<typeof settingsComponent>[0]
    const Settings = settingsComponent(
      react,
      {
        text(key, table) {
          assert.equal(table?.[key]?.length, 8)
          return index < 0 ? key : table![key][index]
        },
        current: () => 'zh',
        subscribe(fn) {
          changeLanguage = fn
          return () => {}
        },
        bind: () => () => {},
      },
      prefs,
      modern,
      embedded
        ? {
            mount(host, open) {
              assert.equal(host, element('client-controls'))
              serviceEvents.push('mount')
              open()
              return () => serviceEvents.push('dispose')
            },
            open() {
              serviceEvents.push('open')
            },
          }
        : undefined,
    )
    Settings({ close: () => serviceEvents.push('close') })
    const markup = shadowRoot.innerHTML
    const ids = Array.from(markup.matchAll(/ id="([^"]+)"/gu), ([, id]) => id)
    assert.equal(new Set(ids).size, ids.length)
    const rows = Array.from(markup.matchAll(/<label>([\s\S]*?)<\/label>/gu), ([, row]) => row)
    const expected = Object.keys(defaults).filter((key) => !embedded || key !== 'sidebar')
    assert.equal(rows.length, expected.length)
    assert.equal(ids.includes('sidebar'), !embedded)
    assert.equal(ids.includes('client-service'), embedded)
    if (embedded) assert.equal(element('client-title').textContent, '小智客户端服务')
    for (const [i, key] of expected.entries()) {
      const row = rows[i]
      const note = key === 'reports' ? 'reportNote' : key === 'fastDesktop' ? 'desktopNote' : 'intro'
      assert.match(row, /<svg [^>]*aria-hidden="true"/u)
      assert.ok(row.includes(`<span id="${key}-title">`))
      assert.ok(row.includes(`role="switch" id="${key}" aria-labelledby="${key}-title"`))
      assert.ok(row.includes(`aria-describedby="${note}"`) && ids.includes(note))
    }
    assert.equal(element('intro').textContent!.includes('0.6.9'), !modern)
    if (!embedded) assert.equal(element('sidebar').disabled, !modern)
    assert.equal(element('floating').disabled, !modern)
    assert.equal(element('composer').disabled, false)
    assert.equal(element('composer').checked, false)
    assert.equal(element('reports').disabled, false)
    assert.equal(element('fastDesktop-title').textContent, '优先快速操作电脑')
    assert.equal(
      element('desktopNote').textContent,
      '明确的操作优先使用本地步骤。关闭后由 DSH 模型规划。两种方式均沿用 DSH 授权。',
    )
    const desktop = element('fastDesktop')
    assert.equal(desktop.disabled, false)
    assert.equal(desktop.checked, true)
    desktop.checked = false
    desktop.onchange!(new Event('change'))
    assert.equal(prefs.get().fastDesktop, false)
    assert.ok(prefs.set('fastDesktop', true))
    assert.equal(desktop.checked, true)
    for (index = 0; index < 8; index++) {
      changeLanguage()
      for (const key of expected) assert.ok(element(key + '-title').textContent)
      if (embedded) assert.ok(element('client-title').textContent)
      assert.ok(element('reportNote').textContent)
      assert.match(element('desktopNote').textContent!, /DSH/)
    }
    failures.write = true
    const choice = element('reports')
    choice.checked = false
    choice.onchange!(new Event('change'))
    assert.equal(choice.checked, true)
    assert.equal(element('error').hidden, false)
    failures.write = false
    choice.checked = false
    choice.onchange!(new Event('change'))
    assert.equal(prefs.get().reports, false)
    assert.equal(element('error').hidden, true)
    cleanup()
    assert.deepEqual(serviceEvents, embedded ? ['mount', 'close', 'open', 'dispose'] : [])
    prefs.set('reports', true)
    assert.equal(nodes.size, 0)
  }
  prefs.dispose()
})
