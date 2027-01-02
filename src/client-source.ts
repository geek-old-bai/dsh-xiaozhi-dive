// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

const service = 'xiaozhiClient'

interface Child {
  dispose(): void | Promise<void>
}

/** The small part of the DSH Cordis API shared by the renderer and host. */
interface Lifecycle<T, C> {
  get(name: string): unknown
  on(name: 'internal/service', listener: (key: string) => void | Promise<void>): void
  fiber: { signal: AbortSignal; task(run: () => Promise<void>): Promise<void> }
  inject(keys: string[], apply: (scope: C & { xiaozhiClient: T }) => Promise<void>): Child
}

/**
 * Keep one activation of Dive. A real injection on the external branch makes
 * Cordis retain the client until all of Dive's dependent effects have exited.
 * The embedded branch never publishes a client into the shared service table.
 */
export function installClientSource<T, C extends object = object>(
  ctx: C,
  apply: (external: T | undefined, scope: C) => void | Promise<void>,
): void {
  const host = ctx as C & Lifecycle<T, C>
  const signal = host.fiber.signal
  // The event payload can still contain a withdrawing provider. Strict get()
  // checks readiness in this context's isolation scope, without an injection.
  const available = () => host.get(service) != null
  let active: { external: boolean; child: Child } | undefined
  function mount() {
    const external = available()
    // inject() returns a disposable child in both desktop and newer DSH builds.
    const child = host.inject(external ? [service] : [], async (scope) => {
      if (!external) {
        // Sibling plugins can still be committing their initial services.
        // Wait inside the child activation so the loader tracks this turn.
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        if (!active) return
      }
      if (signal.aborted || external !== available()) return
      await apply(external ? scope.xiaozhiClient : undefined, scope)
    })
    active = { external, child }
  }

  mount()
  host.on('internal/service', (name) => {
    if (name !== service || signal.aborted || !active || active.external === available()) return
    const previous = active
    active = undefined
    // Parent unload waits for the in-flight teardown. Notifications during
    // cleanup are coalesced by reading the current source again at mount time.
    return host.fiber.task(async () => {
      await previous.child.dispose()
      if (!signal.aborted) mount()
    })
  })
}
