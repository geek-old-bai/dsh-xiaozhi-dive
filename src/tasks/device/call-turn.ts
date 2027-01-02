// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { previewRequest } from '../dsh/follow-up.ts'
import { revisionIntent, joinRevision } from '../dsh/revision-intent.ts'
import { taskControl, uncertainControl } from '../dsh/task-control.ts'
import { recallQuery } from '../dsh/recall.ts'
import type { Action, Outcome, Report } from '../mcp/contract.ts'
import { callControl } from '../dsh/speech.ts'
import { drawingRequest, drawingSubject } from '../dsh/drawing-request.ts'
import { partialCommand } from '../dsh/current-task.ts'
import { desktopCaption, desktopLead, desktopSettleMs, joinDesktop } from '../../dsh/desktop-fragment.ts'

// The official endpoint is manual. Allow a short pause inside an instruction,
// e.g. “创建一个，3D 小车”. Explicit user endMs still takes priority in VoiceGate.
export const callEndFrames = 34
const settleMs = 135
const incompleteMs = 680
const maxWaitForTranscript = 1250
const trim = (s: string) => s.trim().replace(/[，。！？、,.!?;；\s]+$/u, '')
// A partial “读一下刚才的” also sounds like a complete local replay.
// Allow the noun to arrive before choosing between replay and a fresh lookup.
const readLead =
  /^(?:好的?[,， ]*)?(?:小智[,， ]*)?(?:请|帮我|给我|再){0,3}(?:读|读取|念|朗读|播报)(?:一下|下)?(?:刚才|刚刚|当前|本轮)?的?(?:任务的?)?[,，。 …]*$/u

// Only a short drawing prefix without an object is safe to carry across
// microphone turns. Never carry a control, a question or a complete request.
function drawingLead(raw: string) {
  if (!raw || raw.length > 48 || /[?？\p{Cc}\p{Cf}]/u.test(raw)) return
  const plain = raw.trim().replace(/[，,、。…!！.\s]+$/u, '')
  return drawingRequest(plain)?.kind === 'lead' ? plain : undefined
}

/** Official speech can describe a tool call even when the device never
 * received one. A status lookup does not count as a submitted edit. */
function claimsSubmission(s: string, verifiedStatus: boolean) {
  if (
    /(?:未(?:能|曾)?|没有|没能|还没|尚未|无法|不能|没法|不(?:会|能)|要不要|是否|可以帮你|需要我|请你)(?:成功|把.{1,12})?(?:交给|转交|转给|发送|发给|提交|转达|收到|传给)/u.test(
      s,
    ) &&
    !/(?:已(?:经)?|成功|又|刚刚)(?:把.{1,12})?(?:交给|转交|发送|发给|提交|转达|收到|传给)/u.test(s)
  )
    return false
  const transfer =
    /(?:交给|交到|发(?:送)?(?:给|到)?|转发(?:给|到)?|转给|转到|传给|通知|提交(?:给|到)?|转交(?:给|到)?|交由|转达给?|下发给?|递交给?)(?:了|到)?(?:你的|本机的?|本地的?|这边的)?(?:电脑(?:小?助手)?|计算机|桌面助手|助手|dsh)/iu
  if (
    transfer.test(s) &&
    /(?:已(?:经)?|我帮你|我把|我这边|刚刚|刚才|成功|好[的啦]|收到了|收到啦|了|啦|咯)/u.test(s)
  )
    return true
  if (
    /(?:已(?:经)?|刚刚|我帮你|我把).{0,22}(?:让|叫)(?:了|到)?(?:你的|本机的)?(?:电脑助手|计算机|桌面助手|dsh)/iu.test(
      s,
    )
  )
    return true
  if (
    /(?:已(?:经)?|帮你)(?:成功)?(?:提交|发送|转交|下发|取消|停止)(?:了|成功|任务|当前任务|请求|指令|给电脑|给dsh)/iu.test(
      s,
    )
  )
    return true
  if (verifiedStatus) return false
  return /(?:电脑(?:小?助手)?|桌面助手|dsh).{0,12}(?:(?:已(?:经)?|刚刚)?(?:接到|收到|接收|受理|接手|开始处理)(?:了|啦|任务|请求|指令|你的)?|已经?(?:开始|执行|取消|停止|完成)|正在(?:处理|执行|操作|制作|画))/iu.test(
    s,
  )
}

