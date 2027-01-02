// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { locales, lookup, type Language } from '#core/locale/report.ts'
import { bindVisionSetting, visionSetting } from '../src/dsh/vision-settings.ts'
import { choiceKey } from '../src/dsh/vision-choice.ts'

const model = { key: 'ab'.repeat(16), label: 'local / <vision>' }
type Model = typeof model
function setup(initial = 'controls', fallback = false) {
  const elements = new Map<string, HTMLButtonElement>()
  const options: HTMLOptionElement[] = []
  for (const [, id] of visionSetting.matchAll(/ id="([^"]+)"/gu)) {
    assert.ok(!elements.has(id), id)
    elements.set(id, {
      hidden: false,
      disabled: false,
      textContent: '',
      replaceChildren(...next: HTMLOptionElement[]) {
        options.splice(0, options.length, ...next)
      },
    } as unknown as HTMLButtonElement)
  }
  function el(key: string) {
    const node = elements.get('vision-' + key)
    assert.ok(node, key)
    return node
  }
  const events = new EventTarget()
  const root = {
    ownerDocument: {
      createElement(tag: string) {
        assert.equal(tag, 'option')
        return { textContent: '', value: '' }
      },
    },
    getElementById(id: string) {
      return elements.get(id)
    },
  } as unknown as ShadowRoot
  const state = {
    key: initial,
    fallback,
    permissions: [] as [string, boolean][],
    saves: [] as string[],
    signals: [] as AbortSignal[],
    allow: true,
    request: async (): Promise<Model[]> => [model],
    lang: 'zh' as Language,
  }
  const panel = bindVisionSetting(
    root,
    {
      text(key, table) {
        const row = table?.[key]
        assert.ok(row && row.length === 8 && row.every((value) => value.trim()), key)
        return lookup(state.lang, table!, key)
      },
    },
    {
      readChoice() {
        return state.key
      },
      saveChoice(key) {
        state.saves.push(key)
        if (state.allow) {
          if (key !== state.key) state.fallback = false
          state.key = key
        }
        return state.allow
      },
      fallbackAllowed(key) {
        return state.key === key && state.fallback
      },
      setFallback(key, enabled) {
        state.permissions.push([key, enabled])
        assert.equal(key, state.key)
        if (state.allow) state.fallback = enabled
        return state.allow
      },
      choices(signal) {
        state.signals.push(signal)
        return state.request()
      },
    },
    events,
  )
  panel.translate()
  return {
    panel,
    state,
    options,
    el,
    load: () => el('load').onclick!(new Event('click') as PointerEvent),
    change: (key: string) => {
      const select = el('choice')
      select.value = key
      select.onchange!(new Event('change'))
    },
    review: (key: string) => {
      const select = el('fallback')
      select.value = key
      select.onchange!(new Event('change'))
    },
    sync: (key: string | null = choiceKey) =>
      events.dispatchEvent(Object.assign(new Event('storage'), { key })),
  }
}

test('只读窗口设置支持九种界面语言，翻译和初始化均不读取模型目录', () => {
  const { panel, state, el } = setup()
  assert.doesNotMatch(visionSetting, /<label|type="checkbox"/)
  assert.match(visionSetting, /aria-describedby="vision-scope vision-privacy"/)
  assert.equal(el('choice').value, 'controls')
  assert.equal(el('review').hidden, true)
  assert.equal(el('fallback').disabled, true)
  assert.equal(el('fallback').value, 'off')
  assert.match(visionSetting, /aria-labelledby="vision-fallbackTitle" aria-describedby="vision-reviewNote"/)
  assert.match(el('scope').textContent!, /只读.*绘图.*先查控件/)
  assert.match(el('scope').textContent!, /按名称定位最多 3 个控件/)
  assert.match(visionSetting, /value="controls"><\/option><option id="vision-ocr" value="ocr">/)
  assert.match(el('privacy').textContent!, /确认在本机.*云端.*发送/)
  assert.match(el('reviewNote').textContent!, /不确定.*同一张截图.*云端.*不会加入主对话/)
  const names = new Set<string>()
  for (const lang of locales) {
    state.lang = lang
    panel.translate()
    names.add(el('title').textContent!)
    for (const key of [
      'auto',
      'controls',
      'ocr',
      'dialogue',
      'saved',
      'scope',
      'privacy',
      'load',
      'error',
      'fallbackTitle',
      'off',
      'dsh',
      'reviewNote',
    ])
      assert.ok(el(key).textContent?.trim())
    assert.equal(el('choice').value, 'controls')
  }
  assert.equal(names.size, 9)
  assert.deepEqual(state.saves, [])
  assert.deepEqual(state.signals, [])
  panel.dispose()
})

