// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { callStateLabel } from '../src/call-robot.ts'
import { OfficialCall, type CallPhase } from '../src/tasks/device/live-call.ts'
import type { VoiceGate, VoiceSessionHooks } from '#core/audio/gate.ts'
import type { DevicePort } from '../src/tasks/device/port.ts'
import type { BrowserEvent } from '../src/tasks/native.ts'
import type { Outcome } from '../src/tasks/mcp/contract.ts'

test('进行中的状态在翻译之后只加一次三个点，静止与待确认提示不变', () => {
  for (const state of [
    '正在听',
    '正在想',
    '你在说',
    '正在回答',
    '连接中',
    '语音重连中',
    '正在匹配唤醒词',
    '正在播报进展',
  ]) {
    assert.equal(
      callStateLabel(state, (s) => s),
      state + '...',
    )
    assert.equal(
      callStateLabel(state, () => 'Listening…'),
      'Listening...',
    )
  }
  for (const state of ['未连接', '待唤醒', '已暂停收音', '已唤醒，请说', '请在 DSH 确认'])
    assert.equal(
      callStateLabel(state, (s) => s),
      state,
    )
  assert.equal(
    callStateLabel('提示中 · 暂停收音', (s) => s),
    '提示中... · 暂停收音',
  )
})

// Drive the actual turn, timers, gate hooks and call owner without a microphone,
// model or network. Simulate the cloud omitting the final TTS stop marker.
const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
async function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  class Codec {
    configure() {}
    async flush() {}
    close() {}
  }
  for (const [key, value] of Object.entries({
    window: { AudioEncoder: Codec, AudioDecoder: Codec, AudioWorkletNode: class {} },
    AudioEncoder: Codec,
    AudioDecoder: Codec,
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() =>
      old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key),
    )
  }
  let hooks!: VoiceSessionHooks
  let emit!: (event: BrowserEvent) => void
  let response: Outcome = 'clarify'
  let local = true
  const states: CallPhase[] = []
  const operations: string[] = []
  const interrupts: boolean[] = []
  const accepted: string[] = []
  const call = new OfficialCall(
    async (_, h) => {
      hooks = h
      return {
        setEngaged() {},
        reset() {},
        playback: { context: { state: 'running', resume: async () => {} } },
      } as unknown as VoiceGate
    },
    {
      live: () => true,
      waitForDecision: true,
      hasLocalReply: () => local,
      state: (phase) => states.push(phase),
      begin() {},
      caption() {},
      heard: async (text) => {
        accepted.push(text)
        return response
      },
      localOnly: () => response === 'clarify',
      interrupted: (timedOut) => interrupts.push(!!timedOut),
      report: () => response,
      ended(message) {
        assert.equal(message, '')
      },
    },
    (send) => {
      emit = send
      return {
        connect: async () => {
          send({ type: 'state', phase: 'ready', message: '', format: { sampleRate: 24000, frameMs: 60 } })
          return { ok: true }
        },
        send: async (op: string) => {
          operations.push(op)
          return { ok: true }
        },
        cancelReport: () => false,
        cancelWake: () => false,
        disconnect: async () => {},
        drained() {
          operations.push('drained')
        },
        currentResult: true,
        canReport: true,
        supportsReport: true,
      } as unknown as DevicePort
    },
  )
  t.after(() => call.close())
  await call.start()
  const speak = async (text: string, result: Outcome) => {
    response = result
    hooks.start()
    hooks.utterance(new Int16Array(0), 0)
    await tick()
    assert.equal(states.at(-1), 'waiting')
    emit({ type: 'caption', speaker: 'child', text })
    t.mock.timers.tick(140)
    await tick()
  }
  return {
    call,
    hooks,
    accepted,
    emit,
    speak,
    states,
    operations,
    interrupts,
    disable: () => {
      local = false
    },
  }
}

