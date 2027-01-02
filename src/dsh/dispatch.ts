// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { PanelState } from '#client-ui'
import { safeInput, type IntentInput, type Meaning } from './intent-contract.ts'
import { currentTask, partialCommand } from '../tasks/dsh/current-task.ts'
import { vetoAutomatic } from '../tasks/dsh/handoff.ts'
import { desktopRequest } from './desktop-request.ts'

// A hint can only select how an already approved prompt is delivered. It
// cannot create a prompt, change its contents or grant approval to run it.
export type DeliveryHint = 'current' | 'separate'

function body(text: string) {
  return text
    .normalize('NFKC')
    .trim()
    .replace(/^(?:(?:你好小智|小智|麻烦你|麻烦|请你|请|帮我|给我|替我|你帮我)[,、 ]*){0,4}/u, '')
    .replace(/[。.!、, ]+$/u, '')
}

// Match timing only at the beginning. A turn such as “改成蓝色，然后再导出”
// belongs to one correction. Never submit its second half independently.
const scheduled =
  /^(?:(?:等|等到)?(?:(?:当前|这个|这轮|这一步|前面|上个)(?:的)?(?:任务|工作)?)?(?:做完|画完|处理完|完成|结束|跑完)(?:(?:之|以)?后[,、 ]*再?|[,、 ]*再)|等(?:当前|这个|这轮|这一步|前面)(?:的)?(?:任务|工作)?(?:做完|完成|结束)|下一步|下一轮|下一个任务|排队|然后再|after (?:this|that|the current task)\b|next[, ]|queue )/iu
const standalone = /^(?:另外|另|单独)[,、 ]*(?:再)?(?:帮我|给我)?/u
const creation =
  /^(新建|创建|制作|生成|做|写|设计|绘制|画|建|开发|编写|搭建)(另?一[个份张只辆幅篇套款座条]|个)(.+)$/u

export function deliveryMode(text: string, running: boolean, next = false, hint?: DeliveryHint) {
  if (!running || next) return 'queue'
  const phrase = body(text)
  if (scheduled.test(phrase) || hint === 'separate') return 'queue'
  const desktop = desktopRequest(text)
  if (
    desktop &&
    desktop.kind !== 'navigate' &&
    desktop.kind !== 'closeTab' &&
    !(desktop.kind === 'application' && hint === 'current')
  )
    return 'queue'
  // Preserve an explicit current-object link, e.g. “画一个它的侧面”.
  // Plain text, explicit handoffs and offline fallback lack model hints.
  const fresh =
    creation.test(phrase.replace(standalone, '')) ||
    /^(?:create|draw|write|build) (?:a|an|another) /iu.test(phrase)
  return !hint && fresh ? 'queue' : 'steer'
}

// The offline shortcut is intentionally much narrower than deliveryMode.
// Recognizing a time expression alone never authorizes a new task.
export function taskLaneIntent(input: IntentInput): { layer: 'context'; value: Meaning } | undefined {
  if (input.pending || input.brief.state !== 'running' || !safeInput(input) || vetoAutomatic(input.speech))
    return
  const phrase = body(input.speech)
  const prefix = scheduled.exec(phrase)?.[0]
  if (standalone.test(phrase)) {
    const target = phrase.replace(standalone, '')
    const create = creation.exec(target)
    if (
      !create ||
      !currentTask(target, false) ||
      partialCommand(target) ||
      /[“”‘’「」『』"'?。；,、]|然后|接着|或者|还是|如果|假设|同意|确认|允许|授权|审批|停止|取消|转述|怎么|如何|能否|不想|(?:呢|吗|吧|啊|了)$/u.test(
        target,
      )
    )
      return
    const [, action, , detail] = create
    if (!input.speech.includes(action) || !input.speech.includes(detail)) return
    return {
      layer: 'context',
      value: { label: 'task', target: 'new', action, detail, link: 'none', missing: 'none' },
    }
  }
  if (!prefix) return
  const rest = phrase.slice(prefix.length).replace(/^[,、 ]*(?:再)?(?:帮我|给我)?/u, '')
  const match =
    /^(导出)(?:一下)?(?:(?:为|成)? *(图片|预览图|矢量图|文件|PNG|SVG|PDF|JPE?G))?(?:吧)?$/iu.exec(rest)
  if (!match) return
  const [, action, detail = ''] = match
  if (!input.speech.includes(action) || !input.speech.includes(detail)) return
  return {
    layer: 'context',
    value: { label: 'edit', target: 'current', action, detail, link: 'none', missing: 'none' },
  }
}

// Arm on a fresh microphone turn, never the snapshot at mount or a device reply.
export class VoiceTurn {
  #phase: PanelState['phase']
  #open = false
  constructor(initial: PanelState['phase']) {
    this.#phase = initial
  }
  update(s: Pick<PanelState, 'phase' | 'typed' | 'userText'>, onBegin: () => void) {
    const entering = s.phase === 'hearing' && this.#phase !== 'hearing'
    this.#phase = s.phase
    if (s.typed || !['hearing', 'waiting', 'speaking'].includes(s.phase)) {
      this.#open = false
      return
    }
    if (entering) {
      this.#open = true
      onBegin()
    }
    if (this.#open && s.phase !== 'hearing' && s.userText.trim()) {
      this.#open = false
      return s.userText.trim()
    }
  }
}
