// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { CallView } from '../dsh/official-control.ts'

// Only render call text in DSH. The always-on-top helper receives no captions.
export function captionRows(
  view?: Pick<CallView, 'me' | 'reply' | 'localReply' | 'excerpt' | 'phase' | 'state' | 'completion'>,
) {
  const rows: { speaker: '我' | '小智' | 'DSH'; text: string }[] = []
  if (!view || view.state === '已暂停收音' || view.phase === 'connecting' || view.phase === 'permission')
    return rows
  const me = view.me.trim()
  const reply = view.reply.trim()
  if (me) rows.push({ speaker: '我', text: me })
  if (reply) rows.push({ speaker: '小智', text: reply })
  if (view.completion && view.phase === 'ready') {
    if (!reply.includes(view.completion)) rows.push({ speaker: 'DSH', text: view.completion })
  } else if (!reply && view.localReply) rows.push({ speaker: 'DSH', text: view.localReply })
  else if (
    view.excerpt &&
    (!reply || (view.excerpt.shared && !reply.includes(view.excerpt.text))) &&
    (view.excerpt.reading || view.phase === 'ready' || view.phase === 'waiting')
  )
    rows.push({ speaker: 'DSH', text: view.excerpt.text })
  return rows
}

// Reuse the playhead when a new partial caption extends an existing line.
// Leading and trailing pauses make the ends readable before each repeat.
export function scrollCaption(track: HTMLElement) {
  const clip = track.parentElement
  if (!clip) return
  const media = window.matchMedia('(prefers-reduced-motion: reduce)')
  let animation: Animation | undefined
  let previous = ''
  function paint() {
    const value = track.textContent ?? ''
    const distance = Math.ceil(track.scrollWidth - clip!.clientWidth)
    const elapsed = previous && value.startsWith(previous) ? Number(animation?.currentTime ?? 0) : 0
    previous = value
    animation?.cancel()
    animation = undefined
    if (distance <= 1 || media.matches || !track.animate || clip!.clientWidth === 0) return
    const duration = 2900 + (distance / 34) * 1000
    const first = 'translateX(0)'
    const last = 'translateX(-' + distance + 'px)'
    animation = track.animate(
      [
        { transform: first, offset: 0 },
        { transform: first, offset: 1400 / duration },
        { transform: last, offset: 1 - 1500 / duration },
        { transform: last, offset: 1 },
      ],
      { duration, iterations: Infinity },
    )
    animation.currentTime = elapsed % duration
    if (clip!.matches(':hover')) animation.pause()
  }
  const pause = () => animation?.pause()
  const resume = () => animation?.play()
  const sizes = new ResizeObserver(paint)
  sizes.observe(track)
  sizes.observe(clip)
  media.addEventListener('change', paint)
  clip.addEventListener('pointerenter', pause)
  clip.addEventListener('pointerleave', resume)
  return () => {
    animation?.cancel()
    sizes.disconnect()
    media.removeEventListener('change', paint)
    clip.removeEventListener('pointerenter', pause)
    clip.removeEventListener('pointerleave', resume)
  }
}
