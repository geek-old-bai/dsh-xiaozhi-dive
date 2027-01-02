// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type * as React from 'react'
import { callRobot, callStateLabel } from './call-robot.ts'
import type { CallView } from './dsh/official-control.ts'
import type { LiveView } from './dsh/native-control.ts'

export type CreatePortal = (child: React.ReactNode, container: Element) => React.ReactPortal
export type PromptSeat = { seat: HTMLElement; question: boolean }

/** The host hides only the resident composer during a chain takeover. Keep
 * a call scoped to that exact, still visible session. A pending request
 * alone is never enough to keep a hidden tab's microphone alive. */
export function callSurface(input: HTMLElement, sessionId: string) {
  const fallback = input.closest<HTMLElement>('[data-chain-overlay-fallback="conversation.composer"]')
  const seat = fallback?.closest<HTMLElement>('[data-composer-seat]')
  const chat = input.closest<HTMLElement>('[data-conversation-session]')
  const current = (retainingCall = false) => {
    if (
      (document.hidden && !retainingCall) ||
      !input.isConnected ||
      (chat && chat.dataset.conversationSession !== sessionId)
    )
      return 'hidden'
    if (input.getClientRects().length) return 'input'
    if (
      fallback?.style.display === 'none' &&
      seat &&
      chat?.contains(seat) &&
      seat.contains(input) &&
      seat.getClientRects().length
    )
      return 'prompt'
    return 'hidden'
  }
  return { current, seat, fallback }
}

const transient =
  'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], [role="listbox"], [data-approval-key], [popover]:not([data-xz-card])'
/** Let DSH and the IME handle their own dismissal. The draggable call
 * card itself uses a manual popover, so exclude it from host menus. */
export function hostOwnsEscape(event: KeyboardEvent, sessionId: string) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.repeat ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return true
  const target = event.target
  if (target instanceof Element) {
    const owner = target.closest<HTMLElement>('[data-conversation-session]')
    if (owner && owner.dataset.conversationSession !== sessionId) return true
    if (target.closest('.xterm, iframe, [inert]')) return true
  }
  for (const layer of document.querySelectorAll<HTMLElement>(transient)) {
    if (layer.getClientRects().length && getComputedStyle(layer).visibility === 'visible') return true
  }
  return false
}

/** A sibling of the prompt, never a child of its form. No access to the
 * host's question text, answer handlers, approval actions or focus. */
export function promptCallBar(
  h: typeof React.createElement,
  portal: CreatePortal,
  { seat, question }: PromptSeat,
  official: CallView | undefined,
  live: LiveView | undefined,
  hangup: () => void,
  interrupt: () => void,
  floating = true,
  t: (key: string) => string = (key) => key,
) {
  const state = official ? t('小智') + ' · ' + callStateLabel(official.state, t) : t('本机实时')
  const hint = t(question ? '可语音回答' : '请在 DSH 手动处理')
  const accent = 'var(--dsw-alias-state-business-primary, #386ce0)'
  const danger = 'var(--dsw-alias-state-error-primary, #c44949)'
  const action = (text: string, label: string, color: string, run: () => void) =>
    h(
      'button',
      {
        type: 'button',
        'aria-label': t(label),
        title: t(label),
        onClick: run,
        onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
        style: {
          flex: 'none',
          color,
          backgroundColor:
            color === accent
              ? 'var(--dsw-alias-state-business-tertiary, color-mix(in srgb, currentColor 10%, transparent))'
              : 'color-mix(in srgb, currentColor 10%, transparent)',
          font: 'inherit',
          fontWeight: 500,
          border: 'none',
          cursor: 'pointer',
          padding: '0 8px',
          height: 26,
          borderRadius: 'var(--dsw-radius-sm, 6px)',
        },
      },
      t(text),
    )
  const available = official?.wakeNow
  const talking =
    official &&
    (official.phase === 'speaking' ||
      official.phase === 'waiting' ||
      official.excerpt?.reading ||
      !!official.stopFeedback)
  const title = (live?.label ? t(live.label) : state) + ' · ' + hint
  return portal(
    h(
      'div',
      {
        'data-xz-prompt-call': question ? 'question' : 'manual',
        'data-phase': official?.phase ?? live?.phase,
        role: 'group',
        'aria-label': t('通话控制'),
        title,
        style: {
          order: -1,
          display: 'flex',
          flexWrap: 'wrap',
          flex: 'none',
          alignItems: 'center',
          alignSelf: 'center',
          maxWidth: 'calc(100% - 16px)',
          gap: 6,
          padding: '5px 6px 5px 10px',
          marginBottom: 6,
          boxSizing: 'border-box',
          fontSize: 12,
          lineHeight: 1.5,
          whiteSpace: 'nowrap',
          background: 'var(--dsw-alias-bg-layer-2, Canvas)',
          color: 'var(--dsw-alias-label-primary, CanvasText)',
          borderRadius: 'var(--dsw-radius-lg, 12px)',
          boxShadow: 'var(--dsw-elevation-panel, 0 2px 10px rgb(0 0 0 / 8%))',
        },
      },
      h(
        'span',
        { style: { display: 'flex', alignItems: 'center', minWidth: 0, flex: '1 1 auto', gap: 6 } },
        floating && official && callRobot(h, official.robot, true),
        h(
          'span',
          { role: 'status', style: { overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 600 } },
          state,
        ),
        h(
          'span',
          {
            style: {
              color: 'var(--dsw-alias-label-secondary, GrayText)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            },
          },
          hint,
        ),
      ),
      available
        ? action('唤醒', '点按唤醒', accent, available)
        : talking
          ? action('打断', '打断小智回答', accent, interrupt)
          : null,
      action(official ? '挂断' : '关麦', official ? '挂断小智通话' : '结束本机实时对话', danger, hangup),
    ),
    seat,
  )
}
