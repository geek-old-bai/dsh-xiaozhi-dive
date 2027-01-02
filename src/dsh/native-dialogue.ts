// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { sightRequest, nameWindow } from '../tasks/dsh/sight.ts'
import {
  askPicture,
  choosePicture,
  editTarget,
  pictureEdit,
  pictureOrdinal,
  pictureWork,
  sameWork,
  wrongPicture,
  type PictureEdit,
  type PictureWork,
  type SelectedPicture,
} from './picture.ts'
import { requestId, visualSource, visionSummary } from './vision-context.ts'
import { registerReview } from './vision-choice.ts'
import type { SessionApi, Reference, Binding } from './api.ts'
import { assistantChunk, simpleQuestion, questionAnswer } from './dialogue.ts'
import { assistantText, inputOf, latestTurnNumber, toolCall, toolReceipt } from './session-events.ts'
import { promptFacts } from './retry-context.ts'
import { explicitHandoff, vetoAutomatic } from '../tasks/dsh/handoff.ts'
import {
  decide,
  taskBrief,
  constrainLabel,
  resolveMeaning,
  unfinished,
  clarifyIntent,
} from './intent-client.ts'
import type { Classify, RouteLabel, Classification, IntentInput, PendingIntent } from './intent-contract.ts'
import {
  localIntent,
  nonAction,
  classifyLocal,
  TopicMemory,
  asksForProgress,
  contextWindow,
  followWindow,
  ellipticalStop,
  stopQuestion,
} from './intent-router.ts'
import { traceRoute } from './route-stats.ts'
import {
  ambiguousSearch,
  desktopRequest,
  missingPage,
  newDesktopId,
  resolveSearchTerm,
  termQuestion,
  vagueSiteCommand,
} from './desktop-request.ts'
import { declinesComputer, executionScope } from './execution-scope.ts'
import { searchGuard } from './search-safety.ts'
import { desktopLead } from './desktop-fragment.ts'
import { isPageIntent, shortResult, vaguePageTarget } from './desktop-intent.ts'
import { batchTool } from './desktop-plan.ts'
import { DesktopTimings } from './desktop-timings.ts'
import { AnswerReader } from './reader.ts'
import { latestProgress, priorProgress, sameProgress, type Progress } from './progress.ts'
import { turnState } from './turn-context.ts'
import { stateQuestion, previousAnswers, sessionAnswers } from './state-question.ts'
import type { TurnContext } from '../tasks/mcp/context.ts'
import {
  historyQuestion,
  liveQuestionScope,
  recallQuery,
  progressQuestion,
  type Query,
} from '../tasks/dsh/recall.ts'
import { drawingRequest, drawingSubject } from '../tasks/dsh/drawing-request.ts'
import { sensitive } from '../tasks/dsh/summary.ts'
import { revisionIntent } from '../tasks/dsh/revision-intent.ts'
import { previewRequest, revisionRequest, type PreviewRequest } from '../tasks/dsh/follow-up.ts'
import { productsForTurn, productAddress, showProduct, candidates, type PreviewCard } from './work-preview.ts'
import { lastTurn, speechTurn } from './last-turn.ts'
import { Lookup, resultNote, type Excerpt } from './lookup.ts'
import { deliveryMode, taskLaneIntent, type DeliveryHint } from './dispatch.ts'
import { modelTerm } from './model-term.ts'
import { controlText, callControl, personalDisclosure, browserRequest } from '../tasks/dsh/speech.ts'
import { currentTask, forwardable } from '../tasks/dsh/current-task.ts'
import { VoiceClauses, unfinishedClause } from './voice-clauses.ts'
import type { Outcome, Action, Report } from '../tasks/mcp/contract.ts'
import { isRecord } from '../tasks/voice-contract.ts'

type TurnDecision = {
  raw: string
  label?: RouteLabel
  assistant?: boolean
  local?: boolean
  query?: Query
  stateAnswer?: Outcome
}
type DeferredSpeech = {
  revision: number
  until: number
  allowHint: boolean
  incomplete?: PendingIntent
  raw: string
  text: string
  turn: number
  pending?: Promise<Outcome>
}
type Choice = { end: number; paths: string[]; edit?: { work: PictureWork; text: string; until: number } }
type DeliveryOptions = {
  classifiedMs?: number
  lookup?: Lookup
  edit?: boolean | 'session'
  picture?: SelectedPicture
  input?: { next: boolean }
  hint?: DeliveryHint
  held?: DeferredSpeech
}
type Viewed = { address: string; kind: PreviewRequest['kind'] }
type Hooks = {
  switched?: boolean
  classify?: Classify
  onRoute?: Parameters<typeof traceRoute>[0]
  stateChanged?(): void
  progress?(item?: Progress): void
  consumed?(item: Progress): void
  computer?(activity: import('#core/call-window.ts').ComputerActivity): void
  preview?(card?: PreviewCard): void
  visible(): boolean
  note(message: string): void
  clarify?(message: string): void
  close(reason?: string, cause?: 'manual' | 'session'): void
  excerpt?(answer?: Excerpt): void
}

/** Short-lived lease on the exact native conversation containing the button.
 * This deliberately has no draft, submit(), create(), history restore or background recorder.
 * Releasing a connection must never abort an accepted user turn. */
