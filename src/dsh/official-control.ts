// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { clientCaption } from '../shared-panel.ts'
import { customReports, reportsOf } from '../task-reports.ts'
import { callControl } from '../tasks/dsh/speech.ts'
import { recallQuery } from '../tasks/dsh/recall.ts'
import { localDrawingCheck } from '../tasks/device/local-drawing-check.ts'
import type { CallReason } from '#core/call-history.ts'
import type { CallPhase, OfficialCall } from '../tasks/device/live-call.ts'
import { available, type SessionApi } from './api.ts'
import type { Outcome } from '../tasks/mcp/contract.ts'
import { resultNote, type Excerpt } from './lookup.ts'
import { Narrator } from '../audio/narrator.ts'
import type { PreviewCard } from './work-preview.ts'
import { classifyWithSession, useIntentModel } from './intent-client.ts'
import { ProgressFeed, automaticProgress } from './progress.ts'
import { NativeDialogue } from './native-dialogue.ts'
import { joinCaption } from './dialogue.ts'
import { wakeHint } from '../audio/wake-hint.ts'
import type { Monitor } from '../tasks/service.ts'

import { robotPose, type RobotPose } from '../call-robot.ts'

export type CallView = {
  phase: CallPhase
  robot: RobotPose
  state: string
  me: string
  completion?: string
  localReply?: string
  tool?: string
  reply: string
  task: string
  hint?: string
  wakeNow?: () => void
  preview?: PreviewCard
  stopFeedback?: () => void
  cancelTask?: () => void
  offer?: NativeDialogue['offer']
  excerpt?: Excerpt & { shared: boolean; reading: boolean; play?: () => void }
}
const labels: Record<CallPhase, string> = {
  connecting: '连接中',
  permission: '准备语音与麦克风',
  ready: '正在听',
  hearing: '你在说',
  waiting: '正在想',
  speaking: '正在回答',
}
/** A desktop call owns one replaceable DSH session lease at a time.
 * The local narrator can read a filtered excerpt or fixed local feedback. It
 * never receives microphone speech, cloud responses or a conversation log. */
