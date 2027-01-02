// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

/** Type-only entry point. DSH injects the live service on each side. */
export type DiveMode = 'embedded' | 'external'
export type DiveRoute = Readonly<{
  layer: 'rule' | 'context' | 'model'
  label:
    | 'chat'
    | 'task'
    | 'edit'
    | 'ask'
    | 'status'
    | 'cancel'
    | 'unclear'
    | 'quiet'
    | 'stop'
    | 'result'
    | 'history'
    | 'open'
    | 'fallback'
  elapsedMs: number
}>
export type DiveSnapshot = Readonly<{
  /** Client source for this plugin lifetime. */
  mode: DiveMode
  /** Desktop call only. The sidebar may be bound to a different conversation. */
  call: 'idle' | 'connecting' | 'permission' | 'ready' | 'hearing' | 'waiting' | 'speaking'
  /** Selected DSH assistant conversation, independent of the desktop call. */
  assistant:
    | 'unavailable'
    | 'idle'
    | 'running'
    | 'sending'
    | 'approval'
    | 'complete'
    | 'failed'
    | 'cancelled'
  linked: boolean
  /** Latest sidebar voice decision for this binding. Never a submission receipt. */
  route?: DiveRoute
}>
export type DraftAction = Readonly<{
  /** Unique plugin-prefixed identifier, e.g. "example.outline". */
  id: string
  label: string
  /** Plain text, 1–480 characters. Only inserted when the user clicks an empty draft shortcut. */
  text: string
}>
export interface XiaozhiDiveUIApi {
  snapshot(): DiveSnapshot
  /** Subscribe to changes. Read the initial state with snapshot(). */
  subscribe(listener: (state: DiveSnapshot) => void): () => void
  /** Open the assistant tab without starting a call or sending a message. */
  openAssistant(): void
  /** Display a plain button. Return the disposer from the caller's ctx.effect. */
  registerDraftAction(action: DraftAction): () => void
}

/** Host tools follow the base client's flat scalar schema and share its registry. */
export type McpValue = string | number | boolean
export interface McpTool {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<
      string,
      {
        type: 'string' | 'number' | 'integer' | 'boolean'
        description?: string
        enum?: readonly McpValue[]
      }
    >
    required?: readonly string[]
    additionalProperties?: false
  }
}
export type McpHandler = (
  args: Readonly<Record<string, McpValue | undefined>>,
  context: { readonly signal: AbortSignal },
) => string | Promise<string>
export interface XiaozhiDiveHostApi {
  readonly mcp: {
    /** Return the disposer from ctx.effect. Permission checks belong to the handler. */
    registerTool(tool: McpTool, handler: McpHandler): () => void
  }
}
