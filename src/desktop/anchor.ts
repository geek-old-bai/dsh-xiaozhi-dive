// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

// The selected chat is authoritative. A resize, collapsed panel or
// temporarily missing composer is never a session or microphone event.
export function watchAnchor(
  id: string | undefined,
  notify: (p: { anchorX: number; anchorY: number; dark: boolean }) => void,
) {
  const root = document.documentElement
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  let chat: HTMLElement | undefined,
    pending = 0
  function update() {
    pending = 0
    const next = Array.from(document.querySelectorAll<HTMLElement>('[data-conversation-session]')).find(
      (n) => n.dataset.conversationSession === id && n.getClientRects().length,
    )
    if (next !== chat) {
      if (chat) sizes.unobserve(chat)
      chat = next
      if (chat) sizes.observe(chat)
    }
    const rect = chat?.getBoundingClientRect()
    const theme = root.dataset.theme ?? getComputedStyle(root).colorScheme
    const bound = (v: number) => Math.min(0.95, Math.max(0.05, v))
    notify({
      anchorX: rect ? bound((rect.left + rect.width / 2) / Math.max(1, innerWidth)) : 0.5,
      anchorY: bound(((rect?.top ?? 36) + 8) / Math.max(1, innerHeight)),
      dark: theme === 'dark' || (theme !== 'light' && media.matches),
    })
  }
  function schedule() {
    if (!pending) pending = requestAnimationFrame(update)
  }
  const sizes = new ResizeObserver(schedule)
  const theme = new MutationObserver(schedule)
  theme.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
  sizes.observe(root)
  window.addEventListener('resize', schedule)
  media.addEventListener('change', schedule)
  update()
  const settle = setTimeout(schedule, 350)
  return () => {
    theme.disconnect()
    sizes.disconnect()
    window.removeEventListener('resize', schedule)
    media.removeEventListener('change', schedule)
    clearTimeout(settle)
    cancelAnimationFrame(pending)
  }
}