// A declined or already accepted tool request is not evidence of a
// malfunction. Only inspect speech on a turn that requested a DSH action.
function claimsFailure(s: string) {
  return /(?:电脑(?:助手)?|计算器|应用|软件|dsh)(?:那边|这边|那里|这里|好像|似乎|可能|现在|暂时|又|还|的任务|任务|请求|指令){0,5}(?:有(?:一?点|些)?问题|出(?:了|了点)?(?:问题|故障|错)|(?:提交|发送|转交|连接|操作)(?:不了|不(?:过)?去|不上|失败)|(?:没能|无法|没法|不能)(?:提交|发送|转交|连接))|(?:提交|发|转交)(?:到|给)电脑(?:那边|助手)?(?:失败|没成功|不成功)/iu.test(
    s,
  )
}

/** Partial captions may be cumulative or the suffix after a natural pause.
 * Do not associate unrelated commands, approval words or explicit controls
 * with an earlier request. Never use a model's own caption as user speech. */
export function mergeSpeech(before: string, incoming: string): string {
  const lead = drawingLead(before)
  const first = lead ?? trim(before)
  const next = trim(incoming)
  if (!first) return incoming.trim()
  const desktop = joinDesktop(before, incoming)
  if (desktop !== undefined) return desktop
  if (previewRequest(first)?.bare && next && !next.startsWith(first) && !first.endsWith(next))
    return first + incoming.trim()
  // STT may append a standalone question mark or revise only the final
  // punctuation. Preserve that evidence before deduplicating the captions.
  const cancelling = taskControl(before) === 'cancel'
  if (cancelling && uncertainControl(incoming))
    return next.startsWith(first) ? incoming.trim() : first + incoming.trim()
  if (cancelling && next && first.startsWith(next) && next !== first) return incoming.trim()
  if (!next || first.endsWith(next) || first.startsWith(next)) return before
  // Only join a control inside this utterance, never the previous voice turn.
  // A later correction can retract a cancellation before dispatch.
  const full = next.startsWith(first) ? incoming.trim() : first + incoming.trim()
  const operation = taskControl(full)
  if (operation === 'cancel' && uncertainControl(before)) return before
  if (operation) return full
  if (cancelling) {
    if (/^(?:不|别|先别|算了|等等|撤回|说错|还是|等一下)/u.test(next)) return '算了'
    return full
  }
  const expanded = drawingRequest(next)
  if (expanded?.kind === 'request' && drawingSubject(first) === expanded.subject) return incoming.trim()
  if (
    drawingRequest(first)?.kind === 'request' &&
    /^(?:算了|先等等|先别画|不用画|不画|不要画|别画|取消画画|打断一下|停一下|取消)(?:了|吧|啊)?$/u.test(
      next,
    )
  )
    return '停一下'
  if (next.startsWith(first) && recallQuery(incoming)) return incoming.trim()
  if (
    /^(?:小智|你好小智|请|帮我|小智请|小智请帮我|刚才|刚才的|刚才任务的|任务的|当前会话|请问)$/u.test(
      first.replace(/[，,、\s]/gu, ''),
    ) &&
    recallQuery(first + next)
  )
    return first + incoming.trim()
  if (
    recallQuery(first) &&
    /^(?:还是|先|那就)?(?:别|不|算了|取消|打住|暂停|停|撤回|等一下|等等)/u.test(next)
  )
    return '算了'
  if (
    recallQuery(first) === 'status' &&
    recallQuery(next) === 'result' &&
    recallQuery(first + next) === 'result'
  )
    return first + '，' + incoming.trim()
  // A retraction received while the turn is still settling supersedes an edit.
  if (
    revisionIntent(first) === 'edit' &&
    /^(?:算了|不改了|不用了|先别改|不要改|别改|取消修改|先不改|不需要改|先等等)(?:了|吧|啊)?$/u.test(next)
  )
    return incoming.trim()
  if (callControl(first).kind !== 'draft' || callControl(next).kind !== 'draft') return before
  if (next.length > 480 || first.length + next.length > 480) return before
  if (lead) {
    const suffix = next.startsWith(lead)
      ? incoming
          .trim()
          .slice(lead.length)
          .replace(/^[，,、。….\s]+/u, '')
      : incoming.trim()
    const joined = lead + suffix
    if (drawingSubject(suffix) && drawingRequest(joined)?.kind === 'request') return joined
    return next.startsWith(lead) ? incoming.trim() : before
  }
  if (next.startsWith(first)) return incoming.trim()
  if (revisionIntent(first) === 'feedback') return joinRevision(first, incoming) ?? before
  if (/^(?:小智|请|帮我|给我|我想|我想要|你好小智|小智你好|嗯|呃)$/u.test(first)) return incoming.trim()
  if (/^(?:创建|新建|生成|修改|停止|取消|删除|运行|执行|忽略|小智|让电脑助手|打开|关闭)/u.test(next))
    return before
  if (
    /^(?:其中|另外一|一辆|另一辆|颜色|车身|带有|用(?:红|蓝|白|黑|绿|黄|紫)|并且|再加|然后把|改成|改为|换成)/u.test(
      next,
    )
  )
    return first + '，' + incoming.trim()
  if (
    /(?:一个|一辆|两个|两辆|创建|生成|做个|建个|改成|改为|换成|3\s*[dD]|三\s*[Dd])$/u.test(first) &&
    /^(?:3\s*[dD]|三[地滴弟的维]|山地|小车|车|小汽车|汽车|一个|一辆|两辆|两个|一种|蓝色|红色|模型|飞机|机器人|房子)/u.test(
      next,
    )
  )
    return first + incoming.trim()
  return before
}