test('已确定的本地澄清无需等待远端静音播完，迟到的结束标记不影响下一轮', async (t) => {
  const d = await setup(t)
  await d.speak('就是刚才打开的标签页呀。', 'clarify')
  t.mock.timers.tick(349)
  assert.equal(d.states.at(-1), 'waiting')
  t.mock.timers.tick(1)
  assert.equal(d.states.at(-1), 'ready')
  assert.deepEqual(d.operations, ['listen', 'finish', 'abort'])
  assert.deepEqual(d.interrupts, [])
  d.emit({ type: 'speaking', active: false })
  await tick()
  await d.speak('在电脑上打开计算器', 'running')
  t.mock.timers.tick(9000)
  assert.equal(d.states.at(-1), 'waiting')
  d.emit({ type: 'speaking', active: false })
  await tick()
  assert.equal(d.states.at(-1), 'ready')
  assert.deepEqual(d.operations.slice(3), ['listen', 'finish', 'drained'])
})

for (const query of [false, true]) {
  test((query ? '查询兜底' : '本机追问') + '后，下一句只有收音中转写也能处理一次', async (t) => {
    const d = await setup(t)
    const first = query ? '读取当前任务状态' : '改成蓝色'
    await d.speak(first, query ? 'complete' : 'clarify')
    t.mock.timers.tick(query ? 8000 : 350)
    assert.equal(d.states.at(-1), 'ready')
    d.emit({ type: 'caption', speaker: 'child', text: '上一轮迟到的转写' })
    d.emit({ type: 'speaking', active: false })
    d.hooks.start()
    assert.equal(d.states.at(-1), 'hearing')
    const next = '小熊的外套'
    d.emit({ type: 'caption', speaker: 'child', text: next })
    assert.deepEqual(d.accepted, [first])
    d.hooks.utterance(new Int16Array(0), 0)
    await tick()
    d.emit({ type: 'speaking', active: false })
    await tick()
    assert.deepEqual(d.accepted, [first, next])
    assert.equal(d.states.at(-1), 'ready')
  })
}

test('用户真正插话时，仍丢弃录音期间上一轮可能迟到的转写', async (t) => {
  const d = await setup(t)
  await d.speak('改成蓝色', 'clarify')
  d.hooks.start()
  d.emit({ type: 'caption', speaker: 'child', text: '上一轮迟到的转写' })
  d.hooks.utterance(new Int16Array(0), 0)
  await tick()
  d.emit({ type: 'caption', speaker: 'child', text: '画一只熊' })
  d.emit({ type: 'speaking', active: false })
  await tick()
  assert.deepEqual(d.accepted, ['改成蓝色', '画一只熊'])
})

test('已核实的任务答复限时等小智出声，真实音频或用户插话取消本轮兜底', async (t) => {
  const d = await setup(t)
  await d.speak('读取当前任务状态', 'complete')
  t.mock.timers.tick(7999)
  assert.equal(d.states.at(-1), 'waiting')
  t.mock.timers.tick(1)
  assert.equal(d.states.at(-1), 'ready')
  await d.speak('关闭这个标签页面', 'clarify')
  d.call.interrupt()
  await d.speak('刚才的任务结果是什么', 'complete')
  d.disable()
  t.mock.timers.tick(8500)
  assert.equal(d.states.at(-1), 'waiting')
  assert.deepEqual(d.interrupts, [false])
  assert.equal(d.operations.filter((op) => op === 'abort').length, 2)
})

test('重复的云端播报开始信号不能无限延长等待，超时仍保留通话', async (t) => {
  const d = await setup(t)
  d.disable()
  await d.speak('读取当前任务状态', 'complete')
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(8000)
    d.emit({ type: 'speaking', active: true })
  }
  t.mock.timers.tick(4000)
  assert.equal(d.states.at(-1), 'ready')
  assert.equal(d.call.closed, false)
  assert.deepEqual(d.interrupts, [true])
})
