// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

/** Structural subset shared by the local DSH source tree and the installed desktop.
 * Keep the identity-bearing objects in the renderer. A device can never supply an id. */
export type Snapshot<T> = { getSnapshot(): T; subscribe(callback: () => void): () => void }
export type Workspace = { workspaceId: string; title: string; path: string; sessionIds: readonly string[] }
export type RemoteResult<T> = { ok: true; value: T } | { ok: false; error?: unknown }
export type SessionEvent = { seq: number; type: string; data: unknown; surfaceOp?: string }
export type EventEntry = { type: 'event' | 'transient'; event: SessionEvent }
export type EventWindow = {
  entries: readonly EventEntry[]
  change?: { kind: string; attemptId?: string; entries?: readonly EventEntry[]; entry?: EventEntry }
}
export type State = {
  running: boolean
  queue: readonly { id: string; rpcId?: string }[] | null
  pendingInput?: readonly string[]
}
type Status = {
  sessionId: string
  running: boolean
  removed?: boolean
  openState?: string
  lastAgentError?: string | null
  subagent?: unknown
  awaitingFirstTurn?: boolean
}
type Response = Promise<RemoteResult<{ accepted: true }>>
export type SessionFace = Snapshot<Status> & {
  sessionId: string
  prompt(
    text: { type: 'text'; text: string }[],
    mode: 'queue' | 'steer',
    signal?: AbortSignal,
    id?: string,
  ): Response
  cancel(): Response
  updateQueue(id: string, action: { kind: 'remove' }): Response
}
export type Binding = { sessionId: string; session: SessionFace; eventSource: Snapshot<EventWindow> }
export type Reference = { ready: Promise<Binding>; release(): void }
export type SessionApi = {
  sidebarRight?: import('./work-preview.ts').PreviewPane
  uiSession?: {
    pendingInteractions: Snapshot<ReadonlyMap<string, unknown>>
    adapter?: { current: Snapshot<{ key?: string }> }
  }
  sessions: {
    list: Snapshot<{
      byId: Record<string, { id: string; parentId?: string; title?: string; running?: boolean } | undefined>
    }>
    create(opts?: { workspaceId?: string }): Promise<string>
    retain(id: string, opts: { source: 'controllerOperation'; connection: true }): Reference
  }
  workspaces: { list: Snapshot<{ items: readonly Workspace[]; archivedSessionIds?: readonly string[] }> }
  uiWorkspace: { openSession(id: string): void }
  remote: { session: { state(request: { sessionId: string }): Promise<RemoteResult<State>> } }
}
export function available(ctx: Partial<SessionApi>): ctx is SessionApi {
  try {
    return [
      ctx.sessions?.create,
      ctx.sessions?.retain,
      ctx.workspaces?.list?.getSnapshot,
      ctx.uiWorkspace?.openSession,
      ctx.remote?.session?.state,
    ].every((v) => typeof v === 'function')
  } catch {
    return false
  }
}