test('本机 OCR 仅按需启用，九种语言均说明范围，切换与跨窗口同步不请求模型', () => {
  const { panel, state, el, change, sync } = setup()
  const original = el('privacy').textContent
  change('ocr')
  assert.equal(state.key, 'ocr')
  assert.equal(el('review').hidden, true)
  assert.equal(el('fallback').disabled, true)
  assert.equal(el('saved').hidden, true)
  assert.match(
    el('privacy').textContent!,
    /找不到控件或缺少位置.*DSH 已授权.*本机.*本次任务.*短暂缓存.*不会自动发给模型/,
  )
  const notes = new Set<string>()
  for (const lang of locales) {
    state.lang = lang
    panel.translate()
    notes.add(el('privacy').textContent!)
    assert.match(el('privacy').textContent!, /DSH/u)
    assert.match(el('scope').textContent!, /3/u)
    assert.match(el('ocr').textContent!, /OCR/u)
    assert.equal(el('choice').value, 'ocr')
  }
  assert.equal(notes.size, 9)
  state.lang = 'zh'
  state.key = 'controls'
  sync()
  assert.equal(el('privacy').textContent, original)
  state.key = 'ocr'
  sync()
  assert.equal(el('choice').value, 'ocr')
  assert.match(el('privacy').textContent!, /短暂缓存/)
  assert.deepEqual(state.saves, ['ocr'])
  assert.deepEqual(state.signals, [])
  assert.deepEqual(state.permissions, [])
  panel.dispose()
})

test('手动加载模型，名称只进入文本节点，选择来自其他窗口时不回写', async () => {
  const { panel, state, el, options, change, load, sync } = setup()
  await load()
  assert.equal(state.signals.length, 1)
  assert.equal(options.length, 1)
  assert.equal(options[0].value, model.key)
  assert.equal(options[0].textContent, model.label)
  assert.equal(options[0].innerHTML, undefined)
  assert.equal(el('models').hidden, false)
  assert.equal(el('choice').value, 'controls')
  change(model.key)
  assert.equal(state.key, model.key)
  state.key = 'controls'
  sync('other')
  assert.equal(el('choice').value, model.key)
  sync()
  assert.equal(el('choice').value, 'controls')
  state.key = 'auto'
  sync(null)
  assert.equal(el('choice').value, 'auto')
  assert.deepEqual(state.saves, [model.key])
  panel.dispose()
  state.key = 'dialogue'
  sync()
  assert.equal(el('choice').value, 'auto')
  assert.equal(el('choice').onchange, null)
  assert.equal(el('fallback').onchange, null)
  assert.equal(el('load').onclick, null)
})

test('具体首选模型才可授权复核，切换模型或选择内置模式后重置', async () => {
  const { panel, state, el, change, review, load } = setup()
  const second = { key: 'cd'.repeat(16), label: 'other / vision' }
  state.request = async () => [model, second]
  await load()
  assert.equal(el('review').hidden, true)
  change(model.key)
  assert.equal(el('review').hidden, false)
  assert.equal(el('fallback').disabled, false)
  assert.equal(el('fallback').value, 'off')
  review('dsh')
  assert.equal(el('fallback').value, 'dsh')
  state.lang = 'en'
  panel.translate()
  assert.equal(el('fallback').value, 'dsh')
  assert.match(el('reviewNote').textContent!, /cloud/)
  change(second.key)
  assert.equal(el('fallback').value, 'off')
  review('dsh')
  for (const mode of ['controls', 'ocr', 'auto', 'dialogue']) {
    change(mode)
    assert.equal(el('review').hidden, true)
    assert.equal(el('fallback').disabled, true)
    assert.equal(el('fallback').value, 'off')
    review('dsh')
    assert.equal(state.fallback, false)
  }
  assert.deepEqual(state.permissions, [
    [model.key, true],
    [second.key, true],
  ])
  panel.dispose()
})