export function officialControl(
  core: XiaozhiDiveUI['xiaozhiClient'],
  api: Partial<SessionApi>,
  sessionId: string,
  visible: () => boolean,
  render: (view?: CallView) => void,
  notice: (text: string, activation: boolean) => void,
) {
  let lease: NativeDialogue | undefined, call: OfficialCall | undefined
  let reroute: ((id: string) => void) | undefined
  let releaseBinding: (() => void) | undefined
  let feed: ProgressFeed | undefined
  const useCustomFeed = () => customReports(core) && automaticProgress()
  let automaticAnswer: Excerpt | undefined
  let announcing = false
  let timeout = 0
  let observer: AbortController | undefined
  let audio: Monitor | undefined
  let preparing = ''
  let greeted = false
  let phase: CallPhase = 'connecting',
    me = '',
    reply = '',
    task = ''
  let preview: PreviewCard | undefined
  // A task can finish while Xiaozhi is answering a different question or
  // going back to sleep. This local row never schedules audio or an MCP call.
  let completion: string | undefined
  let answer: Excerpt | undefined
  let queried: Outcome | undefined
  let statusOnly = false
  let shared = false
  // Per microphone turn. A successful tool reply or a caption does not
  // mean that Xiaozhi actually spoke. Replacing an excerpt is not a new turn.
  let voiced = false
  let attempted = false
  let reading: AbortController | undefined
  let speechTurn = 0
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined
  let fallbackEpoch = 0
  function stopFallback() {
    fallbackEpoch++
    clearTimeout(fallbackTimer)
    fallbackTimer = undefined
  }
  function clearAnswer() {
    stopFallback()
    automaticAnswer = undefined
    preview = undefined
    answer = undefined
    queried = undefined
    statusOnly = false
    shared = attempted = false
    reading?.abort()
    reading = undefined
  }
  function canReadNow() {
    return (
      phase === 'ready' &&
      !!call?.holdForReading &&
      audio?.wake !== 'checking' &&
      audio?.wakeReply !== 'playing' &&
      audio?.wakeReply !== 'waiting'
    )
  }
  // A VAD onset may temporarily hold the speaker until the voiceprint check
  // finishes. A rejected voice does not begin a new turn or emit another ready.
  function scheduleFallback(excerpt: Excerpt, valid?: () => Promise<boolean>) {
    stopFallback()
    const epoch = fallbackEpoch
    const current = () =>
      epoch === fallbackEpoch &&
      excerpt === answer &&
      !!lease &&
      visible() &&
      !reading &&
      !announcing &&
      (valid ? excerpt === automaticAnswer : !voiced)
    let retries = 0
    const attempt = async () => {
      if (!current()) return
      if (valid && (!(await valid().catch(() => false)) || !current())) return
      const release = canReadNow() && call?.holdForReading?.()
      if (!release) {
        if (retries++ < 15) fallbackTimer = setTimeout(() => void attempt(), 120)
        return
      }
      if (!valid) voiced = true
      await play(excerpt, release)
    }
    void Promise.resolve().then(attempt)
  }
  async function play(excerpt: Excerpt, acquired?: () => Promise<void>) {
    if (!acquired && (!lease || !visible() || excerpt !== answer || !canReadNow())) return
    if (reading) {
      reading.abort()
      return
    }
    const release = acquired ?? call?.holdForReading?.()
    if (!release) return
    stopFallback()
    attempted = true
    const controller = (reading = new AbortController())
    const narrator = new Narrator(
      () => {
        if (answer === excerpt && !statusOnly) task = '本机语音不可用，请看下方摘要。'
      },
      core.speech,
      undefined,
      () => core.readSettings().localVoice,
      () => call?.playback,
      true,
    )
    update()
    try {
      await narrator.speak({ text: excerpt.text }, controller.signal)
    } catch {
      if (answer === excerpt && !statusOnly && !controller.signal.aborted) task = '请查看下方摘要。'
    } finally {
      narrator.dispose()
      await release()
      if (reading === controller) {
        reading = undefined
        update()
      }
    }
  }
  function update() {
    if (!lease) return
    feed?.check()
    const owner = lease
    const offer = lease.offer
    const device = call
    const stop = lease.cancelTask
    device?.taskRunning?.(!!stop)
    const excerpt = answer
    const canRead = canReadNow() && !announcing
    if (excerpt && canRead && !attempted) {
      attempted = true
      if (!voiced) scheduleFallback(excerpt)
    }
    const current = !reading && phase === 'ready' && audio?.active ? audio : undefined
    const paused = (current as (Monitor & { inputPaused?: boolean }) | undefined)?.inputPaused === true
    const armed = !paused && current?.wake === 'armed'
    const checking = current?.wake === 'checking'
    const welcome = current?.wake === 'open' && greeted
    const caption = clientCaption(core, reply, phase === 'waiting' || phase === 'speaking')
    const silentNote =
      (phase === 'ready' || queried === 'clarify') &&
      me &&
      !voiced &&
      !answer &&
      !caption.body &&
      !announcing
        ? task || undefined
        : undefined
    render({
      phase,
      robot: paused ? 'asleep' : robotPose(phase, !!reading, current, welcome),
      preview,
      cancelTask:
        stop && device && phase !== 'connecting' && phase !== 'permission'
          ? () => {
              if (lease !== owner || call !== device || !visible()) return
              clearAnswer()
              device.interrupt()
              void stop()
            }
          : undefined,
      stopFeedback: statusOnly && reading ? reading.abort.bind(reading) : undefined,
      excerpt:
        excerpt && !statusOnly
          ? {
              ...excerpt,
              shared,
              reading: !!reading,
              play: canRead
                ? () => {
                    void play(excerpt)
                  }
                : undefined,
            }
          : undefined,
      state: device?.reconnecting
        ? '语音重连中'
        : paused
          ? '已暂停收音'
          : announcing && !reading
            ? phase === 'speaking'
              ? '正在播报进展'
              : '同步任务进展'
            : reading
              ? device?.canTalkOverReading
                ? '本机朗读中 · 可直接插话'
                : statusOnly
                  ? '提示中 · 暂停收音'
                  : '本机朗读中 · 已暂停收音'
              : armed
                ? '待唤醒'
                : checking
                  ? '正在匹配唤醒词'
                  : welcome
                    ? '已唤醒，请说'
                    : labels[phase],
      hint:
        device?.reconnecting || paused
          ? '已暂停收音，DSH 任务不受影响。恢复后请继续说。'
          : preparing ||
            (armed
              ? wakeHint(current.word, current.feedback)
              : checking
                ? '正在本机确认，尚未向小智发送语音。'
                : welcome
                  ? current.wakeReply === 'playing'
                    ? '小智正在回应，直接说任务就能插话。'
                    : current.wakeReply === 'voiced'
                      ? '小智已语音回应，可以直接说任务。'
                      : current.wakeReply === 'fallback'
                        ? '小智暂未出声，已在本机唤醒。请说任务。'
                        : current.wakeReply === 'waiting'
                          ? '已识别唤醒词。可以直接说任务，不必等回答。'
                          : '现在说指令，例如“创建一个 3D 小车”。'
                  : undefined),
      wakeNow:
        armed && device && device.wakeNow
          ? () => {
              if (lease === owner && device === call && visible()) device.wakeNow()
            }
          : undefined,
      me: offer?.text ?? me,
      completion: !stop && !preview && phase === 'ready' && !announcing ? completion : undefined,
      // A silent turn can finish with a local decision only. Do not hide
      // that outcome behind the collapsed details or read arbitrary notes.
      localReply: statusOnly && answer ? answer.text : silentNote,
      reply: caption.body,
      tool: caption.label,
      task,
      offer,
    })
  }
  function close(message = '', activation = false, reason: CallReason = 'manual') {
    const previous = lease
    if (!previous) return
    lease = undefined
    releaseBinding?.()
    releaseBinding = undefined
    reroute = undefined
    feed?.close()
    feed = undefined
    announcing = false
    voiced = false
    clearAnswer()
    const device = call
    call = undefined
    window.clearTimeout(timeout)
    observer?.abort()
    observer = undefined
    device?.close('', false, reason)
    previous.dispose()
    completion = undefined
    me = reply = task = ''
    audio = undefined
    preparing = ''
    greeted = false
    render()
    if (message && visible()) notice(message, activation)
  }
  function attach(services: SessionApi, id: string, switched = false) {
    const link: NativeDialogue = new NativeDialogue(services, id, undefined, {
      switched,
      visible: () => lease === link && visible(),
      get classify() {
        return useIntentModel() ? classifyWithSession : undefined
      },
      close(message, cause) {
        if (lease === link) close(message, false, cause ?? 'session')
      },
      stateChanged() {
        if (lease === link) update()
      },
      computer(event) {
        if (lease === link) call?.computer?.(event)
      },
      progress(value, finished, issue) {
        if (lease !== link) return
        const receipt =
          issue === 'failed'
            ? '电脑操作未完成。请看当前 DSH 会话中的原因。'
            : issue === 'unavailable'
              ? '电脑操作尚未核实，请查看当前 DSH 会话。'
              : finished
                ? value?.outcome === 'complete'
                  ? value.summary.replace(/^本轮已结束。/u, '任务已完成。')
                  : '任务已结束。请在当前 DSH 会话查看结果。'
                : undefined
        if (completion !== receipt) {
          completion = receipt
          update()
        }
        if (!value) {
          feed?.reset()
          if (answer?.progress) {
            clearAnswer()
            update()
          }
          return
        }
        // Client mode owns its readout and delivery choice. Keep the current
        // task visible, but do not fall back to a synthetic voice request.
        if (!useCustomFeed()) {
          if (reportsOf(core)?.mode() === 'client' && !answer && !reading && !announcing) {
            task = value.summary
            update()
          }
          return
        }
        if (!call?.reports) return
        if (value.outcome === 'complete' && answer?.progress && !reading && !announcing) {
          clearAnswer()
          task = 'DSH 已完成，等待同步最后一条结果。'
        }
        feed?.offer(value)
        if (phase === 'ready' && !reading && !announcing && !answer) {
          task = value.summary
          update()
        }
      },
      consumed(value) {
        if (lease === link) feed?.consumed(value)
      },
      preview(value) {
        if (lease !== link) return
        clearAnswer()
        if (value) {
          reply = ''
          preview = value
          task = value.text
          statusOnly = true
          answer = { text: value.text, history: false }
        } else task = ''
        update()
      },
      excerpt(value) {
        if (lease !== link) return
        clearAnswer()
        answer = value
        update()
      },
      clarify(text) {
        if (lease !== link) return
        clearAnswer()
        reply = ''
        statusOnly = true
        answer = { text, history: false }
        update()
      },
      note(text) {
        if (lease === link) {
          task = text
          update()
        }
      },
    })
    feed = new ProgressFeed({
      ready: () =>
        useCustomFeed() &&
        lease === link &&
        !!call?.canReport &&
        phase === 'ready' &&
        !reading &&
        !announcing &&
        (!document.hidden || !!call?.verifiedWindow) &&
        visible() &&
        audio?.wake !== 'checking' &&
        audio?.wakeReply !== 'playing' &&
        audio?.wakeReply !== 'waiting',
      async deliver(item, signal): Promise<void | 'defer'> {
        const device = call
        const valid = async () =>
          !signal.aborted &&
          lease === link &&
          call === device &&
          visible() &&
          (!document.hidden || !!device?.verifiedWindow) &&
          useCustomFeed() &&
          (await link.verifyProgress(item)) &&
          !signal.aborted &&
          lease === link &&
          useCustomFeed()
        if (!device || !(await valid()) || !device.canReport || phase !== 'ready' || reading) {
          // DSH commits turn/end and the session's running flag separately.
          // Re-verify only the same final receipt while no device call has begun.
          if (
            item.outcome === 'complete' &&
            !signal.aborted &&
            lease === link &&
            call === device &&
            useCustomFeed() &&
            visible() &&
            (link.status === 'running' || link.status === 'complete' || link.status === 'sending')
          )
            return 'defer' as const
          return
        }
        clearAnswer()
        const current = {
          text: item.summary,
          progress: item.outcome === 'running',
          history: false,
        }
        automaticAnswer = current
        answer = current
        announcing = true
        attempted = true
        task = '正在同步最新回执…'
        reply = ''
        update()
        try {
          const result = await device.reportProgress({
            ...item,
            valid,
            signal,
            shared() {
              if (lease === link && answer === current && !signal.aborted) {
                shared = true
                task = '短摘要已发给小智，等待播报。'
                update()
              }
            },
          })
          if (lease !== link || answer !== current || signal.aborted) return
          if (result === 'interrupted' || result === 'stale') {
            clearAnswer()
            task = result === 'stale' ? '任务已更新，已跳过旧回执。' : '已停止本次进展播报。'
          } else if (result === 'voiced') task = '小智已播报本次进展。'
          else {
            task = shared ? '摘要已送达，小智未出声。' : '小智没有读取回执，摘要仅在本机显示。'
            if (answer === current && !reading) scheduleFallback(current, valid)
          }
        } finally {
          if (lease === link) {
            announcing = false
            if (signal.aborted && answer === current) {
              clearAnswer()
              task = ''
            }
            update()
          }
        }
      },
    })
    return link
  }
  async function toggle() {
    if (lease) return close('已挂断小智，DSH 任务继续。')
    if (!visible() || !sessionId) return
    if (!available(api) || !core.callCurrent)
      return notice('请保存工作后完全退出并重开 DSH，加载小智通话插件。', false)
    phase = 'connecting'
    const services = api
    let link = (lease = attach(services, sessionId))
    let connected = false
    let speakingTo: NativeDialogue | undefined
    // A suspended workspace may never resolve ref.ready. Switching chats
    // must also unblock any waiter for the old destination.
    const connect = (target: NativeDialogue) =>
      new Promise<boolean>((resolve) => {
        releaseBinding = () => resolve(false)
        void target.connect().then(resolve, () => resolve(false))
      })
    let binding = connect(link)
    reroute = (id) => {
      // Invalidate turns before the audio reset and before awaiting B. The
      // old task remains owned by DSH, never cancel it on navigation.
      const old = link
      releaseBinding?.()
      connected = false
      speakingTo = undefined
      speechTurn++
      feed?.close()
      clearAnswer()
      voiced = false
      announcing = false
      link = lease = attach(services, id, true)
      completion = undefined
      old.dispose()
      call?.interrupt()
      me = reply = task = ''
      const target = link
      binding = id ? connect(target) : Promise.resolve(false)
      update()
      void binding.then((ready) => {
        if (lease !== target) return
        connected = ready
        if (!ready) task = '请先选择一个可用的 DSH 会话。'
        update()
      })
    }
    update()
    timeout = window.setTimeout(() => close('会话连接超时，未开启小智。'), 15000)
    let pending = binding
    let ok = await pending
    while (lease === link && pending !== binding) {
      pending = binding
      ok = await pending
    }
    if (lease !== link) return
    connected = ok
    window.clearTimeout(timeout)
    if (!ok || !visible()) return close('当前 DSH 会话不可用，未开启小智。')
    try {
      observer = new AbortController()
      const reports = reportsOf(core)
      if (reports) {
        const off = reports.subscribe(() => {
          if (lease !== link || useCustomFeed()) return
          feed?.reset()
          if (answer && answer === automaticAnswer) {
            clearAnswer()
            task = ''
            update()
          }
        })
        observer.signal.addEventListener('abort', off, { once: true })
      }
      core.observe((status) => {
        if (status.wake === 'open' && audio?.wake !== 'open') greeted = true
        if (status.wake !== 'open') greeted = false
        audio = status
        update()
      }, observer.signal)
      const drawingCheck = localDrawingCheck(core, observer.signal, () => lease === link && visible())
      // Finish any first-run model downloads before occupying a bound device.
      await core.prepareVoice?.(observer.signal, (value) => {
        if (lease === link) {
          preparing = value
          update()
        }
      })
      if (lease !== link || !visible()) {
        if (lease === link) close()
        return
      }
      preparing = ''
      const device = (call = core.callCurrent({
        live: () => lease === link && visible(),
        context: () =>
          lease === link && speakingTo === link && connected && visible() ? link.turnContext() : undefined,
        waitForDecision: true,
        // Incomplete sentences have a text prompt only. They also need the
        // microphone back, without a spoken interruption between clauses.
        hasLocalReply: () =>
          lease === link &&
          (!!answer || (queried === 'clarify' && !!task)) &&
          !voiced &&
          !reading &&
          !announcing &&
          !preview &&
          visible(),
        interrupted: (timedOut) => {
          stopFallback()
          speakingTo = undefined
          speechTurn++
          // Drop the tool lease, but keep an already filtered answer when
          // only the device timed out. User interruptions must stay silent.
          const pending = timedOut && !voiced && !preview && !announcing ? answer : undefined
          const delivered = shared
          link.abandonResult()
          if (pending) {
            answer = pending
            shared = delivered
          } else attempted = true
        },
        reportNotice: (text) => {
          if (lease === link) {
            task = text
            update()
          }
        },
        recovered() {
          if (lease !== link) return
          // A timed-out silent device can still have a verified local answer.
          if (!answer || voiced) clearAnswer()
          reply = ''
          task =
            audio?.wake === 'off'
              ? '本轮回复超时，通话已保留。请继续说。'
              : '本轮回复超时，通话已保留。请重新唤醒小智。'
          update()
        },
        localOnly: (raw) => link.localOnly(raw),
        statusQuery: (raw) => link.statusQuery(raw),
        resultQuery: (raw) => link.resultQuery(raw),
        state(next) {
          phase = next
          if (next !== 'ready') reading?.abort()
          update()
        },
        audible() {
          if (lease !== link) return
          stopFallback()
          voiced = true
          reading?.abort()
        },
        unverified() {
          if (lease !== link || !queried) return
          // Never play a guess from the official chat in place of a DSH
          // answer. Only read confirmed local state or an approved excerpt.
          reply = ''
          if (!answer) {
            statusOnly = true
            task = resultNote(queried)
            answer = { text: task, history: false }
          }
          update()
        },
        shared(accepted) {
          if (lease !== link || !answer) return
          shared = accepted
          if (accepted) task = '已将本轮短摘要交给小智朗读。'
          update()
        },
        begin(fragment?: string) {
          speechTurn++
          completion = undefined
          voiced = false
          speakingTo = sessionId ? link : undefined
          announcing = false
          clearAnswer()
          speakingTo?.begin(fragment)
          greeted = false
          me = reply = task = ''
          update()
        },
        caption(who, text) {
          if (who === 'child') me = text.slice(0, 480)
          else {
            reply = joinCaption(reply, text).slice(0, 4096)
          }
          update()
        },
        async heard(text) {
          const target = speakingTo
          if (!target || target !== link || lease !== target) return 'blocked'
          const activeTurn = speechTurn
          if (!connected) {
            // A command must not replay long after the speaker has moved on.
            let timer = 0
            const deadline = new Promise<false>((resolve) => {
              timer = window.setTimeout(() => resolve(false), 3000)
            })
            const ready = await Promise.race([binding, deadline])
            window.clearTimeout(timer)
            if (lease !== target || activeTurn !== speechTurn) return 'blocked'
            if (!ready) {
              speakingTo = undefined
              task = '本句未发给 DSH。'
              update()
              return 'blocked'
            }
          }
          const result = await target.official(text)
          if (lease === target && activeTurn === speechTurn) {
            queried = result
            if (
              result &&
              !answer &&
              (target.statusQuery(text) || target.resultQuery(text) || recallQuery(text))
            ) {
              statusOnly = true
              answer = { text: resultNote(result), history: false }
            } else if (result && callControl(text).kind === 'cancel' && !answer && task) {
              statusOnly = true
              answer = { text: task, history: false }
            }
            if (!task && result === undefined) task = '本句未发给 DSH。'
            update()
          } else return 'blocked'
          return result
        },
        ...drawingCheck,
        retry({ text }) {
          if (
            lease !== link ||
            phase !== 'ready' ||
            reading ||
            announcing ||
            !visible() ||
            preview ||
            answer ||
            task ||
            link.offer
          )
            return
          // A rejected voice can be a bystander. Never start narration or
          // replace a task receipt in response to an unverified utterance.
          task = text
          update()
        },
        deniedClaim() {
          if (lease !== link) return
          reply = ''
          if (!task || /只和小智聊|不确定|本句未发/.test(task))
            task = queried === 'running' ? 'DSH 正在处理任务。' : '本句未提交。请说清要在哪个应用里做什么。'
          update()
        },
        missing() {
          if (lease !== link) return
          task = '未收到小智转写，未提交给 DSH，请再说一次。'
          update()
        },
        report: (action, text, result) =>
          speakingTo === link && connected ? link.report(action, text, result) : 'blocked',
        ended: (reason, activate) => {
          if (lease === link) close(reason, activate)
        },
      }))
      device.taskRunning?.(!!link.cancelTask)
      await device.start()
    } catch (error) {
      if (lease === link) close(core.message?.(error) ?? '无法连接小智官方，请在侧栏检查设备状态。', false)
    }
  }
  return {
    toggle,
    close,
    select(id: string) {
      if (sessionId === id) return
      sessionId = id
      reroute?.(id)
    },
    interrupt: () => {
      lease?.revokeVoice()
      clearAnswer()
      call?.interrupt()
      update()
    },
    get retainsWindow() {
      return !!call?.retainsWindow
    },
    get active() {
      return !!lease
    },
  }
}
