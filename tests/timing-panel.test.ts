// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { locales, lookup, type Language } from '#core/locale/report.ts'
import { bindTimingPanel, timingPanel } from '../src/dsh/timing-panel.ts'
import { DesktopTimings, desktopTimingKey } from '../src/dsh/desktop-timings.ts'

function fixture() {
  let lang: Language = 'zh'
  let focus = ''
  const nodes = new Map<string, HTMLButtonElement>()
  for (const [, id] of timingPanel.matchAll(/ id="([^"]+)"/gu)) {
    assert.ok(!nodes.has(id), id)
    nodes.set(id, {
      textContent: '',
      matches: (selector: string) => selector === ':focus' && focus === id,
      focus: () => {
        focus = id
      },
    } as HTMLButtonElement)
  }
  const el = (id: string) => {
    const node = nodes.get(id)
    assert.ok(node, id)
    return node
  }
  const data = new Map([['unrelated-setting', 'unchanged']])
  const store = {
    reads: 0,
    blocked: false,
    getItem(key: string) {
      this.reads++
      return data.get(key) ?? null
    },
    setItem(key: string, value: string) {
      if (this.blocked) throw Error('quota')
      data.set(key, value)
    },
  }
  const panel = bindTimingPanel(
    { getElementById: el },
    {
      current: () => lang,
      text(key, table) {
        const row = table?.[key]
        assert.ok(row && row.length === 8 && row.every((value) => value.trim()), key)
        const label = lookup(lang, table!, key)
        assert.equal(label === key, lang === 'zh', key)
        return label
      },
    },
    store,
  )
  panel.translate()
  const details = el('desktop-timings') as unknown as HTMLDetailsElement
  return {
    data,
    panel,
    store,
    el,
    show() {
      details.open = true
      details.ontoggle!(new Event('toggle') as ToggleEvent)
    },
    click(id: string) {
      el(id).onclick!(new Event('click') as PointerEvent)
    },
    switchTo(language: Language) {
      lang = language
      panel.translate()
    },
    record() {
      let t = 0
      const clock = new DesktopTimings(() => t, store)
      clock.submitted('private-session', 0)
      clock.started('private-session')
      clock.pending(true)
      t = 45
      clock.pending(false)
      t = 85
      clock.finish('completed')
    },
  }
}

test('诊断默认折叠，展开载入，刷新能区分耗时为零和未观测，清除不改变其他设置', () => {
  const { el, show, click, data, store, record, panel } = fixture()
  assert.match(timingPanel, /<details id="desktop-timings">/u)
  assert.match(timingPanel, /<summary>[\s\S]*id="timing-title"[\s\S]*<\/summary>/u)
  assert.match(timingPanel, /<table [^>]*aria-labelledby="timing-title" aria-describedby="timing-note"/u)
  assert.equal(store.reads, 0)
  show()
  assert.ok(el('timing-clear').disabled && el('timing-data').hidden)
  record()
  click('timing-refresh')
  assert.equal(el('timing-data').hidden, false)
  assert.equal(el('timing-clear').disabled, false)
  assert.match(el('timing-note').textContent!, /运行时间包含等待用户的时间/u)
  assert.equal(el('timing-waitingMs-p95').textContent, '45')
  assert.equal(el('timing-runMs-p50').textContent, '85')
  assert.equal(el('timing-totalMs-p50').textContent, '85')
  assert.equal(el('timing-toolMs-p95').textContent, '—')
  assert.equal(el('timing-modelStreamMs-p50').textContent, '—')
  assert.equal(el('timing-detail').hidden, false)
  assert.equal(el('timing-classifiedMs-p50').textContent, '0')
  assert.equal(el('timing-firstToolMs-p50').textContent, '—')
  assert.equal(el('timing-firstToolMs-n').textContent, '0')
  store.blocked = true
  el('timing-clear').focus()
  click('timing-clear')
  assert.ok(el('timing-clear').matches(':focus'))
  assert.equal(el('timing-retry').hidden, false)
  assert.equal(el('timing-data').hidden, false)
  store.blocked = false
  click('timing-clear')
  assert.ok(el('timing-refresh').matches(':focus'))
  assert.equal(el('timing-retry').hidden, true)
  assert.equal(el('timing-data').hidden, true)
  assert.deepEqual(
    [...data],
    [
      ['unrelated-setting', 'unchanged'],
      [desktopTimingKey, '[]'],
    ],
  )
  assert.equal(el('timing-runMs-p50').textContent, '—')
  assert.equal(el('timing-detail').hidden, true)
  panel.dispose()
  assert.equal(el('timing-refresh').onclick, null)
  assert.equal(el('timing-clear').onclick, null)
  assert.equal(el('desktop-timings').ontoggle, null)
})

test('九种语言下标题、说明、记录汇总和清空后的空状态随宿主语言变化', () => {
  const { el, show, record, switchTo, click } = fixture()
  show()
  const names = new Set<string>()
  for (const id of locales) {
    record()
    switchTo(id)
    names.add(el('timing-title').textContent!)
    const counts = el('timing-counts').textContent!
    assert.doesNotMatch(counts, /[{}]|private-session/u)
    assert.deepEqual(counts.match(/\d+/gu), ['1', '1', '0', '0', '0'])
    click('timing-clear')
    assert.ok(el('timing-counts').textContent)
    assert.notEqual(el('timing-counts').textContent, counts)
  }
  assert.equal(names.size, locales.length)
})
