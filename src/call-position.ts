// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { readSetting } from './settings-storage.ts'

/** A user-moved call stays in the current DSH document. The manual popover
 * keeps React ownership and theme inheritance while escaping split-pane clips. */
type Point = { x: number; y: number }
export const positionKey = 'dsh-xiaozhi-dive.call-position.v1'
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const margin = 10

export function cardPosition(
  position: Point,
  viewport: { width: number; height: number },
  card: { width: number; height: number },
  top = margin,
) {
  return {
    x: Math.round(clamp(position.x * viewport.width, margin, viewport.width - card.width - margin)),
    y: Math.round(clamp(position.y * viewport.height, top, viewport.height - card.height - margin)),
  }
}

export function readPosition(raw: string | null): Point | undefined {
  if (!raw || raw.length > 128) return
  try {
    const { x, y } = JSON.parse(raw)
    if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1) return { x, y }
  } catch {
    /* Storage may have been cleared during startup. */
  }
  return
}

export function attachCallPosition(card: HTMLElement) {
  const handle = card.querySelector<HTMLElement>('[data-xz-handle]')!
  const reset = card.querySelector<HTMLButtonElement>('[data-xz-reset]')!
  const controller = new AbortController()
  const { signal } = controller
  let position: Point | undefined
  let drag: { id: number; startX: number; startY: number; x: number; y: number; moved: boolean } | undefined
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight })
  const top = /Electron\//i.test(navigator.userAgent) ? 38 : margin
  const save = () => {
    try {
      // An explicit reset must shadow a position saved by an older install.
      localStorage.setItem(positionKey, position ? JSON.stringify(position) : '')
    } catch {
      /* still movable without storage */
    }
  }
  const paint = () => {
    if (!position || signal.aborted || !card.isConnected) return
    if (!card.hasAttribute('data-xz-floating')) {
      card.setAttribute('data-xz-floating', '')
      if (typeof card.showPopover === 'function') {
        try {
          card.setAttribute('popover', 'manual')
          card.showPopover()
        } catch {
          card.removeAttribute('popover')
        }
      }
    }
    const pt = cardPosition(position, viewport(), card.getBoundingClientRect(), top)
    card.style.setProperty('--xz-left', pt.x + 'px')
    card.style.setProperty('--xz-top', pt.y + 'px')
  }
  const move = (x: number, y: number) => {
    const size = viewport()
    if (!size.width || !size.height) return
    position = { x: clamp(x / size.width, 0, 1), y: clamp(y / size.height, 0, 1) }
    paint()
  }
  const end = (event?: PointerEvent) => {
    if (!drag || (event && event.pointerId !== drag.id)) return
    const { id, moved } = drag
    drag = undefined
    handle.removeAttribute('data-dragging')
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id)
    if (moved) save()
  }
  const clearLayout = () => {
    if (card.hasAttribute('popover')) {
      if (card.matches(':popover-open')) card.hidePopover()
      card.removeAttribute('popover')
    }
    card.removeAttribute('data-xz-floating')
    card.style.removeProperty('--xz-left')
    card.style.removeProperty('--xz-top')
  }
  const dock = () => {
    end()
    position = undefined
    save()
    clearLayout()
  }
  handle.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 || !e.isPrimary || drag) return
      const { left, top } = card.getBoundingClientRect()
      e.preventDefault()
      e.stopPropagation()
      handle.setPointerCapture(e.pointerId)
      drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: left, y: top, moved: false }
    },
    { signal },
  )
  const onMove = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return
    const dx = e.clientX - drag.startX,
      dy = e.clientY - drag.startY
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    handle.setAttribute('data-dragging', '')
    move(drag.x + dx, drag.y + dy)
  }
  handle.addEventListener('pointermove', onMove, { signal })
  handle.addEventListener(
    'pointerup',
    (e) => {
      onMove(e)
      end(e)
    },
    { signal },
  )
  handle.addEventListener('pointercancel', end, { signal })
  handle.addEventListener('lostpointercapture', end, { signal })
  window.addEventListener('blur', () => end(), { signal })
  handle.addEventListener('dblclick', dock, { signal })
  reset.addEventListener('mousedown', (e) => e.preventDefault(), { signal })
  reset.addEventListener('click', dock, { signal })
  handle.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const step = e.shiftKey ? 40 : 12
      const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0
      const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0
      if (!dx && !dy && e.key !== 'Home') return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Home') return dock()
      const { left, top } = card.getBoundingClientRect()
      move(left + dx, top + dy)
      save()
    },
    { signal },
  )
  try {
    position = readPosition(readSetting(localStorage, positionKey))
  } catch {
    /* default dock */
  }
  paint()
  const observer = new ResizeObserver(paint)
  observer.observe(card)
  window.addEventListener('resize', paint, { signal })
  return () => {
    controller.abort()
    observer.disconnect()
    end()
    clearLayout()
  }
}