export class NativeDialogue {
  #api: SessionApi
  #id: string
  #hooks: Hooks
  #reader?: AnswerReader
  #outcome: Outcome = 'idle'
  #wasRunning = false
  #stopping = false
  #taskRevision = 0
  #spokenRevision = 0
  #seenState?: string
  #pageEpochAtStart = -1
  #contextUntil = 0
  #topics = new TopicMemory()
  #routeEpoch = 0
  #lastStatus?: { revision: number; next: number; until: number }
  #ownContext = false
  #hasContext = false
  #previewToken = 0
  #showingProduct = false
  #choices?: Choice
  #choiceAtStart?: Choice
  #viewed?: Viewed
  #revision?: { id: string; view: Viewed }
  #waitingProduct?: { request: PreviewRequest; input: number; utterance: number; previous?: Viewed }
  #lookup?: Lookup
  #detail?: { raw: string; item: Progress; taken: boolean; previous: boolean; revision: number }
  #deferred?: DeferredSpeech
  #previous?: DeferredSpeech
  #term?: { text: string; next: number; revision: number; until: number }
  #routing?: AbortController
  #decision?: TurnDecision
  #clauses = new VoiceClauses()
  #routed = -1
  #utterance = 0
  #binding?: Binding
  #ref?: Reference
  #off: (() => void)[] = []
  #seen = -1
  #lastDelta = -1
  #attempt = ''
  #text = ''
  #target: unknown
  #turn = 0
  #at = -1
  #busy = false
  #speak = true
  #reading = false
  #startRequest = ''
  #outstanding = new Map<string, 'queue' | 'steer'>()
  #correcting() {
    return [...this.#outstanding.values()].includes('steer')
  }
  #browserRequests = new Map<string, 'page' | 'app' | 'search'>()
  #searchAtStart = false
  #timings = new DesktopTimings()
  #pageTurn: 'page' | 'search' | false = false
  #pageUntil = 0
  #computerCalls = new Map<string, { step: unknown; batch: boolean }>()
  #hostTurn?: number
  #computerTurnClosed = false
  #computer?: 'expected' | 'working' | 'returned' | 'failed'
  constructor(api: SessionApi, id: string, reader: AnswerReader | undefined, hooks: Hooks) {
    this.#api = api
    this.#id = id
    this.#hooks = hooks
    this.#reader = reader
    this.#speak = !!reader
  }
  get busy() {
    return this.#busy
  }
  get muted() {
    return !this.#speak
  }
  toggleRead() {
    this.#speak = !this.#speak
    if (!this.#speak) this.interrupt()
    return this.#speak
  }
  #pending() {
    return this.#api.uiSession?.pendingInteractions.getSnapshot().get(this.#id)
  }
  #usable(binding: Binding) {
    const snap = binding.session.getSnapshot()
    return (
      this.#binding === binding &&
      binding.sessionId === this.#id &&
      binding.session.sessionId === this.#id &&
      snap.sessionId === this.#id &&
      !snap.removed &&
      !snap.subagent &&
      (!snap.openState || snap.openState === 'open') &&
      this.#hooks.visible()
    )
  }
  async connect() {
    if (this.#ref || !this.#id || !this.#hooks.visible()) return false
    try {
      const ref = (this.#ref = this.#api.sessions.retain(this.#id, {
        source: 'controllerOperation',
        connection: true,
      }))
      const binding = await ref.ready
      if (this.#ref !== ref) return false
      this.#binding = binding
      if (!this.#usable(binding)) {
        this.dispose()
        return false
      }
      const { entries } = binding.eventSource.getSnapshot()
      this.#outcome = lastTurn(entries).outcome
      this.#hostTurn = latestTurnNumber(entries)
      for (const item of entries) {
        if (item.type === 'event') {
          this.#seen = Math.max(this.#seen, item.event.seq)
        } else this.#lastDelta = Math.max(this.#lastDelta, item.event.seq)
      }
      // Existing sessions can receive edits; a truncated continuation has no reliable target.
      const latest = entries.findLastIndex((row) => row.type === 'event' && !!inputOf(row.event))
      this.#hasContext = latest >= 0 && !!promptFacts(entries, latest)
      if (this.#hasContext && binding.session.getSnapshot().running)
        this.#contextUntil = Date.now() + contextWindow
      const observe = () => this.#observe(binding)
      this.#off.push(binding.eventSource.subscribe(observe))
      this.#off.push(
        binding.session.subscribe(() => {
          if (this.#binding === binding && !this.#usable(binding))
            this.#hooks.close('当前会话不可用，已关麦。')
          else if (this.#binding === binding) {
            this.#finishQuery(binding)
            this.#resumePreview(binding)
            this.#hooks.stateChanged?.()
          }
        }),
      )
      if (this.#api.uiSession) {
        this.#off.push(
          this.#api.uiSession.pendingInteractions.subscribe(() => {
            const next = this.#pending()
            this.#timings.pending(!!next)
            // A request can appear and disappear before the same utterance
            // finishes. Don't let that late transcript become a new command.
            if (next !== this.#target) {
              this.#at = -1
              this.#clauses.clear()
            }
            if (next) {
              this.#abortRoute()
              this.#hooks.progress?.()
              this.#previous = this.#deferred = undefined
              this.#lastStatus = undefined
              this.#forgetQuery()
              this.#clearPreview()
            }
            this.#hooks.stateChanged?.()
          }),
        )
      }
      return true
    } catch {
      this.dispose()
      return false
    }
  }
  #abortRoute() {
    this.#routing?.abort()
    this.#routing = undefined
    this.#decision = undefined
  }
  begin(fragment?: string) {
    // If speech resumed before the previous STT settled, only its unsubmitted
    // incomplete request can cross this boundary, never a complete instruction.
    if (
      fragment &&
      this.#routed !== this.#utterance &&
      this.#at === this.#turn &&
      this.#spokenRevision === this.#taskRevision &&
      !this.#pending() &&
      !this.#target &&
      this.#binding &&
      this.#usable(this.#binding) &&
      unfinishedClause(fragment)
    )
      this.#clauses.hold(fragment, this.#utterance, this.#taskRevision)
    this.#abortRoute()
    const last = this.#deferred
    this.#previous =
      last &&
      !last.pending &&
      last.revision === this.#taskRevision &&
      last.until > Date.now() &&
      last.turn === this.#utterance &&
      this.#at === this.#turn &&
      !this.#target &&
      !this.#pending() &&
      !sensitive(last.text)
        ? last
        : undefined
    const choices = this.#choices
    this.#clearPreview()
    this.#choiceAtStart = choices
    this.#searchAtStart = this.#pageTurn === 'search' && !choices
    this.#forgetQuery()
    this.#utterance++
    this.#clauses.begin(this.#utterance, this.#taskRevision)
    this.#deferred = undefined
    this.#spokenRevision = this.#taskRevision
    // An already observed page can outlive a normal turn/end during speech.
    // A new input, a different turn or a failed turn invalidates this epoch.
    this.#pageEpochAtStart =
      this.#pageTurn && this.#computer === 'returned' && this.#pageUntil > Date.now() ? this.#routeEpoch : -1
    this.#wasRunning = !!this.#binding?.session.getSnapshot().running || this.#outstanding.size > 0
    this.#target = this.#pending()
    this.#at = this.#turn
  }
  revokeVoice() {
    this.#term = undefined
    this.#searchAtStart = false
    this.#pageUntil = 0
    this.#pageTurn = false
    this.#pageEpochAtStart = -1
    // Keep tracking queued computer work without inheriting its page on
    // a new voice link if the host claims it after we have disconnected.
    for (const id of this.#browserRequests.keys()) this.#browserRequests.set(id, 'app')
    this.abandonResult()
    this.#utterance++
    this.#at = -1
    this.#clauses.clear()
    this.#deferred = this.#previous = undefined
    this.#lastStatus = undefined
    this.#topics.clear()
  }
  abandonResult() {
    this.#abortRoute()
    this.#clearPreview()
    this.#forgetQuery()
  }
  interrupt() {
    this.#reading = false
    this.#reader?.stop()
  }
  #discardAttempt() {
    if (!this.#attempt) return
    this.#attempt = this.#text = ''
    // Abort playback and drop queued sentences before provider backoff.
    if (this.#reading && this.#speak) this.#reader?.start()
  }
  #external() {
    this.#timings.clear()
    this.#topics.clear()
    this.#hooks.computer?.('revoke')
    this.#hooks.progress?.()
    this.#abortRoute()
    this.#previous = undefined
    this.#turn++
    this.#text = this.#attempt = ''
    this.#ownContext = false
    this.#clauses.clear()
    this.#deferred = undefined
    this.#viewed = undefined
    this.#startRequest = ''
    this.#outstanding.clear()
    this.#browserRequests.clear()
    this.#pageUntil = 0
    this.#pageTurn = false
    this.#computerCalls.clear()
    this.#computer = undefined
    this.#clearPreview()
    this.#forgetQuery()
    this.interrupt()
  }
  #observe(binding: Binding) {
    if (this.#binding !== binding) return
    if (!this.#usable(binding)) return this.#hooks.close()
    const view = binding.eventSource.getSnapshot()
    const change = view.change
    const settled = change?.kind === 'settle-assistant' ? change.attemptId : undefined
    if (settled && settled === this.#attempt && !change?.entry) this.#discardAttempt()
    const rows =
      change?.kind === 'append' && change.entries
        ? change.entries
        : change?.kind === 'settle-assistant' && change.entry
          ? [change.entry]
          : view.entries
    let changed = false,
      stateChanged = false
    for (const row of rows) {
      const { seq, type, data } = row.event
      if (row.type === 'transient') {
        if (seq <= this.#seen || seq <= this.#lastDelta) continue
        const chunk = assistantChunk(row.event)
        if (!chunk) continue
        this.#lastDelta = seq
        if (!this.#reading || !this.#speak) continue
        if (this.#attempt && this.#attempt !== chunk.id) {
          this.#reader?.start()
          this.#text = ''
        }
        this.#attempt = chunk.id
        this.#text = (this.#text + chunk.text).slice(0, 3200)
        this.#reader?.accept(this.#text, false)
        continue
      }
      if (row.type !== 'event' || seq <= this.#seen) continue
      this.#seen = seq
      if (!isRecord(data)) continue
      if (type === 'turn/start') {
        if (typeof data.turn === 'number' && this.#hostTurn !== undefined && data.turn <= this.#hostTurn)
          continue
        this.#hostTurn = typeof data.turn === 'number' ? data.turn : undefined
      } else if (
        (type === 'turn/end' || type === 'tool/call' || type === 'tool/result') &&
        this.#hostTurn !== undefined &&
        data.turn !== this.#hostTurn
      )
        continue
      if (type === 'assistant/message' && (this.#hostTurn === undefined || this.#hostTurn === data.turn))
        this.#timings.stream(data.stream, data.usage)
      if (type === 'assistant/message' || type === 'turn/end') changed = true
      const input = inputOf(row.event)
      // Replay or a delayed tool stream after turn/end must not renew page
      // evidence or restart the call's foreground-operation protection.
      if (input || type === 'turn/start') this.#computerTurnClosed = false
      if (type === 'turn/end') this.#computerTurnClosed = true
      if (input || type === 'turn/start' || type === 'turn/end') {
        stateChanged = true
        this.#taskRevision++
        this.#clauses.clear()
        this.#deferred = this.#previous = undefined
        this.#contextUntil = Date.now() + contextWindow
        this.#lastStatus = undefined
        // A successful end changes the delivery mode, not the addressee.
        // Keep the stricter revision guard for cancel and pending UI actions.
        if (type !== 'turn/end' || !isRecord(data.reason) || data.reason.kind !== 'completed') {
          this.#routeEpoch++
        }
      }
      if (type === 'turn/start' && !this.#outstanding.size) {
        // Retire audio recorded before a native turn even before its prompt arrives.
        this.#external()
        this.#outcome = 'running'
      } else if (input) {
        this.#hooks.progress?.()
        this.#outcome = 'running'
        const id = input.kind === 'user' ? input.rpcId : undefined
        const own = !!id && this.#outstanding.delete(id)
        this.#timings.started(own ? id : '')
        this.#text = this.#attempt = ''
        if (!own) {
          this.#external()
          this.#hasContext =
            input.kind === 'user' ||
            (input.kind === 'retry' &&
              !!promptFacts(
                view.entries,
                view.entries.findLastIndex((r) => r.type === 'event' && r.event.seq === seq),
              ))
          continue
        }
        const follow = this.#revision?.id === id ? this.#revision?.view : undefined
        this.#clearPreview()
        if (follow && this.#viewing(follow)) {
          this.#waitingProduct = {
            input: seq,
            utterance: this.#utterance,
            request: { kind: follow.kind },
            previous: follow,
          }
        } else this.#viewed = undefined
        if (this.#lookup?.request !== id) this.#forgetQuery()
        this.#hasContext = this.#ownContext = true
        if (!this.#reader && !this.#lookup) this.#hooks.note('DSH 正在执行本轮任务。')
        this.#computerCalls.clear()
        this.#pageUntil = 0
        const browser = this.#browserRequests.get(id)
        this.#pageTurn = browser === 'page' || browser === 'search' ? browser : false
        this.#computer = this.#browserRequests.delete(id) ? 'expected' : undefined
        this.interrupt()
        if (id === this.#startRequest) {
          this.#startReading()
          this.#startRequest = ''
        }
      } else if (
        type === 'user/message' &&
        this.#ownContext &&
        !this.#reader &&
        isRecord(data.source) &&
        data.source.kind === visualSource
      ) {
        const visual = visionSummary(view.entries, '', false)
        if (visual) this.#hooks.note(visual)
      } else if (
        type === 'tool/call' &&
        !this.#computerTurnClosed &&
        (this.#ownContext || this.#hooks.computer)
      ) {
        const { id, computer, name } = toolCall(data)
        if (computer) {
          if (!id || this.#computerCalls.has(id)) {
            if (this.#ownContext) this.#computer = 'failed'
            this.#hooks.computer?.('revoke')
            continue
          }
          this.#computerCalls.set(id, { step: data.step, batch: name === batchTool })
          this.#timings.tool()
          // A fresh native turn can move the foreground too. It grants
          // no right to read out another author's text or results.
          this.#hooks.computer?.('start')
          if (!this.#ownContext) continue
          if (this.#computer !== 'failed') this.#computer = 'working'
          this.#hooks.note('DSH 正在操作电脑，如有授权请求请在会话中处理。')
        }
      } else if (
        type === 'tool/result' &&
        !this.#computerTurnClosed &&
        (this.#ownContext || this.#hooks.computer)
      ) {
        const receipt = toolReceipt(data)
        const id = receipt.id
        const call = id && this.#computerCalls.get(id)
        if (!call || call.step !== data.step || !this.#computerCalls.delete(id)) continue
        if (call.batch && !receipt.failed && receipt.batch === 'deferred') {
          this.#timings.returned(false)
          if (this.#computer === 'working' && !this.#computerCalls.size) this.#computer = 'expected'
          continue
        }
        const failed = receipt.failed || (call.batch && receipt.batch !== 'verified')
        this.#timings.returned(!failed)
        if (failed) this.#hooks.computer?.('revoke')
        if (!this.#ownContext) continue
        if (failed) {
          this.#computer = 'failed'
          this.#pageUntil = 0
        } else if (this.#computer !== 'failed' && this.#computerCalls.size === 0) this.#computer = 'returned'
        if (this.#pageTurn && this.#computer === 'returned') this.#pageUntil = Date.now() + contextWindow
        if (this.#computer === 'failed') this.#hooks.note('电脑操作未成功，请查看 DSH 的提示。')
        else if (this.#computer === 'returned') this.#hooks.note('电脑操作已返回，等待 DSH 核对结果。')
      } else if (type === 'assistant/attempt') {
        if (!settled || settled === this.#attempt) this.#discardAttempt()
      } else if (type === 'assistant/message') {
        if (this.#reading) this.#reader?.accept(assistantText(data), true)
        this.#text = this.#attempt = ''
      } else if (type === 'turn/end') {
        const reason = isRecord(data.reason) ? data.reason.kind : undefined
        if (reason === 'completed') {
          this.#hooks.computer?.(
            this.#computerCalls.size || this.#computer === 'working' || this.#computer === 'failed'
              ? 'revoke'
              : 'complete',
          )
          this.#outcome =
            this.#computer === 'failed'
              ? 'failed'
              : this.#computer === 'expected' || this.#computer === 'working'
                ? 'unavailable'
                : 'complete'
          // A delayed result cannot turn an incomplete turn into browser
          // evidence. A completed, matched page keeps its original expiry.
          this.#computerCalls.clear()
          if (this.#computer !== 'returned') {
            // Preserve the referent of “打开第一个” after an inconclusive
            // search, but no evidence. Neither draft nor voice may silently
            // reinterpret this as a new task or an attachment selection.
            if (this.#pageTurn !== 'search') this.#pageTurn = false
            this.#pageUntil = 0
          }
          this.#timings.finish(this.#outcome === 'complete' ? 'completed' : 'failed')
          const checked =
            this.#ownContext &&
            !this.#reader &&
            !this.#outstanding.size &&
            this.#outcome === 'complete' &&
            visionSummary(view.entries, '', true)
          if (checked) this.#hooks.note(lastTurn(view.entries, true).text || checked)
          else if (this.#ownContext && !this.#reader && !this.#outstanding.size)
            this.#hooks.note(
              this.#computer === 'failed'
                ? '电脑操作有报错，请核对 DSH 结果。'
                : this.#computer === 'returned'
                  ? '电脑操作已返回，请查看 DSH 结果。'
                  : this.#computer
                    ? '本轮未收到电脑操作回执，请查看 DSH。'
                    : 'DSH 已完成本轮，可以继续补充。',
            )
        } else {
          this.#timings.finish(reason === 'aborted' ? 'cancelled' : 'failed')
          this.#external()
          this.#outcome = reason === 'aborted' ? 'cancelled' : 'failed'
          this.#hooks.note(reason === 'aborted' ? '当前任务已停止。' : '本轮未完成，请查看会话。')
        }
        this.#text = this.#attempt = ''
      }
    }
    // A cancellation can clear progress before its terminal state is known.
    // Render once the entire batch, including a possible replacement turn, has settled.
    if (stateChanged) this.#hooks.stateChanged?.()
    this.#finishQuery(binding)
    this.#resumePreview(binding)
    if (
      changed &&
      this.#hooks.progress &&
      !this.#correcting() &&
      !this.#pending() &&
      !this.#reader &&
      !this.#lookup?.request &&
      (this.#outcome === 'running' || this.#outcome === 'complete')
    ) {
      const item = latestProgress(view.entries)
      if (item || this.#outcome === 'complete') this.#hooks.progress(item)
      if (
        !item &&
        this.#outcome === 'complete' &&
        this.#ownContext &&
        !this.#computer &&
        !this.#outstanding.size
      )
        this.#hooks.note('DSH 已结束本轮，未生成可分享的文字摘要。请在当前会话查看。')
    }
  }
  async verifyProgress(item: Progress, previous = false) {
    const binding = this.#binding
    const revision = this.#taskRevision
    const expected = previous ? 'running' : item.outcome
    const source = previous ? priorProgress : latestProgress
    const valid = () =>
      !!binding &&
      revision === this.#taskRevision &&
      this.#usable(binding) &&
      !this.#busy &&
      !this.#outstanding.size &&
      !this.#pending() &&
      this.status === expected &&
      sameProgress(item, source(binding.eventSource.getSnapshot().entries))
    if (!valid()) return false
    try {
      const r = await this.#api.remote.session.state({ sessionId: this.#id })
      return (
        r.ok &&
        !r.value.pendingInput?.length &&
        !r.value.queue?.length &&
        !!r.value.running === (expected === 'running') &&
        valid()
      )
    } catch {
      return false
    }
  }
  /** A UI action belongs to the exact session and task in its render.
   * Starting a replacement task invalidates even a previously captured button. */
  get cancelTask() {
    const binding = this.#binding
    if (!binding || !this.#usable(binding) || this.#stopping || !binding.session.getSnapshot().running) return
    const revision = this.#taskRevision
    return async () => {
      if (
        !this.#usable(binding) ||
        this.#taskRevision !== revision ||
        this.#stopping ||
        !binding.session.getSnapshot().running
      )
        return 'blocked' as const
      this.abandonResult()
      this.#clauses.clear()
      this.#deferred = this.#previous = undefined
      this.begin()
      return this.#deliver({ kind: 'cancel', text: '' })
    }
  }
  get status(): Outcome {
    const binding = this.#binding
    if (!binding || !this.#usable(binding)) return 'unavailable'
    if (this.#pending()) return 'approval'
    if (binding.session.getSnapshot().running || this.#outstanding.size) return 'running'
    if (this.#busy) return 'sending'
    return this.#outcome
  }
  // Snapshot only the current binding. No lookup, readout or prompt is
  // triggered. Only an accepted transcript advances the local baseline.
  #inspect(commit: boolean): TurnContext | undefined {
    const binding = this.#binding
    if (!binding || !this.#usable(binding)) return
    const { current, previous, stamp } = turnState(this.status, binding.eventSource.getSnapshot().entries)
    const last = this.#seenState
    if (commit) this.#seenState = stamp
    return {
      // The selected binding is known even when its event log is truncated.
      session: last !== undefined ? 'same' : this.#hooks.switched ? 'switched' : 'first',
      current,
      previous,
      changed: current !== 'unavailable' && last !== undefined && last !== stamp,
    }
  }
  turnContext() {
    return this.#inspect(false)
  }
  /** A local view on selection only. Do not replay old progress to call subscribers. */
  get sidebarProgress() {
    const binding = this.#binding
    const status = this.status
    if (!binding || (status !== 'running' && status !== 'complete') || this.#outstanding.size) return
    const item = latestProgress(binding.eventSource.getSnapshot().entries)
    if (item?.outcome === status) return item.summary
  }
  #clearPreview() {
    this.#previewToken++
    this.#revision = undefined
    this.#waitingProduct = undefined
    this.#choices = undefined
    this.#choiceAtStart = undefined
    if (this.#showingProduct) this.#hooks.preview?.()
    this.#showingProduct = false
  }
  // Follow only a preview opened by this phone call and still in front.
  // Never bring a closed pane back or change the tab the user chose.
  #viewing(view: Viewed) {
    try {
      const pane = this.#api.sidebarRight
      return (
        !!pane?.isExpanded?.() &&
        pane.active?.()?.contentId === view.address &&
        (!pane.mounted || pane.mounted.getSnapshot() === this.#id)
      )
    } catch {
      return false
    }
  }
  #work() {
    return productsForTurn(this.#binding?.eventSource.getSnapshot().entries ?? [])
  }
  /** A local action, never a separate cloud prompt or an MCP-supplied path. */
  statusQuery(raw: string) {
    return this.#decision?.raw === raw && this.#decision.label === 'status'
  }
  resultQuery(raw: string) {
    return this.#decision?.raw === raw && this.#decision.query === 'history'
  }
  localOnly(raw: string) {
    if (this.#decision?.raw === raw) return !!this.#decision.local
    return (
      !!previewRequest(raw, !!this.#choiceAtStart) ||
      ((this.#wasRunning || this.#hasContext || revisionIntent(raw) === 'edit') &&
        revisionRequest(raw) &&
        !recallQuery(raw))
    )
  }
  #chooseEdit(work: PictureWork, text: string): Outcome {
    const pick = (this.#choices = {
      end: work.end,
      paths: work.files.map((f) => f.path),
      edit: { work, text, until: Date.now() + 30000 },
    })
    const message = askPicture(work, true)
    this.#showingProduct = true
    this.#hooks.note(message)
    this.#hooks.preview?.({
      text: message,
      edit: true,
      items: work.files.map((file, index) => ({
        name: file.name,
        select: () => {
          if (pick !== this.#choices) return
          this.#clearPreview()
          void this.#pickEdit(pick.edit, index + 1)
        },
      })),
    })
    return 'clarify'
  }
  #pickEdit(pick: NonNullable<Choice['edit']>, number: number): Promise<Outcome> | Outcome {
    const binding = this.#binding
    if (
      !binding ||
      !this.#usable(binding) ||
      Date.now() >= pick.until ||
      this.#turn !== this.#at ||
      this.#pending() ||
      this.#target ||
      this.#busy ||
      binding.session.getSnapshot().running ||
      this.#outstanding.size ||
      !sameWork(pick.work, pictureWork(binding.eventSource.getSnapshot().entries))
    ) {
      this.#hooks.note('作品或会话已变化，或选择已过期。请重新说出修改要求。')
      return 'blocked'
    }
    const selection = choosePicture(pick.work, number)
    if (selection.kind !== 'edit') return this.#chooseEdit(pick.work, pick.text)
    return this.#deliver({ kind: 'draft', text: pick.text }, { edit: true, picture: selection })
  }
  #picture(text: string) {
    const binding = this.#binding
    if (!binding || !this.#usable(binding) || this.#target || this.#pending() || this.#wasRunning) return
    return pictureEdit(
      binding.eventSource.getSnapshot().entries,
      text,
      binding.session.getSnapshot().running || !!this.#outstanding.size,
    )
  }
  #sendPicture(text: string, picture: PictureEdit): Promise<Outcome> | Outcome {
    if (picture.kind === 'choose') return this.#chooseEdit(picture.work, text)
    if (picture.kind === 'mismatch') {
      this.#hooks.note(wrongPicture)
      return 'clarify'
    }
    return this.#deliver({ kind: 'draft', text }, { edit: true, picture })
  }
  #resumePreview(binding: Binding) {
    const waiting = this.#waitingProduct
    if (
      !waiting ||
      !this.#usable(binding) ||
      binding.session.getSnapshot().running ||
      this.#busy ||
      this.#outstanding.size
    )
      return
    const work = this.#work()
    if (work.state === 'working') return
    this.#waitingProduct = undefined
    if (work.input !== waiting.input || waiting.utterance !== this.#utterance) return this.#clearPreview()
    if (
      waiting.previous &&
      (!this.#viewing(waiting.previous) ||
        work.state !== 'complete' ||
        !work.files.some((f) => f.kind === waiting.previous?.kind))
    )
      return
    void this.#openProduct(waiting.request, undefined, waiting.previous)
  }
  async #openProduct(request: PreviewRequest, selection?: Choice, previous?: Viewed): Promise<Outcome> {
    const binding = this.#binding
    const token = ++this.#previewToken
    const current = () =>
      !!binding &&
      this.#usable(binding) &&
      this.#previewToken === token &&
      this.#at === this.#turn &&
      (!previous || this.#viewing(previous))
    if (!binding || !current()) return 'blocked'
    const tell = (outcome: Outcome, text: string, items?: PreviewCard['items']) => {
      if (!current()) return 'blocked' as const
      this.#showingProduct = true
      if (this.#hooks.preview) this.#hooks.preview({ text, items })
      else this.#hooks.note(text)
      return outcome
    }
    const changed = '当前会话已变化，未打开旧文件。'
    const approval = '请先在当前会话处理待确认的请求。'
    if (this.#pending() || this.#target) return tell('approval', approval)
    const before = this.#work()
    if (selection && selection.end !== before.end) return tell('blocked', changed)
    if (this.#busy || this.#outstanding.size) return tell('busy', '上一句仍在提交，请在任务开始后再说打开。')
    try {
      const state = await this.#api.remote.session.state({ sessionId: this.#id })
      if (!current()) return 'blocked'
      if (!state.ok) return tell('unavailable', '无法核对当前对话，未打开文件。')
      if (this.#pending() || state.value.pendingInput?.length) return tell('approval', approval)
      if (state.value.queue?.length) return tell('busy', '当前有排队中的任务，请等目标任务完成后再说打开。')
      const work = this.#work()
      if (before.input !== work.input || (before.end >= 0 && before.end !== work.end))
        return tell('blocked', changed)
      if (work.state === 'working' || binding.session.getSnapshot().running || state.value.running) {
        if (work.input >= 0 && !selection && work.state === 'working') {
          this.#waitingProduct = { request, input: work.input, utterance: this.#utterance }
          return tell('running', '作品还在制作中。保持本次通话，完成后会自动打开。')
        }
        return tell('running', '任务仍在运行，暂时没有打开文件。')
      }
      if (work.state === 'cancelled' || work.state === 'failed')
        return tell(work.state, '上一轮没有完成，未打开旧文件。')
      if (!work.files.length) return tell('unavailable', '上一轮没有可预览的作品。可以直接说出想打开的目标。')
      const pane = this.#api.sidebarRight
      if (!pane?.openResource) return tell('unavailable', '当前 DSH 没有提供文件预览，请查看本轮交付卡片。')
      if (pane.mounted && pane.mounted.getSnapshot() !== this.#id) return tell('blocked', changed)
      const pool = selection ? work.files.filter((f) => selection.paths.includes(f.path)) : work.files
      if (
        selection &&
        (pool.length !== selection.paths.length || pool.some((f, i) => f.path !== selection.paths[i]))
      )
        return tell('blocked', changed)
      const options = candidates(pool, request)
      if (options.length !== 1) {
        const shown = options.length ? options : work.files
        const pick = (this.#choices = { paths: shown.map((f) => f.path), end: work.end })
        const items = shown.map((f, index) => ({
          name: f.name,
          select: () => {
            if (!current() || pick !== this.#choices) return
            this.#choices = undefined
            void this.#openProduct({ kind: 'main', number: index + 1 }, pick)
          },
        }))
        return tell(
          'ready',
          options.length
            ? '有多个作品，请说第几个，或者点选要打开的文件。'
            : '没有匹配的文件，请从本轮作品中选择。',
          items,
        )
      }
      if (!current() || this.#pending()) return 'blocked'
      this.#choices = undefined
      // From here the active tab is expected to change intentionally.
      const updating = !!previous
      previous = undefined
      const result = showProduct(pane, this.#id, options[0])
      if (!result) return tell('blocked', changed)
      this.#viewed = { address: productAddress(this.#id, options[0]), kind: options[0].kind }
      const label = options[0].kind === 'web' ? '网页作品' : options[0].kind === 'image' ? '图片' : '文件'
      if (updating && result === 'opened')
        return tell('complete', '修改已完成，右侧已打开新版' + label + '。')
      return tell(
        'complete',
        result === 'opened' ? '已在右侧打开' + label + '预览。' : '已请求在右侧预览' + label + '。',
      )
    } catch {
      return tell('unavailable', 'DSH 没能打开预览，请核对本轮成果卡片。')
    }
  }
  #forgetQuery() {
    if (this.#detail) {
      this.#detail = undefined
      this.#hooks.excerpt?.()
    }
    if (!this.#lookup) return
    this.#lookup.close()
    this.#lookup = undefined
    this.#hooks.excerpt?.()
  }
  #isCurrent(binding: Binding, lookup: Lookup) {
    return (
      this.#lookup === lookup &&
      this.#usable(binding) &&
      this.#at === this.#turn &&
      !this.#pending() &&
      !this.#target
    )
  }
  #showQuery(lookup: Lookup) {
    const result = lookup.report
    if (typeof result === 'string') this.#hooks.note(resultNote(result))
    else {
      this.#hooks.note(lookup.request ? 'DSH 已回答这次追问。' : '已取得当前会话的最后一条回答。')
      this.#hooks.excerpt?.({ text: result.summary, history: !!lookup.request })
    }
  }
  #finishQuery(binding: Binding) {
    const lookup = this.#lookup
    if (!lookup?.request || lookup.done || !this.#isCurrent(binding, lookup)) return
    if (
      this.#outstanding.size ||
      this.#busy ||
      binding.session.getSnapshot().running ||
      this.#outcome === 'running'
    )
      return
    const last = speechTurn(binding.eventSource.getSnapshot().entries)
    lookup.settle(last)
    this.#showQuery(lookup)
  }
  async #query(raw: string, kind: Query, semantic = false): Promise<Outcome> {
    const binding = this.#binding
    if (!binding || !this.#usable(binding) || this.#turn !== this.#at) return 'blocked'
    const note = (outcome: Outcome) => {
      this.#hooks.note(resultNote(outcome))
      return outcome
    }
    if (this.#target || this.#pending()) return note('approval')
    const status = this.status
    // An unrelated ASR fragment such as “小子再没出生，” must not hide
    // a clear trailing progress question. No transcript is shared here.
    const ending =
      raw
        .split(/[，,。！？!?；;]/u)
        .map((t) => t.trim())
        .filter(Boolean)
        .at(-1) ?? raw
    const handoff = explicitHandoff(raw)
    const progress =
      (progressQuestion(raw) ||
        (handoff?.kind === 'send' && progressQuestion(handoff.text)) ||
        (semantic && asksForProgress(raw))) &&
      (!sensitive(raw) || (progressQuestion(ending) && !sensitive(ending)))
    const parallel = status === 'running' && (kind === 'history' || kind === 'result')
    if (parallel && sensitive(raw)) return note('privateResult')
    const scope = parallel ? liveQuestionScope(raw) : undefined
    const previous = scope === 'previous'
    if (parallel && !scope) return note('noResult')
    if (progress || parallel) {
      const item = (previous ? priorProgress : latestProgress)(binding.eventSource.getSnapshot().entries)
      const utterance = this.#utterance
      const revision = this.#taskRevision
      if (item && (await this.verifyProgress(item, previous))) {
        if (utterance !== this.#utterance || this.#turn !== this.#at || !this.#usable(binding))
          return 'blocked'
        if (revision !== this.#taskRevision) return 'blocked'
        this.#detail = { raw, item, taken: false, previous, revision }
        if (!previous) this.#hooks.consumed?.(item)
        this.#hooks.note(
          previous
            ? '已取得上一轮回执，当前任务继续执行。'
            : item.outcome === 'running'
              ? '已取得最近一条阶段回执。'
              : '已取得本轮最终回执。',
        )
        this.#hooks.excerpt?.({
          text: item.summary,
          history: previous,
          progress: item.outcome === 'running',
        })
        return previous ? 'running' : item.outcome
      }
      if (utterance !== this.#utterance || this.#turn !== this.#at || !this.#usable(binding)) return 'blocked'
      if (parallel && (kind === 'history' || previous)) return note('noResult')
    }
    if (kind === 'status' || status === 'running' || status === 'sending') return note(this.status)
    if (!this.#hasContext) return note(status === 'idle' || status === 'complete' ? 'noResult' : status)
    if (sensitive(raw)) return note('privateResult')
    this.#forgetQuery()
    const lookup = (this.#lookup = new Lookup(raw))
    if (kind === 'history') {
      this.#hooks.note('正在向当前 DSH 会话追问…')
      return this.#deliver({ kind: 'draft', text: historyQuestion(raw) }, { lookup })
    }
    if (status !== 'complete') return note(status)
    try {
      const state = await this.#api.remote.session.state({ sessionId: this.#id })
      if (!this.#isCurrent(binding, lookup)) return 'blocked'
      if (!state.ok) return note('unavailable')
      if (state.value.pendingInput?.length) return note('approval')
      if (state.value.running || state.value.queue?.length) return note('running')
      if (this.status !== 'complete') return note(this.status)
      const last = speechTurn(binding.eventSource.getSnapshot().entries)
      lookup.settle(last)
      this.#showQuery(lookup)
      return typeof lookup.report === 'string' ? lookup.report : 'complete'
    } catch {
      return this.#isCurrent(binding, lookup) ? note('unavailable') : 'blocked'
    }
  }
  async #reportResult(binding: Binding, lookup: Lookup): Promise<Report> {
    if (lookup.taken || !this.#isCurrent(binding, lookup)) return 'blocked'
    lookup.taken = true
    if (lookup.request && !lookup.done) await lookup.wait()
    if (!this.#isCurrent(binding, lookup)) return 'blocked'
    if (typeof lookup.report === 'string') return lookup.report
    // Do not send a cached excerpt if a new request or a replacement has
    // appeared while waiting for the device's tool.
    if (this.status !== 'complete') return this.status
    try {
      const state = await this.#api.remote.session.state({ sessionId: this.#id })
      if (!this.#isCurrent(binding, lookup) || !state.ok) return 'blocked'
      if (state.value.pendingInput?.length) return 'approval'
      if (state.value.running || state.value.queue?.length) return 'running'
      if (this.status !== 'complete') return this.status
    } catch {
      return 'blocked'
    }
    const latest = speechTurn(binding.eventSource.getSnapshot().entries)
    if (latest.end !== lookup.end) return 'blocked'
    const check = new Lookup(lookup.raw)
    check.request = lookup.request
    check.settle(latest)
    if (typeof check.report === 'string' || check.report.summary !== lookup.report.summary) return 'blocked'
    return lookup.report
  }
  /** Only the same recognized question and a single dsh_result can return
   * a bounded excerpt. Tool arguments never choose text or a session. */
  report(action: Action, raw: string, sent: Outcome | undefined): Report | Promise<Report> {
    if (!this.#binding || !this.#usable(this.#binding) || !raw.trim()) return 'blocked'
    if (this.#at !== this.#turn || this.#decision?.raw !== raw) return 'blocked'
    if (this.#decision.assistant)
      return action.name === 'dsh_route' || action.name === 'dsh_chat' || action.name === 'dsh_steer'
        ? 'chatOnly'
        : 'blocked'
    const detail = this.#detail
    if (this.#decision.stateAnswer) {
      if (action.name !== 'dsh_status' && action.name !== 'dsh_route') return 'blocked'
      if (
        this.#decision.stateAnswer.startsWith('last') &&
        previousAnswers[this.turnContext()?.previous ?? 'unknown'] !== this.#decision.stateAnswer
      )
        return 'blocked'
      return this.#decision.stateAnswer
    }
    if (detail && detail.raw === raw && ['dsh_status', 'dsh_result', 'dsh_route'].includes(action.name)) {
      if (action.name === 'dsh_status' && (detail.previous || this.#decision.query === 'history'))
        return 'blocked'
      if (detail.taken || this.#at !== this.#turn) return 'blocked'
      detail.taken = true
      if (detail.revision !== this.#taskRevision) return 'blocked'
      return this.verifyProgress(detail.item, detail.previous).then((ok): Report =>
        ok && this.#detail === detail
          ? { outcome: detail.previous ? 'running' : detail.item.outcome, summary: detail.item.summary }
          : 'blocked',
      )
    }
    if (action.name === 'dsh_route') {
      if (this.#at !== this.#turn || this.#decision?.raw !== raw) return 'blocked'
      if (this.#pending()) return 'approval'
      if (sent) return sent
      if (this.#deferred?.pending) return this.#deferred.pending
      return this.#decision.label === 'unclear' ? 'clarify' : 'chatOnly'
    }
    if (previewRequest(raw, !!this.#choiceAtStart)) {
      if (action.name === 'dsh_cancel') return 'blocked'
      return sent ?? 'blocked'
    }
    // A running previous task is not a receipt for this utterance. A
    // mismatched tool cannot turn a conversation into an acknowledgement.
    const query = this.#decision.query
    if (action.name === 'dsh_status') return query === 'status' ? this.status : 'blocked'
    if (action.name === 'dsh_result') {
      if (query !== 'result' && query !== 'history') return query === 'status' ? this.status : 'blocked'
      if (this.#lookup?.raw === raw && (this.#lookup.done || this.#lookup.request))
        return this.#reportResult(this.#binding, this.#lookup)
      return sent && sent !== 'complete' ? sent : 'blocked'
    }
    if (query) return 'blocked'
    const kind = callControl(raw).kind
    if (action.name === 'dsh_cancel') return kind === 'cancel' && sent ? sent : 'blocked'
    if ((action.name === 'dsh_chat' || action.name === 'dsh_steer') && kind === 'draft') {
      if (sent) return sent
      const held = this.#deferred
      if (held && held.raw === raw && held.turn === this.#utterance) {
        if (held.pending) return held.pending
        if (!held.allowHint || vetoAutomatic(held.text)) return 'blocked'
        const phrase = currentTask(held.text, this.#wasRunning || this.#hasContext, true)
        if (phrase) return this.#forward(held, phrase)
      }
    }
    return 'blocked'
  }
  get offer() {
    const held = this.#deferred
    if (
      !held ||
      held.pending ||
      held.revision !== this.#taskRevision ||
      held.until <= Date.now() ||
      held.turn !== this.#utterance ||
      this.#at !== this.#turn ||
      this.#target ||
      this.#pending() ||
      this.#busy ||
      !this.#binding ||
      !this.#usable(this.#binding)
    )
      return
    // Capture the exact turn in the button. A click from the last render cannot send a later utterance.
    return { text: held.text, send: () => this.#forward(held, held.text) }
  }
  #forward(held: DeferredSpeech, text: string): Promise<Outcome> {
    if (
      held !== this.#deferred ||
      held.revision !== this.#taskRevision ||
      held.until <= Date.now() ||
      held.turn !== this.#utterance ||
      !this.#binding ||
      !this.#usable(this.#binding)
    )
      return Promise.resolve('blocked')
    if (held.pending) return held.pending
    if (this.#target || this.#pending() || this.#at !== this.#turn) {
      this.#deferred = undefined
      this.#hooks.note('会话已变化，这句话未交给 DSH。')
      return Promise.resolve('blocked')
    }
    this.#clauses.clear()
    held.pending = Promise.resolve().then(() =>
      this.#deferred === held && held.turn === this.#utterance
        ? this.#deliver({ kind: 'draft', text }, { held })
        : 'blocked',
    )
    this.#hooks.note('正在交给当前 DSH…')
    return held.pending
  }
  async official(raw: string): Promise<Outcome | undefined> {
    const binding = this.#binding
    if (!binding || !this.#usable(binding)) return 'unavailable'
    if (this.#routed === this.#utterance) return 'blocked'
    this.#routed = this.#utterance
    const context = this.#inspect(true)
    const receivedAt = performance.now()
    const trace = traceRoute(this.#hooks.onRoute)
    const statusRef = this.#lastStatus
    this.#lastStatus = undefined
    const prior = this.#previous
    this.#previous = undefined
    const term = this.#term
    this.#term = undefined
    const direct = callControl(raw)
    const elliptical = ellipticalStop(raw)
    const fresh =
      !elliptical &&
      direct.kind === 'draft' &&
      !explicitHandoff(raw) &&
      !this.#pending() &&
      !recallQuery(raw) &&
      !previewRequest(raw)
    const joined = fresh ? this.#clauses.take(raw, this.#utterance, this.#taskRevision) : undefined
    const withdrawn = joined && 'withdrawn' in joined
    const spoken = joined && !withdrawn ? joined.text : raw
    this.#clauses.clear()
    // A rejected search cannot be reinterpreted as a model task, offered as
    // a manual handoff, or answered by a tool on behalf of an earlier turn.
    if (withdrawn || searchGuard(spoken)) {
      this.#topics.clear()
      trace('rule', 'unclear')
      this.#hooks.note('本句未发给 DSH。')
      return 'blocked'
    }
    const c = spoken === raw ? direct : callControl(spoken)
    const handoff = joined?.explicit ? { kind: 'send' as const, text: c.text } : explicitHandoff(spoken)
    if (direct.kind === 'stop') {
      trace('rule', 'stop')
      this.#hooks.close('已挂断，DSH 任务继续。', 'manual')
      return 'stopped'
    }
    if (direct.kind === 'quiet') {
      trace('rule', 'quiet')
      this.interrupt()
      this.#hooks.note('已打断小智，DSH 任务继续。')
      return 'stopped'
    }
    if (this.#turn !== this.#at) return 'blocked'
    const decision: TurnDecision = { raw }
    this.#decision = decision
    const hold = (allowHint: boolean, incomplete?: PendingIntent) => {
      this.#deferred = {
        revision: this.#taskRevision,
        raw,
        text: spoken,
        turn: this.#utterance,
        until: Date.now() + 30000,
        allowHint,
        incomplete,
      }
    }
    const assistant = (allowForward = true) => {
      this.#topics.observe(raw, 'chat')
      decision.label = 'chat'
      decision.assistant = true
      // Keep explicit "send my last sentence" available. A tool hint alone
      // cannot volunteer this request on the user's behalf.
      if (
        allowForward &&
        !this.#target &&
        !this.#pending() &&
        forwardable(spoken) &&
        !sensitive(spoken) &&
        !vetoAutomatic(spoken)
      )
        hold(false)
      trace('rule', 'chat')
      this.#hooks.note('本句由小智处理，未发给 DSH。')
      return 'chatOnly' as const
    }
    if (declinesComputer(spoken)) return assistant(false)
    const searchText = handoff?.kind === 'send' ? handoff.text : spoken
    if (
      term &&
      term.next === this.#utterance &&
      term.revision === this.#taskRevision &&
      term.until > Date.now() &&
      !joined &&
      !handoff &&
      !this.#target &&
      !this.#pending()
    ) {
      const selected = resolveSearchTerm(term.text, raw)
      if (selected) {
        decision.local = true
        decision.label = 'task'
        trace('rule', 'task')
        this.#topics.clear()
        return this.#deliver(
          { kind: 'draft', text: selected },
          { hint: 'separate', classifiedMs: performance.now() - receivedAt },
        )
      }
    }
    const ambiguous = ambiguousSearch(searchText)
    if (ambiguous || vagueSiteCommand(searchText)) {
      decision.local = true
      decision.label = 'unclear'
      this.#topics.clear()
      trace('rule', 'unclear')
      if (this.#target || this.#pending()) return 'approval'
      if (ambiguous)
        this.#term = {
          text: searchText,
          next: this.#utterance + 1,
          revision: this.#taskRevision,
          until: Date.now() + 25000,
        }
      const message = ambiguous ? termQuestion : '要打开首页，还是在站内搜索？请说出站点和搜索词。'
      this.#hooks.note(message)
      this.#hooks.clarify?.(message)
      return ambiguous ? 'searchTerm' : 'searchAction'
    }
    const questionType = stateQuestion(raw)
    if (questionType) {
      trace('context', 'status')
      decision.label = 'status'
      decision.query = 'status'
      const answer =
        questionType === 'previous'
          ? previousAnswers[context?.previous ?? 'unknown']
          : sessionAnswers[context?.session ?? 'unavailable']
      decision.stateAnswer = answer
      this.#hooks.note(resultNote(answer))
      return answer
    }
    if (elliptical) {
      decision.local = true
      const recent =
        !!statusRef &&
        statusRef.next === this.#utterance &&
        statusRef.revision === this.#taskRevision &&
        statusRef.until > Date.now() &&
        this.status === 'running' &&
        !this.#target &&
        !this.#pending()
      trace('context', 'unclear')
      decision.label = 'unclear'
      const prompt = stopQuestion(recent)
      this.#hooks.note(prompt)
      this.#hooks.clarify?.(prompt)
      return 'clarify'
    }
    const choice = this.#choiceAtStart?.edit
    if (choice) {
      this.#choiceAtStart = undefined
      const index = pictureOrdinal(raw)
      if (index) {
        decision.local = true
        return this.#pickEdit(choice, index)
      }
    }
    const webResult = this.#searchAtStart && shortResult(raw)
    const open = webResult ? undefined : previewRequest(raw, !!this.#choiceAtStart)
    if (open) {
      trace('rule', 'open')
      decision.local = true
      return this.#openProduct(open, this.#choiceAtStart && open.number ? this.#choiceAtStart : undefined)
    }
    const visual = sightRequest(spoken)
    if (!handoff && visual?.kind === 'target') {
      decision.local = true
      this.#hooks.note(nameWindow)
      return 'clarify'
    }
    const query = visual
      ? undefined
      : (recallQuery(raw) ?? (handoff?.kind === 'send' ? recallQuery(handoff.text) : undefined))
    if (query || c.kind === 'status' || c.kind === 'read') {
      const kind = query ?? 'status'
      decision.query = kind
      trace('rule', kind)
      this.#topics.clear()
      const revision = this.#taskRevision
      const outcome = await this.#query(raw, kind)
      if (
        this.#decision === decision &&
        revision === this.#taskRevision &&
        this.#usable(binding) &&
        kind === 'status'
      ) {
        if (outcome === 'running' || outcome === 'complete') this.#contextUntil = Date.now() + contextWindow
        if (outcome === 'running')
          this.#lastStatus = { revision, next: this.#utterance + 1, until: Date.now() + followWindow }
      }
      return outcome
    }
    if (c.kind === 'cancel') {
      decision.local = true
      if (direct.kind !== 'cancel') return 'blocked'
      trace('rule', 'cancel')
      return this.#deliver(c)
    }
    if (c.kind !== 'draft' || personalDisclosure(raw)) return
    // Read this binding for every conversation turn, even an explicit send.
    // An explicit destination bypasses model cost, delay and disagreement.
    const brief = taskBrief(
      binding.eventSource.getSnapshot().entries,
      binding.session.getSnapshot().running || this.#outstanding.size > 0,
    )
    const question = simpleQuestion(this.#target, this.#id)
    const fragment = handoff?.kind === 'send' ? handoff.text : spoken
    // Even a bare "画一只" is tagged as an art request by sightRequest.
    // Wait for its subject before routing it to the vision tools.
    if (!this.#pending() && unfinishedClause(fragment)) {
      decision.label = 'unclear'
      decision.local = true
      trace('rule', 'unclear')
      this.#clauses.hold(fragment, this.#utterance, this.#taskRevision, {
        explicit: handoff?.kind === 'send',
        expired: () => {
          if (this.#decision === decision && this.#usable(binding) && !this.#pending())
            this.#hooks.note(
              desktopLead(fragment)
                ? '还没听到要打开的应用或搜索内容，请把要求再说一遍。'
                : '还没听到完整要求，请再说一遍，例如「画一只小熊」。',
            )
        },
      })
      this.#hooks.note('还在听，接着说就好。暂未提交。')
      return 'clarify'
    }
    if (handoff) {
      trace('rule', 'task')
      this.#topics.clear()
      decision.local = true
      if (this.#target || this.#pending()) {
        this.#hooks.note('请先在 DSH 处理待确认的请求，未将转交指令当作授权。')
        return 'approval'
      }
      const text =
        handoff.kind === 'send'
          ? handoff.text
          : prior && prior.until > Date.now() && prior.turn + 1 === this.#utterance
            ? prior.text
            : undefined
      if (!text || !text.trim()) {
        this.#hooks.note('没有可以转交的上一句。请说「发给 DSH」并带上具体内容。')
        return 'clarify'
      }
      if (personalDisclosure(text)) {
        this.#hooks.note('这句话未交给 DSH，请在本机确认。')
        return 'blocked'
      }
      this.#hooks.note('按你的要求转交当前 DSH…')
      const picture = this.#picture(text)
      if (picture && picture.kind !== 'mismatch') return this.#sendPicture(text, picture)
      return this.#deliver({ kind: 'draft', text }, { classifiedMs: performance.now() - receivedAt })
    }
    const pending =
      prior && prior.until > Date.now() && prior.turn + 1 === this.#utterance ? prior.incomplete : undefined
    // Only complete user commands may short-circuit the model. The live
    // binding, approvals and task revision are checked again by #deliver.
    // A complete named application or site starts a new request, even
    // after an unrelated unanswered clarification. A relative move cannot.
    if (!handoff && this.#pageTurn && vaguePageTarget(spoken)) {
      const message = '请说出要点的按钮名称、搜索结果序号，或说“返回上一页”。'
      decision.local = true
      decision.label = 'unclear'
      trace('context', 'unclear')
      this.#hooks.note(message)
      this.#hooks.clarify?.(message)
      return 'clarify'
    }
    const desktop = !visual && desktopRequest(spoken, this.#searchAtStart)
    const inspection = visual?.kind === 'window' && !visual.edit && !pending
    const nonCommand = nonAction(spoken)
    const scope = !visual && !desktop && !nonCommand ? executionScope(spoken) : undefined
    if (scope === 'assistant') return assistant()
    if (inspection || scope === 'computer' || (desktop && (!pending || desktop.kind !== 'navigate'))) {
      this.#topics.clear()
      decision.local = true
      const relative = desktop && desktop.kind === 'navigate'
      if (this.#target || this.#pending()) {
        trace('rule', 'unclear')
        this.#hooks.note('请先在 DSH 原会话中处理待确认的请求。')
        return 'approval'
      }
      decision.label = relative ? 'edit' : 'task'
      trace(relative ? 'context' : 'rule', decision.label)
      return this.#deliver(
        { kind: 'draft', text: spoken },
        {
          hint: relative ? 'current' : 'separate',
          classifiedMs: performance.now() - receivedAt,
        },
      )
    }
    const drawing = drawingRequest(spoken)
    const hasTask = this.#wasRunning || this.#hasContext
    const classify = this.#hooks.classify
    const originalWork = brief.work ? pictureWork(binding.eventSource.getSnapshot().entries) : undefined
    const input: IntentInput = {
      brief,
      speech: spoken,
      ...(pending ? { pending } : {}),
      ...(context ? { context } : {}),
    }
    const canRoute = !this.#target && !this.#pending() && !sensitive(spoken)
    const conflict = canRoute && this.#topics.conflict(raw)
    if (conflict) {
      trace('context', 'unclear')
      decision.local = true
      decision.label = 'unclear'
      this.#hooks.note(conflict)
      this.#hooks.clarify?.(conflict)
      return 'clarify'
    }
    const fast =
      nonCommand ??
      (canRoute
        ? (localIntent(
            input,
            this.#contextUntil > Date.now() && this.#spokenRevision === this.#taskRevision,
          ) ?? taskLaneIntent(input))
        : undefined)
    let result: Classification | undefined = fast?.value
    const revisionAtRoute = this.#taskRevision
    const epochAtRoute = this.#routeEpoch
    if (!fast && classify && canRoute) {
      const utterance = this.#utterance
      const routing = (this.#routing = new AbortController())
      this.#hooks.note('正结合当前 DSH 任务判断这句话…')
      result = await decide(classify, this.#id, input, routing.signal)
      if (
        routing.signal.aborted ||
        this.#routing !== routing ||
        this.#utterance !== utterance ||
        this.#decision !== decision ||
        epochAtRoute !== this.#routeEpoch ||
        this.#at !== this.#turn ||
        !this.#usable(binding) ||
        this.#pending()
      )
        return 'blocked'
      this.#routing = undefined
    }
    if (
      originalWork &&
      (binding.session.getSnapshot().running ||
        this.#outstanding.size ||
        !sameWork(originalWork, pictureWork(binding.eventSource.getSnapshot().entries)))
    ) {
      decision.local = true
      this.#hooks.note('刚才的作品或会话已变化，未发送。请再说一次。')
      return 'blocked'
    }
    const veto = vetoAutomatic(spoken)
    const revision = revisionIntent(spoken)
    const interpretation = typeof result === 'object' ? resolveMeaning(result, input, hasTask) : undefined
    // A general request can sound like a task. Require evidence from the
    // user's own words before starting new work, including offline fallback.
    const computer =
      scope === 'review' ||
      !!visual ||
      !!drawing ||
      !!desktop ||
      fast?.value.label === 'task' ||
      (!!pending &&
        typeof result === 'object' &&
        result.link !== 'none' &&
        executionScope(pending.speech) === 'review')
    if (!computer && (interpretation?.label === 'task' || result === 'task')) return assistant()
    const tier = fast?.layer ?? (classify ? 'model' : 'context')
    const record = (label: RouteLabel | 'fallback') => {
      if (!canRoute) return
      trace(tier, !fast && !result ? 'fallback' : label)
      this.#topics.observe(raw, label === 'fallback' ? undefined : label)
    }
    if (interpretation?.label === 'status') {
      record('status')
      decision.label = 'status'
      decision.query = 'status'
      const status = await this.#query(raw, 'status', true)
      if (this.#decision === decision && this.#usable(binding)) {
        if (status === 'running' && revisionAtRoute === this.#taskRevision)
          this.#lastStatus = {
            revision: revisionAtRoute,
            next: this.#utterance + 1,
            until: Date.now() + followWindow,
          }
        if (status === 'running' || status === 'complete') this.#contextUntil = Date.now() + contextWindow
      }
      return status
    }
    if (interpretation?.label === 'cancel') {
      record('unclear')
      decision.local = true
      decision.label = 'unclear'
      const prompt = '还没有停止任务。要停止当前 DSH 任务，请说“关闭任务”。'
      this.#hooks.note(prompt)
      this.#hooks.clarify?.(prompt)
      return 'clarify'
    }
    // Answer a grounded read-only question without adding another prompt to
    // the running agent. Explicit handoffs and multi-action plans stay intact.
    if (
      interpretation?.label === 'ask' &&
      !interpretation.plan &&
      !question &&
      !pending &&
      typeof result === 'object' &&
      result.target === 'current' &&
      result.link === 'none' &&
      this.status === 'running'
    ) {
      decision.label = 'ask'
      decision.query = 'history'
      record('ask')
      return this.#query(raw, 'history')
    }
    // The semantic decision comes first, even when a picture exists.
    // Legacy heuristics are only a fallback for an unavailable adapter.
    const picture = interpretation
      ? interpretation.label === 'edit' && !interpretation.sessionEdit && brief.work
        ? editTarget(
            binding.eventSource.getSnapshot().entries,
            interpretation.text ?? spoken,
            this.#wasRunning || binding.session.getSnapshot().running || !!this.#outstanding.size,
          )
        : undefined
      : drawing?.kind === 'request'
        ? undefined
        : this.#picture(spoken)
    if (picture) {
      decision.local = true
      decision.label = picture.kind === 'edit' ? 'edit' : 'unclear'
      record(decision.label)
      return this.#sendPicture(interpretation?.text ?? c.text, picture)
    }
    if (!interpretation) {
      if (drawing?.kind === 'request' && !visual && !this.#target && !this.#pending()) {
        decision.local = true
        decision.label = 'task'
        record('task')
        this.#hooks.note('正在把绘画要求交给当前 DSH…')
        return this.#deliver({ kind: 'draft', text: c.text })
      }
    }
    const label =
      interpretation?.label ??
      constrainLabel(typeof result === 'string' ? result : undefined, spoken, hasTask)
    decision.label = label
    if (label === 'unclear') decision.local = true
    const fallback = label === undefined
    const send = label === 'task' || label === 'edit' || label === 'ask'
    const phrase = send
      ? (interpretation?.text ?? c.text)
      : fallback
        ? currentTask(spoken, hasTask)
        : undefined
    const continuation = hasTask && revisionRequest(spoken)
    if (fallback && phrase && !computer && !continuation) return assistant()
    record(label ?? (phrase ? 'task' : 'fallback'))
    if (!phrase && !question) {
      if (forwardable(spoken) && !this.#target && !this.#pending() && this.#turn === this.#at) {
        const topic =
          !label && !veto && !sensitive(spoken) && drawingSubject(spoken) ? classifyLocal(spoken) : undefined
        const subjectOnly = topic?.confident && topic.topic === 'art'
        hold(
          fallback && !veto && !subjectOnly && (computer || continuation),
          label === 'unclear' ? unfinished(spoken, interpretation?.missing ?? 'intent') : undefined,
        )
        if (subjectOnly) {
          decision.local = true
          decision.label = 'unclear'
          const message = '我听到一个画面主题。想新画一幅，还是修改现在的作品？'
          this.#hooks.note(message)
          this.#hooks.clarify?.(message)
          return 'clarify'
        } else if (
          !hasTask &&
          (interpretation?.missing === 'target' || (!interpretation && revision === 'edit' && !veto))
        ) {
          decision.label = 'unclear'
          decision.local = true
          this.#hooks.note('听到了修改要求，但当前会话没有可接续的任务。可点「发给 DSH」。')
        } else if (
          (!interpretation || label === 'chat') &&
          revision === 'feedback' &&
          hasTask &&
          spoken.length <= 64 &&
          !sensitive(spoken) &&
          !this.#busy
        ) {
          this.#clauses.hold(spoken, this.#utterance, this.#taskRevision, { feedback: true })
          this.#hooks.note('这条评价还没发送。接着说「再改一下」，可连同评价发给 DSH。')
        } else if (label === 'unclear') {
          if (interpretation?.missing) {
            const message = clarifyIntent(interpretation.missing)
            this.#hooks.note('还没提交。' + message)
            if (interpretation.missing !== 'intent') this.#hooks.clarify?.(message)
          } else this.#hooks.note('未提交。请说完整要求，例如「画一只小熊」，或点「发给 DSH」。')
        } else if (fallback && classify) {
          this.#hooks.note(
            sensitive(spoken) ? '本句跳过模型判断，未交给 DSH。' : '意图模型未返回有效结果，本机未自动发送。',
          )
        } else this.#hooks.note('本句只和小智聊，未发给 DSH。')
      } else if (this.#target || this.#pending()) this.#hooks.note('DSH 正等待你在电脑上处理请求。')
      return
    }
    if (
      !phrase &&
      question &&
      (/[?？]$/u.test(raw.trim()) || /^(?:你好|谢谢|今天天气|讲个故事|小智你好)/u.test(c.text))
    )
      return
    decision.local = true
    this.#hooks.note(
      question
        ? '正在回答当前问题…'
        : interpretation?.plan
          ? '正在将 ' + interpretation.plan.length + ' 个步骤一起交给当前 DSH…'
          : '正在交给当前 DSH…',
    )
    return this.#deliver(
      { kind: 'draft', text: phrase ?? c.text },
      {
        edit: interpretation?.sessionEdit ? 'session' : label === 'edit',
        hint: interpretation?.delivery,
        classifiedMs: performance.now() - receivedAt,
      },
    )
  }
  async heard(raw: string) {
    const binding = this.#binding
    if (!binding || !this.#usable(binding) || this.#busy) return
    const note = (message: string) => {
      if (this.#binding === binding && this.#hooks.visible()) this.#hooks.note(message)
    }
    const c = controlText(raw)
    if (c.kind === 'invalid') return note('没有听清，请再说一遍。')
    if (searchGuard(raw)) return note('本句未发给 DSH。')
    if (this.#reader?.echo(raw)) return note('听到了刚才的朗读，没有发送。')
    if (c.kind === 'stop') return this.#hooks.close('已关麦，任务继续。', 'manual')
    this.interrupt()
    if (c.kind === 'quiet') return note('朗读已停，可以继续说。')
    if (this.#turn !== this.#at) return note('对话状态已变化，未发送，请再说一次。')
    const choice = this.#choiceAtStart?.edit
    if (choice) {
      this.#choiceAtStart = undefined
      const index = pictureOrdinal(raw)
      if (index) {
        await this.#pickEdit(choice, index)
        return
      }
    }
    const open =
      this.#searchAtStart && shortResult(raw) ? undefined : previewRequest(raw, !!this.#choiceAtStart)
    if (open) {
      await this.#openProduct(open, open.number ? this.#choiceAtStart : undefined)
      return
    }
    const query = recallQuery(raw)
    if (c.kind === 'status' || query === 'status')
      return note(
        binding.session.getSnapshot().running ? 'DSH 正在工作，可以直接插话。' : '目前没有运行中的任务。',
      )
    if (c.kind === 'create' || c.kind === 'resume') return note('请在 DSH 中新建或选择会话。')
    if (query === 'history') {
      await this.#query(raw, query)
      return
    }
    if (c.kind === 'read' || query === 'result') {
      if (this.status !== 'complete') return note(resultNote(this.status))
      const text = lastTurn(binding.eventSource.getSnapshot().entries, true).text
      if (!text || this.muted) return note(this.muted ? '请先开启朗读。' : '还没有可读的回答。')
      this.#reader?.start()
      this.#reader?.accept(text, true)
      return
    }
    if (personalDisclosure(raw)) return this.#hooks.close('已关麦。这句话未交给 DSH。')
    const picture = c.kind === 'draft' && this.#picture(c.text)
    if (picture) await this.#sendPicture(c.text, picture)
    else await this.#deliver(c)
  }
  async submitText(raw: string, next = false): Promise<Outcome> {
    const text = raw.trim()
    if (!text || text.length > 480 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
      this.#hooks.note('请输入 1 至 480 个字符。')
      return 'blocked'
    }
    if (this.#busy || this.#stopping) return 'busy'
    this.#clauses.clear()
    this.begin()
    return this.#deliver({ kind: 'draft', text }, { input: { next } })
  }
  async #deliver(
    c: ReturnType<typeof controlText>,
    { lookup, edit = false, picture, input, hint, held, classifiedMs }: DeliveryOptions = {},
  ): Promise<Outcome> {
    const binding = this.#binding
    if (!binding || !this.#usable(binding)) return 'unavailable'
    if (this.#busy || this.#stopping) {
      this.#hooks.note('上一句仍在提交，请稍后再说。')
      return 'busy'
    }
    const utterance = this.#utterance
    const note = (message: string, result: Outcome = 'blocked') => {
      if (this.#binding === binding && this.#hooks.visible() && utterance === this.#utterance)
        this.#hooks.note(message)
      return result
    }
    const changed = '对话状态已变化，未发送，请再说一次。'
    if (this.#turn !== this.#at || this.#target !== this.#pending()) return note(changed)
    // Typed requests and explicit replays do not always enter via official().
    if (!lookup && c.kind === 'draft' && searchGuard(c.text)) return note('本句未发给 DSH。')
    this.#busy = true
    const revision = this.#taskRevision
    if (c.kind === 'cancel') {
      this.#stopping = true
      this.#hooks.stateChanged?.()
    }
    let submitted: string | undefined
    const forgetRejected = () => {
      if (!submitted) return
      if (this.#startRequest === submitted) this.#startRequest = ''
      if (this.#revision?.id === submitted) this.#revision = undefined
      this.#outstanding.delete(submitted)
      this.#browserRequests.delete(submitted)
      this.#timings.drop(submitted)
    }
    try {
      const state = await this.#api.remote.session.state({ sessionId: this.#id })
      if (!this.#usable(binding) || utterance !== this.#utterance) return 'blocked'
      if (!state.ok) return note('无法核对当前会话，未发送。')
      if (
        held &&
        (held !== this.#deferred || held.revision !== this.#taskRevision || held.until <= Date.now())
      )
        return note(changed)
      if (this.#turn !== this.#at || this.#target !== this.#pending()) return note(changed)
      const pending = state.value.pendingInput ?? []
      const current = binding.session.getSnapshot()
      if (
        picture &&
        (this.#target ||
          pending.length ||
          current.running ||
          state.value.running ||
          state.value.queue?.length ||
          this.#outstanding.size ||
          !sameWork(picture.work, pictureWork(binding.eventSource.getSnapshot().entries)))
      )
        return note(changed)
      if (lookup) {
        if (!this.#isCurrent(binding, lookup)) return 'blocked'
        if (pending.length) return note(resultNote('approval'), 'approval')
        if (current.running || state.value.running || state.value.queue?.length || this.#outstanding.size)
          return note(resultNote('running'), 'running')
      }
      if (c.kind === 'cancel') {
        if (this.#taskRevision !== revision || this.#spokenRevision !== revision) return note(changed)
        if (!current.running || !state.value.running)
          return !current.running && !state.value.running ? note('没有运行中的任务。', 'idle') : note(changed)
        const response = await binding.session.cancel()
        // A terminal event may have arrived before the RPC completed.
        // Don't overwrite the more recent receipt with a request acknowledgement.
        if (response.ok && this.#taskRevision !== revision) return 'cancelling'
        return note(
          response.ok ? '已请求停止当前任务。' : '未能确认停止，请检查会话。',
          response.ok ? 'cancelling' : 'failed',
        )
      }
      const desktop = !picture && !lookup ? desktopRequest(c.text, this.#searchAtStart) : undefined
      if (this.#target || pending.length) {
        if (input || desktop) return note('请先在 DSH 原会话中处理待确认的请求。', 'approval')
        const prompt = simpleQuestion(this.#target, this.#id)
        if (!prompt || pending.some((k) => k !== 'question'))
          return note('请在 DSH 处理当前请求，语音不会代为审批。', 'approval')
        const reply = questionAnswer(prompt, c.text)
        if (!reply) return note('没有听清回答，请再说一遍。')
        this.#startReading()
        await prompt.request.answer(reply)
        return note('已回答，继续听你说。', 'running')
      }
      if (current.awaitingFirstTurn && !current.running) return note('DSH 正在启动，请稍后再说。')
      const active = current.running || state.value.running
      if (desktop?.kind === 'navigate' && desktop.resultIndex && shortResult(c.text)) {
        if (this.#pageTurn !== 'search' || this.#pageEpochAtStart !== this.#routeEpoch)
          return note(missingPage, 'clarify')
        if (this.#work().files.length) {
          const prompt = '这轮也有附件。请说“打开第一条搜索结果”或“打开第一个文件”。'
          this.#hooks.clarify?.(prompt)
          return note(prompt, 'clarify')
        }
      }
      if (
        desktop?.kind === 'navigate' &&
        (!this.#pageTurn ||
          this.#pageUntil <= Date.now() ||
          this.#computer !== 'returned' ||
          (this.#spokenRevision !== this.#taskRevision && this.#pageEpochAtStart !== this.#routeEpoch) ||
          this.#outstanding.size ||
          state.value.queue?.length ||
          (input?.next && active) ||
          current.running !== state.value.running)
      ) {
        this.#hooks.clarify?.(missingPage)
        return note(missingPage, 'clarify')
      }
      const mode = deliveryMode(c.text, active, input?.next, hint)
      const correction = lookup || input || desktop ? undefined : modelTerm(c.text)
      const text = correction?.text ?? c.text
      const sight = lookup ? undefined : sightRequest(text)
      const id = lookup
        ? crypto.randomUUID()
        : desktop && !sight
          ? newDesktopId()
          : requestId(text, picture?.pin)
      const review = registerReview(id, this.#id, text)
      if (review) {
        if (!(await review)) return note(changed)
        if (!this.#usable(binding) || this.#utterance !== utterance) return 'blocked'
        if (this.#turn !== this.#at || this.#target !== this.#pending() || revision !== this.#taskRevision)
          return note(changed)
      }
      this.#startRequest = id
      submitted = id
      this.#outstanding.set(id, mode)
      if (mode === 'steer') this.#hooks.progress?.()
      if (
        !lookup &&
        edit !== 'session' &&
        (edit || revisionRequest(text)) &&
        this.#viewed &&
        this.#viewing(this.#viewed)
      )
        this.#revision = { id, view: this.#viewed }
      if (lookup) lookup.request = id
      if (desktop && !sight) {
        const results =
          !desktop.resultIndex &&
          (desktop.query ||
            (this.#pageTurn === 'search' && desktop.kind === 'navigate' && !desktop.moves?.includes('back')))
        this.#browserRequests.set(id, !isPageIntent(desktop) ? 'app' : results ? 'search' : 'page')
        this.#timings.submitted(id, classifiedMs)
      } else if (!lookup && !sight && !this.#reader && browserRequest(text, true))
        this.#browserRequests.set(id, 'app')
      const reply = await binding.session.prompt([{ type: 'text', text }], mode, undefined, id)
      if (!reply.ok || !reply.value.accepted) forgetRejected()
      else this.#timings.accepted(id)
      if (!this.#usable(binding) || this.#turn !== this.#at || this.#utterance !== utterance) return 'blocked'
      // An observed user/message already consumed this id. Its execution or
      // completion event is more recent than this late RPC acknowledgment.
      if (reply.ok && reply.value.accepted && !this.#outstanding.has(id)) return this.#outcome
      if (!reply.ok || !reply.value.accepted) {
        if (lookup && this.#lookup === lookup) this.#forgetQuery()
        return note('发送未确认，请先核对当前会话。', 'failed')
      }
      this.#hasContext = true
      if (lookup) return note('正在由当前 DSH 会话回答…', 'running')
      if (active && mode === 'queue') return note('DSH 已接收，排在当前任务之后。', 'running')
      if (picture) return note('已交给当前 DSH 续改，等待读取原图和复核结果。', 'running')
      if (sight?.kind === 'window')
        return note('已交给 DSH 查看指定窗口，请在会话中处理应用授权。', 'running')
      if (sight?.kind === 'art') return note('已交给 DSH，等待作品画面核验。', 'running')
      return note(
        (mode === 'steer'
          ? 'DSH 已提交插话'
          : edit || revisionRequest(text)
            ? '已发送至当前 DSH，接着上一轮修改'
            : '已发送至当前 DSH') +
          (correction ? ' · “' + correction.original + '”已改为 3D' : ' · 可以继续说'),
        'running',
      )
    } catch {
      forgetRejected()
      if (lookup && this.#lookup === lookup) this.#forgetQuery()
      if (!this.#usable(binding) || this.#turn !== this.#at || this.#utterance !== utterance) return 'blocked'
      return note('连接未确认，请核对当前会话。', 'failed')
    } finally {
      this.#busy = false
      this.#stopping = false
      if (lookup) this.#finishQuery(binding)
      this.#hooks.stateChanged?.()
      this.#resumePreview(binding)
    }
  }
  #startReading() {
    if (!this.#speak) return
    this.#reading = true
    this.#text = this.#attempt = ''
    this.#reader?.start()
  }
  dispose() {
    this.#timings.clear()
    this.#abortRoute()
    this.#previous = undefined
    this.#hooks.progress?.()
    this.#clearPreview()
    this.#forgetQuery()
    this.#binding = undefined
    this.#deferred = undefined
    this.#clauses.clear()
    this.#hasContext = false
    this.#target = undefined
    this.#viewed = undefined
    this.#outstanding.clear()
    this.#browserRequests.clear()
    this.#pageUntil = 0
    this.#pageTurn = false
    this.#computerCalls.clear()
    this.#computer = undefined
    this.#startRequest = ''
    this.#turn++
    this.interrupt()
    for (const off of this.#off.splice(0)) off()
    const ref = this.#ref
    this.#ref = undefined
    ref?.release()
  }
}