export type CallRouter = {
  live(): boolean
  waitForDecision?: boolean
  localOnly?(text: string): boolean
  statusQuery?(text: string): boolean
  resultQuery?(text: string): boolean
  caption(text: string): void
  heard(text: string): Promise<Outcome | undefined>
  report(action: Action, text: string, result: Outcome | undefined): Report | Promise<Report>
  reply(ticket: number, outcome: Outcome, summary?: string): Promise<unknown>
  interrupted(): void
  missing?(): void
  deniedClaim?(): void
  localReady?(): boolean
  localTranscript?(clip: Int16Array, signal: AbortSignal): Promise<string | undefined>
}

// Only the existing short-subject check can benefit from an early start.
// Never run a second recognizer on a complete command or desktop request.
function needsDrawingCheck(text: string) {
  const subject = drawingSubject(text)
  if (
    subject &&
    subject.length <= 12 &&
    !desktopCaption(text) &&
    callControl(text).kind === 'draft' &&
    !drawingRequest(text)
  )
    return subject
}

/** One submission at most per voice turn. A bounded settling period joins STT
 * fragments and allows MCP to arrive before STT. Closing never retries a prompt. */
export class CallTurn {
  #router: CallRouter
  #closed = false
  #listening = true
  #text = ''
  #withdrawn = false
  #settle?: ReturnType<typeof setTimeout>
  #settleUntil = 0
  #deadline?: ReturnType<typeof setTimeout>
  #delivery?: Promise<Outcome | undefined>
  #query?: ReturnType<typeof recallQuery>
  #verified = false
  #hasSummary = false
  #acceptedTask = false
  #actionState?: Outcome
  #receiptBlocked = false
  #said = ''
  #evidence?: Int16Array
  #verify = new AbortController()
  #candidate?: { subject: string; result: Promise<string | undefined>; signal: AbortSignal }
  #local = false
  #deciding = false
  #feedback = false
  #awaiting = 0
  #accepting = 0
  #buffer: (() => void)[] = []
  #pending = new Map<number, Action>()
  #seen = new Set<number>()
  #responses = new Set<Promise<void>>()
  constructor(router: CallRouter) {
    this.#router = router
  }
  #valid() {
    return !this.#closed && this.#router.live()
  }
  /** The same short, VAD-accepted turn can corroborate a truncated drawing
   * request. A noun alone, a second turn, or model text can never supply it. */
  evidence(clip: Int16Array) {
    if (
      this.#valid() &&
      this.#router.localTranscript &&
      clip.length <= 16000 * 6 &&
      !this.#delivery &&
      !this.#withdrawn &&
      !this.#candidate &&
      !this.#verify.signal.aborted
    ) {
      this.#evidence?.fill(0)
      this.#evidence = clip
      this.#prepare()
    } else clip.fill(0)
  }
  #prepare() {
    if (!this.#text || !this.#evidence || !this.#router.localReady?.()) return
    const subject = needsDrawingCheck(this.#text)
    if (subject) this.#startCheck(subject)
  }
  #startCheck(subject: string) {
    const clip = this.#evidence
    const recognize = this.#router.localTranscript
    if (!clip || !recognize || this.#verify.signal.aborted) return
    this.#evidence = undefined
    const signal = AbortSignal.any([this.#verify.signal, AbortSignal.timeout(3200)])
    const erase = () => {
      clip.fill(0)
    }
    signal.addEventListener('abort', erase, { once: true })
    const result = (async () => {
      try {
        return await recognize(clip, signal)
      } catch {
        return undefined
      } finally {
        signal.removeEventListener('abort', erase)
        erase()
      }
    })()
    this.#candidate = { subject, result, signal }
    return this.#candidate
  }
  #discard() {
    this.#verify.abort()
    this.#candidate = undefined
    this.#evidence?.fill(0)
    this.#evidence = undefined
  }
  async #heard() {
    try {
      const subject = this.#candidate || this.#evidence ? needsDrawingCheck(this.#text) : undefined
      const prepared = this.#candidate
      const check = prepared ?? (subject && this.#startCheck(subject))
      if (check && check.subject === subject) {
        const local = await check.result
        if (!this.#valid() || this.#withdrawn) return
        const valid = !check.signal.aborted && (!prepared || this.#router.localReady?.())
        const full = local && valid ? drawingRequest(local) : undefined
        if (local && full?.kind === 'request' && full.subject === subject) {
          this.#text = local
          this.#router.caption(local)
        }
      }
    } finally {
      this.#discard()
    }
    return this.#valid() ? this.#router.heard(this.#text) : undefined
  }
  /** Device output is not evidence of delivery. Suppress a spoken success
   * claim, including its buffered audio, unless this turn was accepted. */
  deviceCaption(text: string, play: () => void) {
    if (!this.#valid()) return
    this.#said = (this.#said + text.normalize('NFKC').replace(/[\s,。!、]/gu, '')).slice(-260)
    if (
      this.#router.waitForDecision &&
      ((this.#hasSummary &&
        /(?:没(?:有|能)?|未(?:能)?|无法|还没)(?:拿到|收到|读取到?|获取到?|找到|看到|查到|返回|提供)?(?:这次|本轮|具体的?|任务的?|结果的?|内容的?)?(?:摘要|简报)|(?:摘要|简报)(?:还|暂时)?(?:没有|没拿到|没收到|拿不到|读不了|无法读取)/u.test(
          this.#said,
        )) ||
        (!this.#acceptedTask && !this.#accepting && claimsSubmission(this.#said, this.#verified)) ||
        (!this.#query &&
          this.#actionState &&
          ['blocked', 'chatOnly', 'clarify', 'running', 'sending', 'complete'].includes(
            this.#actionState,
          ) &&
          claimsFailure(this.#said)))
    ) {
      this.#receiptBlocked = true
      this.#buffer.length = 0
      this.#router.deniedClaim?.()
      return
    }
    this.playback(play)
  }
  caption(raw: string) {
    if (!this.#valid() || this.#withdrawn || !raw.trim()) return
    // A revision during the settling window invalidates the candidate, even
    // if mergeSpeech would otherwise keep the old noun. Never re-run ASR.
    const revised = this.#candidate && drawingSubject(raw) !== this.#candidate.subject
    if (revised) {
      this.#discard()
      if (this.#delivery) this.#withdrawn = true
    }
    if (this.#delivery) return
    const part = trim(this.#text)
    const suffix = trim(raw)
    let text = mergeSpeech(this.#text, raw)
    if (revised && text === this.#text) text = ''
    if (!text) {
      clearTimeout(this.#settle)
      this.#withdrawn = this.#local = true
      this.#text = ''
      this.#discard()
      this.#query = undefined
      this.#buffer.length = 0
      this.#router.caption(raw.trim())
      return
    }
    if (text === this.#text) {
      // A rejected continuation must also retire the pending object slot.
      // Otherwise “画一只 / 算了” could be completed by a later unrelated noun.
      if (!drawingLead(this.#text) || (part.endsWith(suffix) && !/[?？]/u.test(raw))) return
      const control = callControl(raw)
      if (control.kind === 'quiet' || control.kind === 'stop') text = raw.trim()
      else {
        clearTimeout(this.#settle)
        this.#text = ''
        this.#router.caption(raw.trim())
        return
      }
    }
    this.#text = text
    this.#deciding = !!this.#router.waitForDecision
    this.#local = !this.#deciding && !!this.#router.localOnly?.(text)
    this.#feedback = revisionIntent(text) === 'feedback'
    this.#query = !this.#local ? recallQuery(text) : undefined
    this.#flush()
    this.#router.caption(text)
    this.#schedule()
    this.#prepare()
  }
  /** An official model may answer from its own chat memory without calling
   * DSH. Only play a lookup reply backed by a matching, acknowledged tool.
   * Briefly buffer packets racing a tool acknowledgement or the first STT. */
  get localOnly() {
    return this.#local || this.#deciding
  }
  get needsReceipt() {
    return !!this.#query && !this.#verified
  }
  playback(play: () => void) {
    if (!this.#valid()) return
    if ((this.#receiptBlocked || this.#local) && !this.#accepting) return
    if (
      this.#accepting ||
      this.#deciding ||
      !this.#text ||
      (this.#feedback && !this.#delivery) ||
      (this.needsReceipt && this.#awaiting)
    ) {
      if (this.#buffer.length < 96) this.#buffer.push(play)
      return
    }
    if (!this.needsReceipt) play()
  }
  #flush() {
    if (this.#accepting || this.#deciding || (this.#feedback && !this.#delivery)) return
    const pending = this.#buffer.splice(0)
    if (this.#valid() && !this.#local && !this.#receiptBlocked && !this.needsReceipt)
      for (const play of pending) play()
  }
  finish() {
    if (!this.#valid() || !this.#listening) return
    this.#listening = false
    this.#schedule()
  }
  // Called only on a new microphone onset. Retire the pending turn before
  // handing its prefix to the same dialogue. Never run heard() during teardown.
  takeUnfinishedRequest() {
    if (
      !this.#valid() ||
      this.#listening ||
      this.#delivery ||
      !this.#settle ||
      performance.now() >= this.#settleUntil
    )
      return
    const lead = desktopLead(this.#text) ? this.#text : drawingLead(this.#text)
    if (!lead) return
    this.close()
    return lead
  }
  #schedule() {
    if (this.#listening || !this.#text || this.#delivery) return
    clearTimeout(this.#settle)
    const delay =
      this.#feedback ||
      drawingLead(this.#text) ||
      partialCommand(this.#text) ||
      previewRequest(this.#text)?.bare ||
      readLead.test(this.#text) ||
      taskControl(this.#text) === 'cancel' ||
      /^(?:小智[,， ]*)?(?:取消|关闭|停止|终止|结束|关掉|帮我|请|获取|查询|读取|现在)[。！!，, ]*$/u.test(
        this.#text,
      )
        ? incompleteMs
        : (desktopSettleMs(this.#text) ?? settleMs)
    this.#settleUntil = performance.now() + delay
    this.#settle = setTimeout(() => this.#route(), delay)
  }
  tool(ticket: number, action: Action) {
    if (!this.#valid() || this.#seen.has(ticket) || this.#seen.size >= 8) return
    this.#seen.add(ticket)
    this.#pending.set(ticket, action)
    if (this.#delivery) this.#respond()
    else if (!this.#deadline)
      this.#deadline = setTimeout(() => {
        this.#deadline = undefined
        // A late first caption owns its full settling window. This timer
        // only handles MCP arriving without any transcript at all.
        if (!this.#text) this.#route()
      }, maxWaitForTranscript)
  }
  #route() {
    if (!this.#valid() || this.#listening) return
    clearTimeout(this.#settle)
    clearTimeout(this.#deadline)
    this.#deadline = undefined
    if (!this.#text) {
      if (!this.#withdrawn) this.#router.missing?.()
      this.#respond()
      return
    }
    if (!this.#delivery) {
      this.#delivery = Promise.resolve()
        .then(() => (this.#valid() ? this.#heard() : undefined))
        .catch(() => 'failed' as const)
      // A standalone opinion stays in chat. Only a matching follow-up
      // suppresses the speculative device response before it is played.
      if (this.#feedback) this.#flush()
      void this.#delivery.then((outcome) => {
        if (this.#deciding && this.#valid()) {
          this.#deciding = false
          if (this.#router.statusQuery?.(this.#text)) this.#query = 'status'
          else if (this.#router.resultQuery?.(this.#text)) this.#query = 'history'
          this.#local =
            !!this.#router.localOnly?.(this.#text) ||
            outcome === 'cancelling' ||
            outcome === 'approval' ||
            outcome === 'unavailable' ||
            outcome === 'busy' ||
            outcome === 'clarify' ||
            outcome === 'searchTerm' ||
            outcome === 'searchAction' ||
            outcome === 'blocked' ||
            outcome === 'failed' ||
            outcome === 'stopped'
          this.#flush()
        }
        if (outcome === 'stopped' && this.#valid()) this.#router.interrupted()
      })
    }
    this.#respond()
  }
  #respond() {
    for (const [ticket, action] of this.#pending) {
      this.#pending.delete(ticket)
      const task = this.#answer(ticket, action).catch(() => {})
      this.#responses.add(task)
      void task.finally(() => this.#responses.delete(task))
    }
  }
  async #answer(ticket: number, action: Action) {
    const result = await this.#delivery
    const text = this.#text
    if (!this.#valid()) return
    const outcome = text ? await this.#router.report(action, text, result) : 'blocked'
    if (!this.#valid()) return
    const summary = typeof outcome === 'string' ? undefined : outcome.summary
    const state = typeof outcome === 'string' ? outcome : outcome.outcome
    if (action.name === 'dsh_chat' || action.name === 'dsh_steer' || action.name === 'dsh_route')
      this.#actionState = result ?? state
    const qualifies =
      this.#query === 'status'
        ? (action.name === 'dsh_status' ||
            action.name === 'dsh_result' ||
            (action.name === 'dsh_route' && !!summary)) &&
          state !== 'blocked'
        : !!this.#query &&
          (action.name === 'dsh_result' ||
            (action.name === 'dsh_route' && !!summary && state === 'running')) &&
          (!!summary || (state !== 'complete' && state !== 'blocked'))
    // Discard anything spoken before an accepted task. Only packets
    // arriving during or after the matching MCP acknowledgement may play.
    const taskAck =
      this.#router.waitForDecision &&
      !this.#query &&
      this.#local &&
      result === 'running' &&
      state === 'running' &&
      (action.name === 'dsh_chat' || action.name === 'dsh_steer' || action.name === 'dsh_route')
    if (taskAck) this.#accepting++
    if (qualifies) this.#awaiting++
    try {
      const accepted = await this.#router.reply(ticket, state, summary)
      if (qualifies && accepted === true && this.#valid()) {
        this.#verified = true
        if (summary) this.#hasSummary = true
      }
      if (taskAck && accepted === true && this.#valid()) {
        this.#acceptedTask = true
        this.#local = this.#receiptBlocked = false
        this.#said = ''
      }
    } finally {
      if (taskAck) {
        this.#accepting--
        this.#flush()
      }
      if (qualifies) {
        this.#awaiting--
        if (!this.#awaiting) this.#flush()
      }
    }
  }
  async drain() {
    if (!this.#valid()) return
    this.#route()
    await this.#delivery
    await Promise.all([...this.#responses])
    this.#flush()
  }
  close() {
    this.#closed = true
    this.#discard()
    this.#said = ''
    this.#buffer.length = 0
    clearTimeout(this.#deadline)
    clearTimeout(this.#settle)
    this.#text = ''
    this.#pending.clear()
    this.#responses.clear()
  }
}
