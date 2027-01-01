// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type * as React from 'react'

// The same speech bubble and waveform as the package mark, drawn for 16px.
const paths = {
  talk: 'M4 16.2A8 8 0 0 1 2 11C2 6.1 6.2 3 12 3s10 3.1 10 8-4.2 8-10 8h-1.7L5 22l.6-4.4L4 16.2Z M7 10v2m3-4v6m3-7v8m3-6v4',
  assistant:
    'M12 3v3M7 6h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3ZM9 11v2m6-2v2m-5 3q2 1.3 4 0M2 11v4m20-4v4',
  chat: 'M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-5.5 3v-3A3 3 0 0 1 3 15V7a3 3 0 0 1 3-3Zm2 5h8m-8 4h5',
  down: 'm5 9 7 7 7-7',
  open: 'M13 4h7v7m0-7L10 14M9 5H6q-2 0-2 2v11q0 2 2 2h11q2 0 2-2v-3',
  call: 'M3 13v-1a9 9 0 1 1 18 0v3M5 12h2v8H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Zm14 0h-2v8h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2Z',
  end: 'M2 14c0-6 20-6 20 0l-1 3-5-1v-3c-2-1-6-1-8 0v3l-5 1Z',
  wake: 'M3 11v2m4-6v10m5-14v18m5-13v8m4-5v2',
  interrupt: 'M9 6v12m6-12v12',
  wait: 'M21 12a9 9 0 1 1-9-9m4 1 1 .55M20 7l.5 1M12 7v5l3 2',
  queue: 'M4 6h16M4 12h9M4 18h6m5-1 3 3 4-5',
  send: 'M12 20V4m-7 7 7-7 7 7',
  stop: 'M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
}

export function glyph(name: keyof typeof paths) {
  return `<svg class="icon-${name}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
}

export function settingsIcon(react: typeof React) {
  return ({ size }: { size: number }) =>
    react.createElement(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      react.createElement('path', { d: paths.talk }),
    )
}
