// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { readSetting } from '../settings-storage.ts'
import { callControl } from '../tasks/dsh/speech.ts'
import { bindDetail } from './art-followup.ts'
import { sightRequest } from '../tasks/dsh/sight.ts'
import { vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { drawingRequest } from '../tasks/dsh/drawing-request.ts'
import { revisionIntent } from '../tasks/dsh/revision-intent.ts'
import type { RouteLabel } from './intent-contract.ts'
import type { DeliveryHint } from './dispatch.ts'
import { asksForProgress } from './intent-router.ts'
import { voicePost } from '#core/voice-client.ts'
import { isRecord } from '../tasks/voice-contract.ts'
import { spokenSummary } from '../tasks/dsh/summary.ts'
import type { EventEntry } from './api.ts'
import { assistantText, inputOf } from './session-events.ts'
import { promptFacts } from './retry-context.ts'
import { latestProgress } from './progress.ts'
import { pictureWork, pictureHint } from './picture.ts'
import { lastTurn } from './last-turn.ts'
import {
  intentPath,
  intentTag,
  routeLabel,
  parseClassification,
  safePending,
  meaning,
  ungrounded,
  type Missing,
  type Classification,
  type IntentInput,
  type Meaning,
  type PendingIntent,
  safeInput,
  intentDeadline,
  type TaskBrief,
  type Classify,
} from './intent-contract.ts'

function userExcerpt(entries: readonly EventEntry[], i: number) {
  const data = entries[i].event.data
  const facts = promptFacts(entries, i, true)
  if (!facts || facts.privatePrompt || facts.history || !isRecord(data) || !Array.isArray(data.content))
    return
  return spokenSummary(assistantText({ message: { content: data.content } }, 3201))
}

/** Fresh per utterance. Only human requests and a settled public text block
 * can contribute to this memory-only summary. A private or invalid newer
 * request never causes an older answer to be substituted. */
export function taskBrief(entries: readonly EventEntry[], running: boolean): TaskBrief {
  const brief: TaskBrief = { state: running ? 'running' : 'empty' }
  const at = entries.findLastIndex((r) => r.type === 'event' && !!inputOf(r.event))
  if (at < 0) return brief
  const input = inputOf(entries[at].event)
  if (input?.kind === 'invalid') return { state: 'unavailable' }
  const last = running ? undefined : lastTurn(entries, true)
  // A stopped turn has no usable answer or selected artifact. The binding
  // can still receive a fresh instruction referring to the wider project.
  if (last?.outcome === 'cancelled' && input?.kind === 'user' && userExcerpt(entries, at))
    return { state: 'stopped' }
  if (last && last.outcome !== 'complete') return { state: 'unavailable' }
  if (last) brief.state = 'finished'
  const latest = userExcerpt(entries, at)
  if (!latest || last?.privatePrompt || input?.kind !== 'user') return brief
  brief.task = latest
  if (last) {
    const picture = pictureWork(entries)
    if (picture) brief.work = pictureHint(picture)
  }
  if (running) {
    const receipt = latestProgress(entries)
    if (receipt?.outcome === 'running') brief.progress = receipt.summary
  }
  if (last?.text) {
    const result = spokenSummary(last.text)
    if (result) brief.result = result
  }
  // Include at most one recent request so "再小一点" has a referent.
  for (let j = at - 1; j >= 0 && at - j <= 160; j--) {
    const row = entries[j]
    if (row.type !== 'event') continue
    const e = row.event
    if (
      e.type === 'turn/end' &&
      (!isRecord(e.data) || !isRecord(e.data.reason) || e.data.reason.kind !== 'completed')
    )
      break
    const prior = inputOf(e)
    if (!prior) continue
    if (prior.kind !== 'user') break
    const excerpt = userExcerpt(entries, j)
    if (excerpt && excerpt !== latest) brief.prior = excerpt
    break
  }
  return brief
}

export function constrainLabel(
  label: RouteLabel | undefined,
  spoken: string,
  hasTask: boolean,
): RouteLabel | undefined {
  if (vetoAutomatic(spoken)) return 'chat'
  const drawing = drawingRequest(spoken)
  if (drawing) return drawing.kind === 'request' ? 'task' : 'unclear'
  const sight = sightRequest(spoken)
  if (sight?.kind === 'window' || sight?.kind === 'art') return 'task'
  if (sight?.kind === 'target') return 'unclear'
  if (revisionIntent(spoken) === 'feedback') return 'chat'
  if (bareConsent(spoken)) return 'chat'
  if ((label === 'edit' || label === 'ask') && !hasTask) return 'unclear'
  return label
}

const setting = 'dsh-xiaozhi-dive.intent.v1'
export function useIntentModel() {
  try {
    return readSetting(localStorage, setting) !== 'local'
  } catch {
    return true
  }
}
export function setIntentModel(enabled: boolean) {
  try {
    localStorage.setItem(setting, enabled ? 'model' : 'local')
    return true
  } catch {
    return false
  }
}
export const classifyWithSession: Classify = async (session, data, signal) => {
  if (!safeInput(data) || signal.aborted) return
  const reply = await voicePost(
    intentPath,
    intentTag,
    { op: 'classify', session, data },
    signal,
    intentDeadline + 150,
  )
  if (!reply.ok) return
  if (reply.meaning !== undefined) {
    const decision = meaning(reply.meaning, data)
    return decision && decision.label === reply.label ? decision : ungrounded()
  }
  // Legacy adapters only support a single utterance. Do not use a bare
  // action label received over HTTP as permission to execute anything.
  return reply.label === 'chat' || reply.label === 'unclear' ? routeLabel(reply.label) : ungrounded()
}

/** A timeout is a reason to use local handling, never a second model call. */
export async function decide(
  classify: Classify,
  session: string,
  data: Parameters<Classify>[1],
  signal: AbortSignal,
) {
  if (signal.aborted || !safeInput(data)) return
  const scope = AbortSignal.any([signal, AbortSignal.timeout(intentDeadline + 160)])
  return new Promise<Classification | undefined>((resolve) => {
    let finished = false
    const done = (value?: unknown) => {
      if (finished) return
      finished = true
      scope.removeEventListener('abort', cancel)
      resolve(
        value === undefined || scope.aborted
          ? undefined
          : (parseClassification(value, data) ?? ungrounded()),
      )
    }
    const cancel = () => done()
    scope.addEventListener('abort', cancel, { once: true })
    try {
      void classify(session, data, scope).then(done, cancel)
    } catch {
      cancel()
    }
  })
}

/** Agreement is never authority to accept permissions, spend money or submit
 * an inferred order. An explicit destination is handled before classification. */
function bareConsent(raw: string) {
  const s = raw.normalize('NFKC').replace(/[\s,。!、~…]/gu, '')
  return /^(?:小智)?(?:嗯+|哦|好|好的|是|是的|对|对的|没错|就是|就是这样|就是这个|可以|可以了|行|行了|是啊|没问题|行吧|好呀|确认|同意)(?:啊|呀|吧|哦)?$/u.test(
    s,
  )
}
/** A local denial of handoff or an approval can never become a tool
 * authorization. Whether a change also has constraints (e.g. leave its
 * background alone) is a question for the session model. */
function refusesAccess(text: string) {
  const normalized = text.normalize('NFKC').replace(/\s+/gu, '')
  return /(?:别|勿|不准|不用|不要|不许|禁止|先不|暂不|停止|取消)(?:再|帮我|给我|把.{0,8})?(?:发(?:送|给|到|出去|[。!]|$)|提交|转发|转交|交给|传给|执行任务|操作电脑)|(?:代为|跳过|绕过|自动)(?:授权|批准|审批|允许)|^(?:确认允许|批准|授权|允许|同意|拒绝)(?:本次|这次|一下|操作|申请|授权)?[。!]*$/u.test(
    normalized,
  )
}
function disowned(text: string, quote: string) {
  // Check an explicit refusal of the quoted action itself, never an
  // unrelated phrase elsewhere in the request.
  if (!quote || /^(?:不要|先别|请勿|禁止|暂不|不用)/u.test(quote)) return true
  // “不要改杯身，改杯沿” contains the same verb twice. The provenance
  // check does not specify which occurrence the model quoted. Preserve
  // the complete utterance if any occurrence is affirmative.
  const negation = /(?:不要|先别|请勿|禁止|暂不|不用|(?:^|[\s,，。])别)(?:再|去|帮我)?$/u
  // An exact match inside a quote is evidence that the words were spoken,
  // not that the speaker requested the action. Keep offsets aligned so an
  // independent request outside a quote can still be recognized.
  const narration =
    /^(?:如果|假设|假如|比如|举例|听说|他说|她说|别人说|有人说|他让我|她让我|我没说|我没让)/u
  const unquoted = text.replace(/[“「『‘"'][^”」』’"']*[”」』’"']/gu, (part) => ' '.repeat(part.length))
  for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
    if (!unquoted.startsWith(quote, i)) continue
    const prefix = unquoted.slice(0, i).trimEnd()
    const clause =
      prefix
        .split(/[。；;，,]/u)
        .at(-1)
        ?.trim() ?? ''
    if (!negation.test(prefix) && !narration.test(clause + quote)) return false
  }
  return true
}
export function unfinished(speech: string, missing: Missing): PendingIntent | undefined {
  const value = { speech: speech.trim(), missing }
  if (
    !safePending(value) ||
    refusesAccess(speech) ||
    bareConsent(speech) ||
    callControl(speech).kind !== 'draft'
  )
    return
  return value
}
// A plan is atomic. Only a single original user turn reaches DSH. Step
// boundaries are checked against the source before selecting one dispatch.
export function preparePlan(input: IntentInput, decision: Meaning) {
  if (!decision.steps) return
  const steps = decision.steps
  const speech = input.speech
  const seen = new Set<string>()
  let previous = -1
  for (const { goal, object, constraint, candidate } of steps) {
    const key = goal + '\n' + object
    const at = speech.indexOf(goal, previous + 1)
    if (
      at < 0 ||
      seen.has(key) ||
      disowned(speech, goal) ||
      bareConsent(goal) ||
      refusesAccess(goal) ||
      /(?:取消|停止|关闭|退出|结束|终止)(?:当前|这个)?(?:的)?(?:DSH)?任务|(?:审批|授权|自动允许)/iu.test(
        goal + object,
      ) ||
      (candidate === 'dsh_steer' && input.brief.state !== 'running') ||
      (constraint && !speech.includes(constraint))
    )
      return
    seen.add(key)
    previous = at
  }
  if (!steps.some((s) => s.goal.includes(decision.action) || decision.action.includes(s.goal))) return
  return steps
}
type Resolution = {
  plan?: Meaning['steps']
  label: RouteLabel
  text?: string
  missing?: Missing
  sessionEdit?: true
  delivery?: DeliveryHint
}
export function clarifyIntent(missing: Missing) {
  return missing === 'detail'
    ? '你想加上或改动什么？直接告诉我就好。'
    : missing === 'target'
      ? '你想改哪一个？告诉我它的名字或位置吧。'
      : '你想让我做什么？可以说得再具体一点。'
}
/** In normal operation the model makes the semantic decision. Local checks
 * enforce session, evidence, explicit refusal and permission boundaries.
 * There is deliberately no object vocabulary or quantity-word filter. */
