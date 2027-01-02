// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { translation, localeOf, progressText } from './localization.ts'
import type * as React from 'react'
import {
  callSurface,
  hostOwnsEscape,
  promptCallBar,
  type CreatePortal,
  type PromptSeat,
} from './call-surface.ts'
import { simpleQuestion } from './dsh/dialogue.ts'
import { callRobot, callStateLabel } from './call-robot.ts'
import { attachCallPosition } from './call-position.ts'
import type { CallView } from './dsh/official-control.ts'
import { sessionPhones } from './dsh/session-phone.ts'
import type { DesktopPhone } from './desktop/phone.ts'
import { SessionMic } from './dsh/listen.ts'
import { modelTerm } from './dsh/model-term.ts'
import { liveControl, type LiveView } from './dsh/native-control.ts'
import type { SessionApi } from './dsh/api.ts'
import type { createPreferences } from './preferences.ts'

export type Insertion = { readonly start: number; readonly end: number; readonly draftRev: number }
export type DraftActions = {
  captureInsertion(): Insertion
  insertText(text: string, span: Insertion): boolean
  persistDraft(): void
}
export type ComposerProps = { sessionId: string; inputActions: DraftActions }

// No submit, session prompt, DOM editor access, clipboard or full draft replacement.
export function insertDictation(actions: DraftActions, span: Insertion, text: string) {
  const phrase = text.trim()
  if (!phrase) return false
  // A selection might contain a user's notes. Insert after it without deleting it.
  return applyEdit(actions, { ...span, start: span.end }, phrase)
}

function applyEdit(actions: DraftActions, at: Insertion, phrase: string) {
  try {
    if (!actions.insertText(phrase, at)) return false
  } catch {
    return false
  }
  try {
    actions.persistDraft()
  } catch {
    // The editor accepted the text. Never insert it a second time on a persistence failure.
  }
  return true
}

const labels = {
  off: '小智',
  pending: '准备中',
  ready: '请说话',
  hearing: '在听',
  recognizing: '识别中',
}

type Restore = { original: string; at: Insertion }
const idle = {
  phase: 'off' as SessionMic['phase'],
  note: '',
  pending: '',
  restore: undefined as Restore | undefined,
}

export function writeDictation(actions: DraftActions, before: Insertion, spoken: string) {
  const raw = spoken.trim()
  const edit = modelTerm(raw)
  const phrase = edit?.text ?? raw
  if (!insertDictation(actions, before, phrase)) return { inserted: false }
  if (edit) {
    // Offer reversal only for this insertion, never an earlier or subsequently edited draft.
    try {
      const after = actions.captureInsertion()
      if (
        after.draftRev === before.draftRev + 1 &&
        after.start === after.end &&
        after.end === before.end + phrase.length
      ) {
        const start = before.end + edit.index
        return {
          inserted: true,
          restore: { original: edit.original, at: { start, end: start + 2, draftRev: after.draftRev } },
        }
      }
    } catch {
      /* The editor may have been detached after accepting the text. */
    }
    return { inserted: true, corrected: edit.original }
  }
  return { inserted: true }
}

export function restoreTerm(actions: DraftActions, restore: Restore) {
  // DSH rejects the edit if the draft has changed since we placed "3D".
  return applyEdit(actions, restore.at, restore.original)
}

// The desktop call belongs to the robot. Only mount the optional input shortcut
// while requested so a hidden shortcut also leaves no slot in the DSH input bar.
export function bindComposerSlot(
  prefs: ReturnType<typeof createPreferences>,
  register: () => () => void,
) {
  let remove: (() => void) | undefined
  function sync({ composer }: { composer: boolean }) {
    if (composer) remove ??= register()
    else if (remove) {
      remove()
      remove = undefined
    }
  }
  sync(prefs.get())
  const unsubscribe = prefs.subscribe(sync)
  return () => {
    unsubscribe()
    sync({ composer: false })
  }
}

