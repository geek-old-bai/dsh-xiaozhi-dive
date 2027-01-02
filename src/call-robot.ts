// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type * as React from 'react'
import type { CallPhase } from './tasks/device/live-call.ts'
import type { Monitor } from './tasks/service.ts'

export type RobotPose =
  | 'joining'
  | 'asleep'
  | 'sensing'
  | 'awake'
  | 'ready'
  | 'hearing'
  | 'thinking'
  | 'speaking'

// Keep the original state as the localization key and for control checks.
// The native pill, web fallback and composer all display the same suffix.
export function callStateLabel(state: string, t: (key: string) => string) {
  const label = t(state)
  if (!/^(?:正在|连接中|语音重连中|准备语音与麦克风|你在说|同步任务进展|本机朗读中|提示中)/u.test(state))
    return label
  const [head, ...detail] = label.split(' · ')
  return [head.replace(/(?:\.{2,}|…)$/u, '') + '...', ...detail].join(' · ')
}

/** Only interaction state crosses into the icon. No transcript, microphone,
 * server message, ticker, or per-frame React render. */
export function robotPose(phase: CallPhase, reading: boolean, audio?: Monitor, greeted = false): RobotPose {
  if (reading || phase === 'speaking') return 'speaking'
  if (phase === 'connecting' || phase === 'permission') return 'joining'
  if (phase === 'hearing') return 'hearing'
  if (phase === 'waiting' || audio?.wake === 'checking') return 'thinking'
  // Local speech activity is useful feedback while the keyword is pending.
  // Keep the eyes shut until a genuine match or an explicit button press.
  if (audio?.wake === 'armed') return audio.feedback?.kind === 'hearing' ? 'sensing' : 'asleep'
  if (audio?.wakeReply === 'playing') return 'speaking'
  return greeted ? 'awake' : 'ready'
}

export function callRobot(h: typeof React.createElement, pose: RobotPose, compact: boolean) {
  const sleeping = pose === 'asleep' || pose === 'sensing'
  const busy = pose === 'thinking' || pose === 'joining'
  const hearing = pose === 'hearing' || pose === 'sensing'
  const speaking = pose === 'speaking'
  const lit = hearing ? '#53f3c3' : speaking ? '#76e6ff' : busy ? '#ffcb61' : '#87f4ff'
  const accent = hearing
    ? 'var(--dsw-alias-state-success-primary, #0eab88)'
    : busy
      ? 'var(--dsw-alias-state-warn-primary, #da8821)'
      : 'var(--dsw-alias-state-business-primary, #4176ff)'
  const stroke = { fill: 'none', strokeLinecap: 'round' as const }
  const pill = (
    x: number,
    y: number,
    width: number,
    height: number,
    rx: number,
    fill: string,
    cls?: string,
  ) => h('rect', { x, y, width, height, rx, fill, className: cls })
  const dot = (cx: number, cy: number, r: number, fill: string, cls?: string) =>
    h('circle', { cx, cy, r, fill, className: cls })
  const path = (d: string, color: string, width: number, cls?: string) =>
    h('path', { ...stroke, d, stroke: color, strokeWidth: width, className: cls })
  const eye = (x: number) =>
    h('g', null, pill(x - 2.5, 20, 5, hearing ? 9 : 8, 2.5, lit), dot(x - 0.55, 21.9, 1.05, '#f6ffff'))
  const body = h(
    'g',
    { className: 'xz-body' },
    h(
      'g',
      { className: 'xz-antenna' },
      path('M28 12V6', '#4266d9', 2.8),
      dot(28, 5, 4, accent, 'xz-lamp'),
      dot(27, 3.9, 1.2, '#ffffff'),
    ),
    pill(3, 19, 11, 15, 5.5, '#234fbb'),
    pill(42, 19, 11, 15, 5.5, '#234fbb'),
    pill(2.6, 19.8, 7.4, 12.4, 3.7, '#6099ff'),
    pill(46, 19.8, 7.4, 12.4, 3.7, '#6099ff'),
    pill(4.2, 22.2, 2.8, 7.5, 1.4, lit, 'xz-ear'),
    pill(49, 22.2, 2.8, 7.5, 1.4, lit, 'xz-ear'),
    // Two nested shells leave a rim even on dark DSH themes.
    pill(7, 8.5, 42, 34, 14, '#2d57c9'),
    pill(8.6, 9.9, 38.8, 30.5, 12.4, '#c4daff'),
    pill(9.1, 10, 37.8, 27.8, 12, '#f5f9ff'),
    pill(11, 13.5, 34, 23, 9.6, '#89b4ff'),
    pill(11.5, 14.5, 33, 21.3, 9.2, '#112653'),
    path('M15 20.5q1.5-4 7-4h10', '#2c4480', 1.5),
    !busy &&
      h(
        'g',
        { className: 'xz-eyes' },
        sleeping
          ? path('M17 25q3 3 6 0m10 0q3 3 6 0', lit, 2.4)
          : [h('g', { key: 'l' }, eye(20)), h('g', { key: 'r' }, eye(36))],
      ),
    busy
      ? h(
          'g',
          { className: 'xz-dots' },
          ...[20, 28, 36].map((x, i) =>
            h('circle', { key: i, cx: x, cy: 25, r: 2.6, fill: i === 1 ? lit : '#a7e4ff' }),
          ),
        )
      : speaking
        ? h(
            'g',
            { className: 'xz-voice' },
            ...[2.8, 6, 9, 6, 2.8].map((height, i) =>
              h('rect', {
                key: i,
                x: 21 + i * 3,
                y: 30 - height / 2,
                width: 2.1,
                height,
                rx: 1.05,
                fill: lit,
              }),
            ),
          )
        : sleeping
          ? path('M26.6 30h2.8', lit, 1.6)
          : path(hearing ? 'M25 29.5q3 2 6 0' : 'M24.7 29.4q3.3 4 6.6 0', lit, 2.05),
    !busy &&
      !speaking &&
      h(
        'g',
        { opacity: 0.95 },
        pill(14.7, 28.3, 4.2, 2, 1, '#ff9eae'),
        pill(37.1, 28.3, 4.2, 2, 1, '#ff9eae'),
      ),
  )
  return h(
    'svg',
    {
      'data-xz-bot': pose,
      viewBox: '0 0 56 48',
      width: compact ? 28 : 40,
      height: compact ? 24 : 34,
      fill: 'none',
      'aria-hidden': true,
      focusable: 'false',
      style: { flex: 'none', display: 'block', overflow: 'visible', pointerEvents: 'none' },
    },
    h('ellipse', {
      cx: 28,
      cy: 45,
      rx: 14,
      ry: 1.7,
      fill: accent,
      opacity: 0.2,
      className: 'xz-shadow',
    }),
    body,
    hearing &&
      h('g', { className: 'xz-wave' }, path('M-.4 21q-3 5.5 0 11m56.8-11q3 5.5 0 11', accent, 2.2)),
  )
}
