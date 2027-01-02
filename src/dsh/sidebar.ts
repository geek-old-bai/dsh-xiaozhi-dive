// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { PanelOptions, ClientLocale } from '#client-ui'
import type { DiveUIBridge } from '../extensions.ts'
import { available, type SessionApi } from './api.ts'
import { NativeDialogue } from './native-dialogue.ts'
import { SidebarSpeech } from './voice-clauses.ts'
import { classifyWithSession, useIntentModel } from './intent-client.ts'
import { uiText } from '../localization.ts'
import { glyph } from './sidebar-icons.ts'
import css from './sidebar.css'

export function sidebar(
  api: Partial<SessionApi>,
  locale: ClientLocale,
  opened: (open: () => void, refresh: () => void, openAssistant: () => void) => () => void,
  lifetime: AbortSignal,
  extensions?: DiveUIBridge,
): NonNullable<PanelOptions['render']> {
  return (root, panel, mountDefault) => {
    const { signal } = panel
    root.innerHTML = `<style>${css}</style>
    <section class="sky">
      <nav role="tablist" aria-label="XiaozhiDive">
        <button id="official" role="tab" aria-controls="client">${glyph('talk')}<span id="provider"></span></button>
        <button id="assistant" role="tab" aria-controls="tasks">${glyph('assistant')}<span data-i18n>DSH 助手</span></button>
      </nav>
      <div id="client" role="tabpanel" aria-labelledby="official"></div>
      <section id="tasks" role="tabpanel" aria-labelledby="assistant" hidden>
        <div class="activity">
          <header><strong data-i18n>工作会话</strong><button id="open"><span id="open-label"></span>${glyph('open')}</button></header>
          <div class="picker">${glyph('chat')}<select id="sessions"></select>${glyph('down')}</div>
          <section class="voice">
            <label><span data-i18n>关联 DSH</span><input type="checkbox" role="switch" id="link" aria-describedby="privacy"></label>
            <small data-i18n id="privacy">开启后，语音转写和脱敏摘要可能发给所选会话的模型。</small>
            <div class="row">
              <button id="call">${glyph('call')}${glyph('end')}<span id="call-label"></span></button>
              <button id="wake" hidden>${glyph('wake')}<span data-i18n>唤醒</span></button>
              <button id="interrupt" hidden>${glyph('interrupt')}<span data-i18n>打断</span></button>
            </div>
            <small id="speech" role="status"></small>
          </section>
          <section class="result" aria-live="polite">
            <header><strong data-i18n>DSH 最新进展</strong><span id="status"></span></header>
            <p id="progress"></p>
            <small id="notice"></small>
            <div id="empty">${glyph('wait')}<span id="hint"></span></div>
          </section>
        </div>
        <div class="compose">
          <div id="shortcuts"></div>
          <div class="box">
            <textarea id="draft" rows="3" maxlength="480" aria-describedby="storage"></textarea>
            <footer>
              <button id="stop">${glyph('stop')}<span data-i18n>停任务</span></button>
              <button id="next">${glyph('queue')}<span data-i18n>下一轮</span></button>
              <button id="send" aria-keyshortcuts="Control+Enter Meta+Enter"><span data-i18n>发给 DSH</span>${glyph('send')}</button>
            </footer>
          </div>
          <small data-i18n id="storage">消息使用所选工作区的模型，由 DSH 保存。</small>
        </div>
      </section>
    </section>`
    const el = <T extends HTMLElement = HTMLButtonElement>(id: string) => root.getElementById(id) as T
    const host = el<HTMLDivElement>('client')
    const list = el<HTMLSelectElement>('sessions')
    const voice = el<HTMLInputElement>('link')
    const draft = el<HTMLTextAreaElement>('draft')
    const t = (s: string) => uiText(locale, s)
    const labels = Array.from(root.querySelectorAll('[data-i18n]'), (el) => [el, el.textContent!] as const)
    let notice = ''
    function translate() {
      for (const [node, key] of labels) node.textContent = t(key)
      el('notice').textContent = t(notice)
      el('open-label').textContent = t('原会话 ↗').replace(' ↗', '')
      el('next').title = t('当前任务结束后发送')
      el('stop').title = t('仅停止当前 DSH 任务，保留小智通话')
      el('send').title =
        t('发给 DSH') + '  ·  ' + (/Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl + ') + 'Enter'
      draft.setAttribute('aria-label', t('直接给 DSH 发消息…'))
      list.setAttribute('aria-label', t('选择会话'))
    }
    translate()
    const unbind = locale.subscribe(() => {
      translate()
      refresh()
    })
    mountDefault(host)
    let current: NativeDialogue | undefined
    let turn: SidebarSpeech | undefined
    let id = ''
    let connected = false
    let sending = false
    let generations = 0
    let source: SessionApi['sessions'] | undefined
    let release: (() => void)[] = []
    const shortcuts = extensions?.mountDrafts(el('shortcuts'), draft, state)
    function note(text: string) {
      notice = text
      el('notice').textContent = t(text)
    }
    function displayProgress(text: string) {
      // Status is already announced by the badge. Omit the spoken lead-in here.
      el('progress').textContent = text.replace(/^(?:当前进展，|本轮已结束。)/u, '')
    }
    function state() {
      if (signal.aborted) return
      const stop = current?.cancelTask
      const status = current?.status ?? ''
      const assistant =
        status === 'idle' ||
        status === 'running' ||
        status === 'approval' ||
        status === 'sending' ||
        status === 'complete' ||
        status === 'cancelled' ||
        status === 'failed'
          ? status
          : 'unavailable'
      extensions?.update({
        assistant: connected ? assistant : 'unavailable',
        linked: connected && voice.checked,
      })
      const badge = el('status')
      badge.dataset.state = status
      const label = t(
        (
          {
            running: '进行中',
            complete: '已完成',
            approval: '等待确认',
            idle: '空闲',
            cancelled: '已停止',
            failed: '失败',
            sending: '发送中',
            unavailable: '未连接',
          } as Record<string, string>
        )[status] ?? status,
      )
      if (badge.textContent !== label) badge.textContent = label
      const hint = !connected
        ? list.disabled
          ? '等待 DSH 连接'
          : '选择会话后，在这里查看任务进展。'
        : status === 'approval'
          ? '请先在 DSH 原会话中处理待确认的请求。'
          : status === 'running' || status === 'sending'
            ? '正在等待 DSH 返回进展…'
            : '暂无任务摘要'
      if (el('hint').textContent !== t(hint)) el('hint').textContent = t(hint)
      list.title = list.selectedOptions[0]?.text ?? ''
      draft.disabled = !connected
      shortcuts?.sync()
      draft.placeholder = t(connected ? '直接给 DSH 发消息…' : '请先选择会话')
      el('stop').disabled = !stop || sending
      el('stop').onclick = () => {
        void stop?.()
      }
      el('open').disabled = !connected
      voice.disabled = !connected
      el('send').disabled = !connected || sending || !draft.value.trim()
      el('send').setAttribute('aria-busy', String(sending))
      el('next').disabled = el('send').disabled || status !== 'running'
      const s = panel.snapshot()
      el('call').classList.toggle('active', s.phase !== 'idle')
      el('call-label').textContent = t(s.phase === 'idle' ? '小智通话' : '挂断')
      el('interrupt').hidden = !(s.localReading || ['waiting', 'speaking'].includes(s.phase))
      el('wake').hidden = !s.armed || s.phase !== 'ready'
      el('provider').textContent = t(s.server.kind === 'selfHosted' ? '自建服务' : '小智官方')
      const speech = t(s.message || '') || (s.phase === 'hearing' ? t('正在听') : s.userText)
      if (el('speech').textContent !== speech) el('speech').textContent = speech
      el('assistant').classList.toggle('linked', voice.checked)
    }
    function detach() {
      generations++
      const old = current
      turn?.clear()
      current = turn = undefined
      connected = sending = voice.checked = false
      id = draft.value = list.value = ''
      old?.dispose()
      displayProgress('')
      note('')
      state()
    }
    async function select(target: string) {
      if (lifetime.aborted) return
      detach()
      if (!target || !available(api)) return
      id = target
      refresh()
      if (id !== target) return
      const session: NativeDialogue = new NativeDialogue(api, id, undefined, {
        visible: () =>
          !signal.aborted && current === session && root.host.isConnected && source === api.sessions,
        get classify() {
          return useIntentModel() ? classifyWithSession : undefined
        },
        stateChanged: state,
        onRoute(route) {
          if (current === session && turn && connected && !signal.aborted) extensions?.update({ route })
        },
        note,
        clarify: note,
        progress: (p) => {
          if (current === session) displayProgress(p?.summary ?? '')
        },
        excerpt: (p) => {
          if (current === session && p) displayProgress(p.text)
        },
        close: (_, cause) => {
          if (current !== session) return
          if (cause === 'manual') {
            panel.hangup()
            return
          }
          detach()
          note('当前会话不可用。')
        },
      })
      current = session
      note('正在核对当前 DSH 会话…')
      const ready = await session.connect()
      if (current !== session) return
      if (!ready) {
        detach()
        note('当前会话不可用。')
        return
      }
      connected = true
      displayProgress(session.sidebarProgress ?? '')
      note('')
      state()
    }
    function refresh() {
      if (signal.aborted) return
      if (source !== api.sessions) {
        for (const off of release) off()
        release = []
        detach()
        source = undefined
        if (available(api)) {
          source = api.sessions
          release.push(source.list.subscribe(refresh), api.workspaces.list.subscribe(refresh))
        }
      }
      list.disabled = !available(api)
      const choices = [new Option(t(list.disabled ? '等待 DSH 连接' : '选择会话'), '')]
      if (available(api)) {
        const workspaces = api.workspaces.list.getSnapshot()
        const { byId } = api.sessions.list.getSnapshot()
        for (const ws of workspaces.items)
          for (const key of ws.sessionIds) {
            const row = byId[key]
            if (!row || row.parentId || workspaces.archivedSessionIds?.includes(key)) continue
            const title = ws.title + ' / ' + (row.title || key.slice(0, 8))
            choices.push(new Option(row.running && key !== id ? '● ' + title : title, key))
          }
      }
      if (id && !choices.some((o) => o.value === id)) detach()
      list.replaceChildren(...choices)
      list.value = id
      state()
    }
    function show(tasks: boolean) {
      host.hidden = tasks
      el('tasks').hidden = !tasks
      for (const tab of ['official', 'assistant']) {
        const selected = (tab === 'assistant') === tasks
        el(tab).setAttribute('aria-selected', String(selected))
        el(tab).tabIndex = selected ? 0 : -1
      }
      if (tasks) refresh()
    }
    el('official').onclick = () => show(false)
    el('assistant').onclick = () => show(true)
    root.querySelector('nav')!.onkeydown = (event) => {
      if (el('assistant').hidden || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const tasks = event.key === 'End' || (event.key !== 'Home' && !host.hidden)
      show(tasks)
      el(tasks ? 'assistant' : 'official').focus()
    }
    el('open').onclick = () => {
      if (connected && id) api.uiWorkspace?.openSession(id)
    }
    list.onchange = () => void select(list.value)
    voice.onchange = () => {
      turn?.clear()
      turn = voice.checked ? new SidebarSpeech(panel.snapshot().phase) : undefined
      if (!turn) current?.revokeVoice()
      state()
    }
    let lastPhase = panel.snapshot().phase
    const unsubscribe = panel.subscribe((s) => {
      const changed = s.phase !== lastPhase
      lastPhase = s.phase

      state()
      const session = current
      if (!connected || !session || !turn) return
      if (changed && (s.phase === 'idle' || s.phase === 'connecting')) session.revokeVoice()
      const speech = turn
      speech.update(
        s,
        (fragment) => session.begin(fragment),
        (command) => {
          if (signal.aborted || current !== session || speech !== turn) return
          void session
            .official(command)
            .then((result) => {
              if (
                current === session &&
                speech === turn &&
                result === 'stopped' &&
                panel.snapshot().phase !== 'idle'
              )
                panel.interrupt()
            })
            .catch(() => {
              if (session === current && speech === turn) note('发送未确认，请先核对当前会话。')
            })
        },
      )
    })
    el('call').onclick = () => (panel.snapshot().phase === 'idle' ? void panel.start() : panel.hangup())
    el('interrupt').onclick = () => {
      turn?.clear()
      current?.revokeVoice()
      panel.interrupt()
    }
    el('wake').onclick = () => panel.wake()
    async function send(next: boolean) {
      if (!current || !connected || sending || !draft.value.trim()) return
      const generation = generations
      const raw = draft.value
      turn?.clear()
      sending = true
      state()
      try {
        const result = await current.submitText(raw, next)
        if (generation === generations && result === 'running' && draft.value === raw) draft.value = ''
      } finally {
        if (generation === generations) {
          sending = false
          state()
        }
      }
    }
    draft.oninput = state
    draft.onkeydown = (e) => {
      if (!e.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        void send(false)
      }
    }
    el('next').onclick = () => void send(true)
    el('send').onclick = () => void send(false)
    show(false)
    state()
    const off = opened(
      () => {
        show(false)
        host.shadowRoot?.querySelector<HTMLButtonElement>('#connection')?.click()
      },
      refresh,
      () => {
        if (signal.aborted || lifetime.aborted) return
        show(true)
        if (connected) draft.focus()
        else list.focus()
      },
    )
    // During a client call the base UI defers a renderer swap until hangup.
    // Revoke the DSH association immediately even when the call stays live.
    let released = false
    function releaseAssistant() {
      if (released) return
      released = true
      lifetime.removeEventListener('abort', releaseAssistant)
      if (!signal.aborted) {
        show(false)
        el('assistant').hidden = true
      }
      unsubscribe()
      shortcuts?.dispose()
      extensions?.update({ assistant: 'unavailable', linked: false })
      off()
      unbind()
      for (const dispose of release) dispose()
      detach()
    }
    lifetime.addEventListener('abort', releaseAssistant, { once: true })
    return releaseAssistant
  }
}