export function composerEntry(
  react: typeof React,
  core: XiaozhiDiveUI['xiaozhiClient'],
  api: Partial<SessionApi>,
  openDevice: () => void,
  robotStyles: string,
  createPortal: CreatePortal,
  prefs: ReturnType<typeof createPreferences>,
  desktop?: DesktopPhone,
) {
  const { createElement: h, useLayoutEffect, useRef, useState } = react
  const attachPhone = sessionPhones(core, api)
  function Composer({ inputActions, sessionId }: ComposerProps) {
    const lang = localeOf(core)
    const t = translation(core)
    const [, setLang] = useState(lang?.current())
    useLayoutEffect(() => lang?.subscribe(() => setLang(lang.current())), [lang])
    const [view, show] = useState(idle)
    const [official, setOfficial] = useState<CallView>()
    const [activation, showActivation] = useState(false)
    const [menu, setMenu] = useState(false)
    const options = react.useSyncExternalStore(prefs.subscribe, prefs.get)
    const expanded = useRef(false)
    useLayoutEffect(() => {
      if (!options.composer) {
        expanded.current = false
        setMenu(false)
      }
    }, [options.composer])
    const dial = useRef<() => void>(() => {})
    const interrupt = useRef<() => void>(() => {})
    const choose = (open: boolean) => {
      expanded.current = open
      setMenu(open)
    }
    const [live, setLive] = useState<LiveView>()
    const [small, compact] = useState(window.innerWidth < 760)
    const talk = useRef<() => void>(() => {})
    const read = useRef<() => void>(() => {})
    const anchor = useRef<HTMLSpanElement>(null)
    const callCard = useRef<HTMLSpanElement>(null)
    const [prompt, setPrompt] = useState<PromptSeat>()
    const actions = useRef(inputActions)
    useLayoutEffect(() => {
      actions.current = inputActions
    }, [inputActions])
    const inCall = !!official && !prompt
    useLayoutEffect(() => {
      if (!inCall || !callCard.current) return
      return attachCallPosition(callCard.current)
    }, [inCall])
    const trigger = useRef<() => void>(() => {})
    const discard = useRef<() => void>(() => {})
    const revert = useRef<() => void>(() => {})

    useLayoutEffect(() => {
      const element = anchor.current!
      const scope = new AbortController()
      const { signal } = scope
      let span: Insertion | undefined
      let correction: Restore | undefined
      let retry = ''
      let timer = 0
      const surface = callSurface(element, sessionId)
      const chat = element.closest<HTMLElement>('[data-conversation-session]') ?? element
      const visible = () => !signal.aborted && surface.current() === 'input'
      const inSession = (): boolean => !signal.aborted && surface.current(phone?.retainsWindow) !== 'hidden'
      const interaction = () => api.uiSession?.pendingInteractions.getSnapshot().get(sessionId)
      const clear = () => {
        window.clearTimeout(timer)
        span = undefined
        correction = undefined
        retry = ''
        if (!signal.aborted) {
          show(idle)
          showActivation(false)
          choose(false)
        }
      }
      const note = (text: string, pending = '', restore?: Restore) => {
        if (signal.aborted) return
        clear()
        retry = pending
        correction = restore
        show({ ...idle, note: text, pending, restore })
        timer = window.setTimeout(clear, pending ? 30000 : restore ? 15000 : 5000)
      }
      revert.current = () => {
        if (!visible() || !correction) return clear()
        const restored = restoreTerm(actions.current, correction)
        note(restored ? '已还原听写原词。' : '草稿已变动，未还原。请手动核对。')
      }
      const insert = (text: string) => {
        if (!visible() || !span) return clear()
        if (!text.trim()) return note('没有听清，请再选一次「本机听写」。')
        const result = writeDictation(actions.current, span, text)
        if (!result.inserted) return note('草稿有变化。点「插入」放到当前光标处，按 Esc 放弃。', text)
        if (result.restore) return note('已将“' + result.restore.original + '”改为 3D', '', result.restore)
        if (result.corrected) return note('已将“' + result.corrected + '”改为 3D，请核对。')
        note('已填入草稿，核对后发送。')
      }
      const mic = new SessionMic(core, {
        single: true,
        blocked: () => !visible(),
        review: () => undefined,
        interrupt: () => {},
        heard: insert,
        change(phase, reason) {
          if (signal.aborted) return
          if (reason) return note(reason)
          show({ ...idle, phase })
        },
      })
      const realtime = liveControl(
        core,
        api,
        sessionId,
        inSession,
        (v) => {
          if (!signal.aborted) setLive(v)
        },
        note,
      )
      const attached = desktop
        ? undefined
        : attachPhone(chat, sessionId, {
            live: inSession,
            render(v) {
              if (!signal.aborted) setOfficial(v)
            },
            notice(text, required) {
              note(text)
              if (required) {
                showActivation(true)
                window.clearTimeout(timer)
                timer = window.setTimeout(clear, 30000)
              }
            },
          })
      const phone = attached?.phone ?? {
        get active() {
          return !!desktop?.get().view
        },
        get retainsWindow() {
          return !!desktop?.get().view
        },
        interrupt: () => desktop?.interrupt(),
        toggle: () => {
          if (!desktop || sessionId !== desktop.get().sessionId) return
          if (desktop.get().view) desktop.hangup()
          else void desktop.primary()
        },
        close(_message: string, _activation: boolean, reason: string) {
          if (reason === 'manual' && desktop?.get().sessionId === sessionId) desktop.hangup()
        },
      }
      const sync = () => {
        const state = desktop?.get()
        if (!signal.aborted) setOfficial(state?.sessionId === sessionId ? state.view : undefined)
      }
      const detach = attached?.detach ?? desktop?.subscribe(sync)
      if (desktop) sync()
      dial.current = () => {
        if (mic.enabled || realtime.active || retry || !visible()) return
        clear()
        void phone.toggle()
      }
      interrupt.current = phone.interrupt
      const outside = (e: Event) => {
        if (expanded.current && !e.composedPath().includes(element)) choose(false)
      }
      document.addEventListener('pointerdown', outside, { signal, capture: true })
      document.addEventListener('focusin', outside, { signal, capture: true })
      talk.current = () => {
        if (phone.active) return
        if (mic.enabled || retry || !visible()) return
        clear()
        void realtime.toggle()
      }
      read.current = realtime.read
      const stop = (reason: 'session' | 'manual' | 'hidden' = 'manual') => {
        phone.close('', false, reason)
        realtime.close()
        mic.stop()
        clear()
      }
      discard.current = stop
      trigger.current = () => {
        if (phone.active) return
        if (mic.enabled || realtime.active || !visible()) return stop()
        const pending = retry
        clear()
        try {
          span = actions.current.captureInsertion()
        } catch {
          return note('输入框暂不可用，请稍后再试。', pending)
        }
        if (pending) return insert(pending)
        void mic.start().catch(() => mic.stop('启动听写失败，请检查本机语音设置。'))
      }
      const card = element.closest<HTMLElement>('[data-composer-card]')
      const onHide = () => {
        const mode = surface.current(phone.retainsWindow)
        if (mode === 'hidden') return stop(document.hidden ? 'hidden' : 'session')
        if (mode === 'prompt' && surface.seat) {
          // Only a one-shot draft belongs to the editor. Realtime voice
          // stays with the same session while DSH asks for input.
          mic.stop()
          if (!phone.active && !realtime.active) {
            if (span || retry || correction || expanded.current) clear()
            return
          }
          const seat = surface.seat
          const question = !!simpleQuestion(interaction(), sessionId)
          setPrompt((old) => (old?.seat === seat && old.question === question ? old : { seat, question }))
          return
        }
        setPrompt(undefined)
        // Float above the whole editor, including multi-line drafts and attachments.
        // Read geometry only. Never read text from the DSH editor.
        const anchorBox = element.getBoundingClientRect()
        const bounds = card?.getBoundingClientRect()
        compact(window.innerWidth < 760 || (bounds?.width ?? Infinity) <= 560)
        const cardTop = bounds?.top ?? anchorBox.top - 80
        const lift = Math.max(9, Math.min(anchorBox.top - 180, anchorBox.top - cardTop + 9))
        element.style.setProperty('--xz-call-lift', Math.round(lift) + 'px')
        // The split view clips at the chat column, even on a wide screen.
        // Recompute on right-pane / left sidebar changes, not just resizes.
        const left = Math.max(10, bounds?.left ?? 10)
        const end = Math.min(window.innerWidth - 10, bounds?.right ?? window.innerWidth - 10)
        const popupWidth = Math.min(window.innerWidth < 760 ? 237 : 298, Math.max(1, end - left))
        const right = Math.max(left, Math.min(end - popupWidth, anchorBox.right - popupWidth))
        element.style.setProperty('--xz-call-width', Math.floor(popupWidth) + 'px')
        element.style.setProperty(
          '--xz-call-shift',
          Math.round(anchorBox.right - right - popupWidth) + 'px',
        )
      }
      const observer = new ResizeObserver(onHide)
      observer.observe(element)
      if (card) observer.observe(card)
      if (surface.seat) observer.observe(surface.seat)
      const overlay = new MutationObserver(onHide)
      if (surface.fallback)
        overlay.observe(surface.fallback, { attributes: true, attributeFilter: ['style'] })
      const unsubscribe = api.uiSession?.pendingInteractions.subscribe(() => {
        if (phone.active || realtime.active) onHide()
      })
      document.addEventListener('visibilitychange', onHide, { signal })
      window.addEventListener('pagehide', () => stop('session'), { signal })
      window.addEventListener('resize', onHide, { signal })
      window.addEventListener(
        'keydown',
        (e) => {
          if (
            e.key !== 'Escape' ||
            (!mic.enabled &&
              !realtime.active &&
              !phone.active &&
              !expanded.current &&
              !retry &&
              !correction)
          )
            return
          if (!visible() || interaction() || hostOwnsEscape(e, sessionId)) return
          e.preventDefault()
          e.stopPropagation()
          if (expanded.current) return choose(false)
          stop()
        },
        { signal, capture: true },
      )
      return () => {
        scope.abort()
        observer.disconnect()
        overlay.disconnect()
        unsubscribe?.()
        detach?.()
        realtime.close()
        mic.stop()
        clear()
      }
    }, [sessionId])

    const active = view.phase !== 'off'
    const title = t(active ? '点一下或按 Esc 取消本次听写' : view.note || '本机听写，不会自动发送')
    const accent = 'var(--dsw-alias-state-business-primary, #386ce0)'
    const danger = 'var(--dsw-alias-state-error-primary, #c44949)'
    const muted = 'var(--dsw-alias-label-secondary, GrayText)'
    const radius = 'var(--dsw-radius-sm, 6px)'
    const seam = 'var(--dsw-radius-xs, 3px)'
    const selected =
      'var(--dsw-alias-state-business-tertiary, color-mix(in srgb, currentColor 10%, transparent))'
    const warn = 'color-mix(in srgb, currentColor 10%, transparent)'
    const icon = h(
      'svg',
      {
        viewBox: '0 0 24 24',
        width: 16,
        height: 16,
        stroke: 'currentColor',
        strokeWidth: 1.9,
        fill: 'none',
        strokeLinecap: 'round',
        'aria-hidden': true,
      },
      active
        ? h('rect', { x: 5, y: 5, width: 14, height: 14, rx: 3, fill: 'currentColor', stroke: 'none' })
        : h('path', {
            d: 'M9 5.5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6',
          }),
    )
    const keep = (event: React.MouseEvent) => event.preventDefault()
    const style: React.CSSProperties = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      height: 28,
      padding: '0 8px',
      gap: 4,
      borderRadius: radius,
      border: 'none',
      cursor: 'pointer',
      font: 'inherit',
      fontSize: 13,
      lineHeight: '20px',
      fontWeight: 500,
      whiteSpace: 'nowrap',
      color: active ? danger : 'var(--dsw-alias-label-primary, CanvasText)',
      backgroundColor: active ? warn : 'var(--dsw-specific-selector, ButtonFace)',
    }
    const brand: React.CSSProperties = {
      ...style,
      color: accent,
      backgroundColor: selected,
    }
    const popover: React.CSSProperties = {
      position: 'absolute',
      bottom: 'calc(100% + var(--xz-call-lift, 88px))',
      zIndex: 10,
      right: 'var(--xz-call-shift, 0px)',
      background: 'var(--dsw-alias-bg-layer-2, Canvas)',
      color: 'var(--dsw-alias-label-primary, CanvasText)',
      border: 0,
      borderRadius: 'var(--dsw-radius-lg, 12px)',
      padding: 10,
      boxShadow: 'var(--dsw-elevation-prominent, 0 3px 14px rgb(0 0 0 / 14%))',
      fontSize: 13,
      fontWeight: 400,
      lineHeight: 1.5,
      boxSizing: 'border-box',
      width: 'var(--xz-call-width, min(298px, calc(100vw - 20px)))',
      maxHeight: 'min(46vh, 360px)',
      overflowY: 'auto',
      whiteSpace: 'normal',
      overflowWrap: 'anywhere',
    }
    const headset = h(
      'svg',
      {
        viewBox: '0 0 24 24',
        width: 16,
        height: 16,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.85,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      official
        ? h('path', { d: 'M3 15q9-10 18 0l-3 3-4-2v-3h-4v3l-4 2z' })
        : h('path', {
            d: 'M3.5 14v-2a8.5 8.5 0 1 1 17 0v2M4 12h2a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2v-2a2 2 0 0 1 1-2M20 12h-2a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2v-2a2 2 0 0 0-1-2M19 18q0 3-6 3M11 21h2',
          }),
    )
    const stateLine = (label: string, value: string) =>
      value &&
      h(
        'span',
        {
          style: {
            display: 'block',
            marginTop: 5,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          },
          title: value,
        },
        h('span', { style: { color: muted, marginRight: 8 } }, label),
        value,
      )
    const item = (name: string, desc: string, fn: () => void) =>
      h(
        'button',
        {
          type: 'button',
          'aria-label': name,
          'aria-description': desc,
          onMouseDown: keep,
          onClick: fn,
          style: {
            ...style,
            display: 'block',
            height: 'auto',
            width: '100%',
            padding: '6px 8px',
            marginTop: 2,
            textAlign: 'left',
            backgroundColor: 'transparent',
            whiteSpace: 'normal',
          },
        },
        name,
        h('span', { style: { fontSize: 12, fontWeight: 400, color: muted, display: 'block' } }, desc),
      )
    // Keep the same conversation-bound controller mounted while speaking.
    // Removing the composer slot on a preference change would hang up.
    const visible = options.composer || (!desktop && !!official) || active || !!live || !!view.pending
    const idleControls = visible && !active && !live && !view.pending
    return h(
      'span',
      {
        ref: anchor,
        'data-xiaozhi-input': view.pending ? 'conflict' : view.phase,
        'data-xiaozhi-live': live?.phase ?? 'off',
        'data-xiaozhi-call': official?.phase ?? 'off',
        style: {
          display: visible ? 'inline-flex' : 'none',
          alignItems: 'center',
          gap: 2,
          position: 'relative',
          flex: 'none',
        },
      },
      idleControls &&
        h(
          'button',
          {
            type: 'button',
            onMouseDown: keep,
            onClick: () => dial.current(),
            'aria-pressed': !!official,
            'aria-label': official ? t('挂断') : t('小智通话'),
            title: official
              ? t('挂断') + ' · Esc'
              : lang?.current() === 'zh'
                ? '小智官方通话 · 可在小智设备的「智能体」里设置回执'
                : t('小智通话'),
            style: {
              ...brand,
              ...(official
                ? { color: danger, backgroundColor: warn }
                : { borderRadius: `${radius} ${seam} ${seam} ${radius}` }),
            },
          },
          headset,
          h(
            'span',
            { 'data-xz-label': '' },
            official
              ? official.phase === 'connecting'
                ? t('取消')
                : t('挂断')
              : small
                ? t('小智')
                : t('小智通话'),
          ),
        ),
      idleControls &&
        !official &&
        h(
          'button',
          {
            type: 'button',
            title: t('其他语音方式'),
            'aria-label': t('其他语音方式'),
            'aria-expanded': menu,
            onMouseDown: keep,
            onClick: () => choose(!menu),
            style: { ...brand, padding: '0 6px', borderRadius: `${seam} ${radius} ${radius} ${seam}` },
          },
          h(
            'svg',
            {
              width: 12,
              height: 12,
              viewBox: '0 0 12 12',
              'aria-hidden': true,
              style: { transform: menu ? 'rotate(180deg)' : undefined },
            },
            h('path', {
              d: 'M2 4.5 6 8l4-3.5',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 1.4,
              strokeLinecap: 'round',
            }),
          ),
        ),
      menu &&
        idleControls &&
        !official &&
        h(
          'span',
          {
            role: 'group',
            'aria-label': t('语音方式'),
            'data-xz-menu': '',
            style: {
              ...popover,
              padding: 4,
              background: 'var(--dsw-menu-surface-fill, var(--dsw-alias-bg-layer-2, Canvas))',
              backdropFilter: 'var(--dsw-menu-backdrop-filter, none)',
            },
          },
          h(
            'span',
            {
              style: {
                display: 'block',
                color: muted,
                fontSize: 12,
                fontWeight: 500,
                padding: '4px 8px 0',
              },
            },
            t('其他语音方式'),
          ),
          item(t('本机听写'), t('Windows 识别一句，填入草稿'), () => trigger.current()),
          item(t('本机实时'), t('Windows 识别，直接发给 DSH'), () => talk.current()),
          h(
            'span',
            {
              style: {
                display: 'block',
                fontSize: 12,
                color: muted,
                padding: '6px 8px 4px',
                borderTop: '1px solid var(--dsw-alias-border-l2, ButtonBorder)',
              },
            },
            t('以上两项均不连接小智官方。'),
          ),
        ),
      visible && h('style', { 'data-xz-motion': '' }, robotStyles),
      prompt &&
        (official || live) &&
        promptCallBar(
          h,
          createPortal,
          prompt,
          official,
          live,
          () => discard.current(),
          () => interrupt.current(),
          options.floating,
          t,
        ),
      official &&
        !prompt &&
        h(
          'span',
          {
            role: 'status',
            'aria-atomic': false,
            ref: callCard,
            'data-xz-card': '',
            style: { ...popover, paddingTop: 12 },
          },
          h(
            'span',
            { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: small ? 4 : 6 } },
            h(
              'span',
              {
                'data-xz-handle': '',
                role: 'group',
                tabIndex: 0,
                title: t('拖动通话卡片 · 双击归位'),
                'aria-label': t('移动小智通话卡片'),
                'aria-description': t('拖动或使用方向键移动，双击或按 Home 键放回输入框旁。'),
                style: { gap: small ? 5 : 8 },
              },
              options.floating && callRobot(h, official.robot, small),
              h(
                'span',
                { style: { minWidth: 0, lineHeight: 1.45 } },
                h('b', { style: { fontWeight: 600 } }, t('小智官方')),
                h(
                  'span',
                  { style: { display: 'block', fontSize: 12, fontWeight: 500, color: accent } },
                  callStateLabel(official.state, t),
                ),
              ),
            ),
            official.wakeNow &&
              h(
                'button',
                {
                  type: 'button',
                  onMouseDown: keep,
                  onClick: official.wakeNow,
                  title: t('唤醒后，说话会发给小智官方'),
                  'aria-label': t('点按唤醒'),
                  style: {
                    ...brand,
                    height: 25,
                    padding: '0 8px',
                    fontSize: 12,
                    marginLeft: 'auto',
                    flex: 'none',
                  },
                },
                t('点按唤醒'),
              ),
            official.stopFeedback &&
              h(
                'button',
                {
                  type: 'button',
                  onMouseDown: keep,
                  onClick: official.stopFeedback,
                  'aria-label': t('停止本机提示音，继续听你说话'),
                  title: t('停止本机提示音，继续听你说话'),
                  style: {
                    ...style,
                    height: 25,
                    padding: '0 7px',
                    fontSize: 12,
                    marginLeft: 'auto',
                    flex: 'none',
                    color: accent,
                  },
                },
                t('听我说'),
              ),
            ['speaking', 'waiting'].includes(official.phase) &&
              h(
                'button',
                {
                  type: 'button',
                  onMouseDown: keep,
                  onClick: () => interrupt.current(),
                  'aria-label': t('打断小智回答'),
                  style: { ...brand, height: 25, padding: '0 7px', fontSize: 12, marginLeft: 'auto' },
                },
                t('打断'),
              ),
            h(
              'button',
              {
                type: 'button',
                'data-xz-reset': '',
                title: t('放回输入框旁'),
                'aria-label': t('放回输入框旁'),
              },
              h(
                'svg',
                {
                  viewBox: '0 0 24 24',
                  width: 16,
                  height: 16,
                  fill: 'none',
                  stroke: 'currentColor',
                  strokeWidth: 1.85,
                  strokeLinecap: 'round',
                  strokeLinejoin: 'round',
                  'aria-hidden': true,
                },
                h('path', { d: 'M4.5 4v5h5M5 9a7.5 7.5 0 1 1 .5 7' }),
              ),
            ),
          ),
          official.hint &&
            h(
              'span',
              {
                style: {
                  display: 'block',
                  marginTop: 5,
                  fontSize: 12,
                  color: muted,
                  lineHeight: 1.6,
                  textWrap: 'pretty',
                },
              },
              t(official.hint),
            ),
          official.offer && official.me.length > 18
            ? h(
                'span',
                {
                  style: {
                    display: 'block',
                    marginTop: 5,
                    overflowY: 'auto',
                    maxHeight: 72,
                    whiteSpace: 'normal',
                    overflowWrap: 'anywhere',
                  },
                  title: official.me,
                },
                t('你') + '　',
                official.me,
              )
            : stateLine(t('你'), official.me),
          official.tool && stateLine('MCP', official.tool),
          stateLine(t('小智'), official.reply),
          official.excerpt &&
            h(
              'div',
              {
                'data-dsh-answer': official.excerpt.shared ? 'shared' : 'local',
                style: {
                  marginTop: 7,
                  padding: '7px 9px',
                  background:
                    'var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 5%, transparent))',
                  borderRadius: 'var(--dsw-radius-md, 9px)',
                  fontSize: 12,
                  lineHeight: 1.6,
                  whiteSpace: 'normal',
                },
              },
              h(
                'div',
                {
                  style: {
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 6,
                    marginBottom: 3,
                  },
                },
                h(
                  'b',
                  { style: { fontWeight: 600 } },
                  official.excerpt.progress
                    ? t('DSH 最新进展')
                    : official.excerpt.history
                      ? t('DSH 追问回答')
                      : t('DSH 结果摘要'),
                ),
                h(
                  'span',
                  { style: { color: muted } },
                  official.excerpt.shared ? t('已发给小智') : t('仅本机'),
                ),
                official.excerpt.play &&
                  h(
                    'button',
                    {
                      type: 'button',
                      onMouseDown: keep,
                      onClick: official.excerpt.play,
                      style: {
                        ...style,
                        marginLeft: 'auto',
                        height: 24,
                        fontSize: 12,
                        color: accent,
                        padding: '0 6px',
                      },
                    },
                    official.excerpt.reading ? t('停止朗读') : t('本机朗读'),
                  ),
              ),
              h(
                'div',
                { style: { maxHeight: 98, overflowY: 'auto', overflowWrap: 'anywhere' } },
                progressText(official.excerpt.text, t),
              ),
            ),
          official.preview?.items &&
            h(
              'div',
              {
                role: 'group',
                'aria-label': t(official.preview.edit ? '选择要修改的图片' : '选择要预览的作品'),
                style: {
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr)',
                  gap: 4,
                  marginTop: 6,
                  maxHeight: 134,
                  overflowY: 'auto',
                },
              },
              ...official.preview.items.map((item, i) =>
                h(
                  'button',
                  {
                    key: i,
                    type: 'button',
                    title: item.name,
                    'aria-label': official.preview?.edit
                      ? t('修改') + ' ' + (i + 1) + ' · ' + item.name
                      : t('预览') + ' ' + (i + 1) + ' · ' + item.name,
                    onClick: item.select,
                    onMouseDown: keep,
                    style: {
                      ...style,
                      display: 'block',
                      color: accent,
                      fontSize: 12,
                      textAlign: 'left',
                      backgroundColor: selected,
                      padding: '0 8px',
                      height: 28,
                      width: '100%',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    },
                  },
                  (official.preview?.edit ? t('修改') + ' ' : '') + (i + 1) + ' · ' + item.name,
                ),
              ),
            ),
          (!official.hint || official.task || official.offer || official.cancelTask) &&
            h(
              'span',
              {
                style: {
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  fontSize: 12,
                  lineHeight: 1.6,
                  marginTop: 5,
                  color: official.task ? accent : muted,
                },
              },
              h(
                'span',
                { style: { flex: '1 1 100px' } },
                t(official.task || '') ||
                  (['connecting', 'permission'].includes(official.phase)
                    ? t('语音发给小智官方，回执按设置分享脱敏短摘要。')
                    : official.me
                      ? t('正在核对当前 DSH 会话…')
                      : t('已连接当前 DSH · 试说“帮我打开”或“刚才的结果是什么？”')),
              ),
              official.cancelTask &&
                h(
                  'button',
                  {
                    type: 'button',
                    onMouseDown: keep,
                    onClick: official.cancelTask,
                    'aria-label': t('停止当前 DSH 任务'),
                    title: t('仅停止当前 DSH 任务，保留小智通话'),
                    style: {
                      ...style,
                      height: 26,
                      padding: '0 7px',
                      fontSize: 12,
                      flex: 'none',
                      color: danger,
                      backgroundColor: warn,
                    },
                  },
                  t('停任务'),
                ),
              official.offer &&
                h(
                  'button',
                  {
                    type: 'button',
                    onMouseDown: keep,
                    'aria-label': t('把刚才这句发给当前 DSH'),
                    title: t('只提交上方你说的话，保留编辑框草稿'),
                    onClick: () => {
                      void official.offer?.send()
                    },
                    style: {
                      ...brand,
                      height: 26,
                      padding: '0 8px',
                      fontSize: 12,
                      flex: 'none',
                      color: accent,
                    },
                  },
                  t('发给 DSH'),
                ),
            ),
        ),
      (active || view.pending) &&
        h(
          'button',
          {
            type: 'button',
            title,
            'aria-label': t(active ? '放弃听写' : '插入'),
            'aria-pressed': active,
            onMouseDown: keep,
            onClick: () => trigger.current(),
            style,
          },
          icon,
          t(view.pending ? '插入' : labels[view.phase]),
        ),
      live &&
        h(
          'button',
          {
            type: 'button',
            title: t('结束本机实时对话') + ' · Esc',
            'aria-label': t('结束本机实时对话'),
            'aria-pressed': true,
            onMouseDown: keep,
            onClick: () => talk.current(),
            style: { ...brand, color: danger, backgroundColor: warn },
          },
          icon,
          h('span', { 'data-xz-label': '' }, t('关麦')),
        ),
      view.pending &&
        h(
          'button',
          {
            type: 'button',
            'aria-label': t('放弃听写'),
            onMouseDown: keep,
            onClick: () => discard.current(),
            style: { ...style, padding: '0 6px' },
          },
          '×',
        ),
      !official &&
        !menu &&
        (view.note || active || live) &&
        h(
          'span',
          {
            role: 'status',
            style: {
              pointerEvents: 'none',
              position: 'absolute',
              zIndex: 4,
              bottom: 'calc(100% + 8px)',
              right: 0,
              padding: '7px 11px',
              fontSize: 12,
              lineHeight: 1.5,
              color: 'var(--dsw-alias-label-primary, CanvasText)',
              background: 'var(--dsw-alias-bg-layer-2, Canvas)',
              borderRadius: 'var(--dsw-radius-md, 9px)',
              boxShadow: 'var(--dsw-elevation-panel, 0 3px 14px rgb(0 0 0 / 9%))',
              width: 'max-content',
              maxWidth: 'min(235px, 48vw)',
              overflowWrap: 'anywhere',
              whiteSpace: 'normal',
            },
          },
          t(live?.label || view.note || labels[view.phase] + ' · 本机听写，不会自动发送'),
          live &&
            h(
              'button',
              {
                type: 'button',
                'aria-label': t(live.read ? '停止朗读' : '朗读'),
                'aria-pressed': live.read,
                title: t(live.read ? '停止朗读' : '随答随读'),
                onMouseDown: keep,
                onClick: () => read.current(),
                style: {
                  ...style,
                  pointerEvents: 'auto',
                  fontSize: 12,
                  padding: '0 7px',
                  height: 24,
                  marginLeft: 6,
                },
              },
              t(live.read ? '停读' : '朗读'),
            ),
          activation &&
            h(
              'button',
              {
                type: 'button',
                'aria-label': t('去激活'),
                onMouseDown: keep,
                onClick: () => {
                  discard.current()
                  openDevice()
                },
                style: {
                  ...style,
                  color: accent,
                  pointerEvents: 'auto',
                  padding: '0 9px',
                  marginLeft: 5,
                  height: 25,
                },
              },
              t('去激活'),
            ),
          view.restore &&
            h(
              'button',
              {
                type: 'button',
                'aria-label': t('还原'),
                title: t('还原') + ' · 3D',
                onMouseDown: keep,
                onClick: () => revert.current(),
                style: {
                  ...style,
                  pointerEvents: 'auto',
                  color: accent,
                  fontSize: 12,
                  padding: '0 8px',
                  height: 26,
                  marginLeft: 6,
                },
              },
              t('还原'),
            ),
          view.pending &&
            h(
              'div',
              {
                style: {
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  maxWidth: '100%',
                  fontWeight: 550,
                },
              },
              view.pending,
            ),
        ),
    )
  }
  return function Entry(props: ComposerProps) {
    const options = react.useSyncExternalStore(prefs.subscribe, prefs.get)
    if (desktop && !options.composer) return null
    const a = props.inputActions
    if (!props.sessionId || !a?.captureInsertion || !a.insertText) return null
    return h(Composer, { ...props, key: props.sessionId })
  }
}