test('首选模型不变时同步其他窗口的复核授权，保存失败还原实际状态', async () => {
  const { panel, state, el, review, load, sync } = setup(model.key)
  await load()
  state.fallback = true
  sync('other')
  assert.equal(el('fallback').value, 'off')
  sync()
  assert.equal(el('fallback').value, 'dsh')
  assert.deepEqual(state.permissions, [])
  state.allow = false
  review('off')
  assert.equal(el('fallback').value, 'dsh')
  assert.equal(el('error').hidden, false)
  state.allow = true
  review('off')
  assert.equal(el('fallback').value, 'off')
  assert.equal(el('error').hidden, true)
  state.allow = false
  review('dsh')
  assert.equal(el('fallback').value, 'off')
  assert.equal(el('error').hidden, false)
  state.key = 'controls'
  review('dsh')
  assert.equal(el('review').hidden, true)
  assert.equal(el('choice').value, 'controls')
  assert.deepEqual(state.permissions, [
    [model.key, false],
    [model.key, false],
    [model.key, true],
  ])
  panel.dispose()
})

test('目录未加载或缺失时仍可关闭已保存的复核，不可为未知模型开启', async () => {
  const { panel, state, el, review, load, sync } = setup(model.key, true)
  assert.equal(el('review').hidden, false)
  assert.equal(el('fallback').disabled, false)
  assert.equal(el('fallback').value, 'dsh')
  review('off')
  assert.equal(el('fallback').disabled, true)
  assert.match(el('status').textContent!, /请先加载/)
  review('dsh')
  assert.equal(el('fallback').value, 'off')
  state.request = async () => []
  await load()
  review('dsh')
  assert.equal(el('fallback').disabled, true)
  state.fallback = true
  sync()
  assert.equal(el('fallback').disabled, false)
  review('off')
  assert.equal(el('fallback').disabled, true)
  assert.deepEqual(state.permissions, [
    [model.key, false],
    [model.key, false],
  ])
  panel.dispose()
})

test('已选模型不在目录时保留设置，拒绝未知值与存储失败，不替用户切换服务', async () => {
  const { panel, state, el, change, load } = setup(model.key)
  assert.equal(el('choice').value, model.key)
  assert.equal(el('saved').hidden, false)
  state.request = async () => []
  await load()
  assert.match(el('status').textContent!, /不在列表/)
  assert.equal(el('models').hidden, true)
  change('12'.repeat(16))
  assert.deepEqual(state.saves, [])
  assert.equal(el('choice').value, model.key)
  state.allow = false
  change('dialogue')
  assert.equal(el('choice').value, model.key)
  assert.equal(el('error').hidden, false)
  state.allow = true
  change('controls')
  assert.equal(el('choice').value, 'controls')
  assert.equal(el('saved').hidden, true)
  assert.equal(el('error').hidden, true)
  assert.match(el('status').textContent!, /没有可用/)
  change('dialogue')
  assert.equal(state.key, 'dialogue')
  panel.dispose()
})

test('加载失败不泄露错误内容，重试时只使用最新偏好，不自动选择模型', async () => {
  const { state, el, panel, load, sync } = setup()
  state.request = async () => {
    throw Error('private provider URL')
  }
  await load()
  assert.match(el('status').textContent!, /失败/)
  assert.doesNotMatch(el('status').textContent!, /private/)
  assert.equal(el('load').disabled, false)
  const next = Promise.withResolvers<Model[]>()
  state.request = () => next.promise
  const request = load()
  assert.equal(el('load').disabled, true)
  await load()
  assert.equal(state.signals.length, 2)
  state.key = model.key
  sync()
  assert.equal(el('saved').hidden, false)
  next.resolve([model])
  await request
  assert.equal(el('choice').value, model.key)
  assert.equal(el('saved').hidden, true)
  assert.equal(el('load').disabled, false)
  assert.deepEqual(state.saves, [])
  panel.dispose()
})

test('设置卸载会中止目录请求，迟到的结果不会重新渲染', async () => {
  const { state, options, panel, load } = setup()
  const next = Promise.withResolvers<Model[]>()
  state.request = () => next.promise
  const request = load()
  panel.dispose()
  assert.equal(state.signals[0].aborted, true)
  next.resolve([model])
  await request
  assert.equal(options.length, 0)
  assert.deepEqual(state.saves, [])
})