export function resolveMeaning(value: Meaning, input: IntentInput, hasTask: boolean): Resolution {
  const { speech, pending, brief } = input
  const decision = meaning(value, input)
  if (refusesAccess(speech) || bareConsent(speech)) return { label: 'chat' }
  if (!decision) return { label: 'unclear', missing: 'intent' }
  const { label, link, missing } = decision
  if (label === 'chat') return { label }
  // Never infer execution authority for one part of a compound stop.
  if (
    /(?:取消|关闭|终止|停止|退出)(?:当前|这个|现在)?(?:的)?(?:DSH)?任务.{0,6}(?:并|然后|接着|同时|再|还是|或者)/iu.test(
      speech,
    )
  )
    return { label: 'unclear', missing: 'intent' }
  if (label === 'unclear') return { label, missing: missing === 'none' ? 'intent' : missing }
  const actionSource = link === 'action' ? pending?.speech : speech
  if (!actionSource || disowned(actionSource, decision.action) || bareConsent(decision.action))
    return { label: 'chat' }
  // Model-only controls must never become a prompt or confer stop authority.
  if (label === 'status' || label === 'cancel') return vetoAutomatic(speech) ? { label: 'chat' } : { label }
  if (label === 'ask' && !decision.steps && asksForProgress(speech)) return { label: 'status' }
  // A grounded single-turn edit can go to this conversation even when
  // there is no latest artifact. Never resume the cancelled request.
  const sessionEdit =
    decision.target === 'session' ||
    (brief.state === 'stopped' &&
      label === 'edit' &&
      link === 'none' &&
      !!decision.detail &&
      decision.detail !== decision.action)
  if (
    (decision.target === 'current' || sessionEdit) &&
    (!hasTask ||
      !(
        brief.state === 'running' ||
        brief.state === 'finished' ||
        (brief.state === 'stopped' && sessionEdit)
      ))
  )
    return { label: 'unclear', missing: 'target' }
  const current = callControl(speech)
  if (current.kind !== 'draft') return { label: 'unclear', missing: 'intent' }
  const plan = preparePlan(input, decision)
  if (decision.steps && !plan) return { label: 'unclear', missing: 'intent' }
  // Only the grounded, validated target can supply a scheduling hint.
  // A suggested tool, including dsh_steer, never decides how to deliver it.
  // Questions beyond the read-only progress path must not redirect work.
  const delivery: DeliveryHint =
    label === 'edit' && !sessionEdit && decision.target === 'current' ? 'current' : 'separate'
  const checked = plan ? { plan, delivery } : { delivery }
  if (sessionEdit) return { label, text: current.text, sessionEdit: true, ...checked }
  if (link === 'none') return { label, text: current.text, ...checked }
  if (!pending || !unfinished(pending.speech, pending.missing))
    return { label: 'unclear', missing: 'intent' }
  const previous = callControl(pending.speech)
  if (previous.kind !== 'draft') return { label: 'unclear', missing: 'intent' }
  const action = link === 'action' ? previous.text : current.text
  // Copy the words back out of the verified user turns. The model can neither
  // compose an executable prompt nor take text from the assistant or MCP.
  const source = link === 'action' ? speech : pending.speech
  const start = source.indexOf(decision.detail)
  const detail = source.slice(start, start + decision.detail.length)
  if (start < 0 || !detail || bareConsent(detail) || refusesAccess(detail))
    return { label: 'unclear', missing: 'detail' }
  // Short placement corrections are only for a complete, standalone detail.
  // Keep both whole utterances when the quote omits any constraints.
  const standalone =
    source.trim().replace(/[。.!！,，、]+$/gu, '') === detail.trim().replace(/[。.!！,，、]+$/gu, '')
  const text =
    (label === 'edit' && standalone && bindDetail(brief, action, detail)) ||
    previous.text + '。补充说明，' + current.text
  return text.length <= 480 ? { label, text } : { label: 'unclear', missing: 'intent' }
}
