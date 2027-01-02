// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { installDesktop, type DesktopFlow, type DesktopHost } from '../src/dsh/desktop-host.ts'
import { openProgram } from '../src/dsh/desktop-open.ts'
import type { Agent } from '../src/dsh/vision-host.ts'

function speech(text: string, rpcId = 'xz-desktop-' + crypto.randomUUID()) {
  return { id: crypto.randomUUID(), source: { kind: 'user', rpcId }, content: [{ type: 'text', text }] }
}

function fixture(available = true, guarded = true) {
  const agent: Agent = { id: 'a', session: { id: 'a' }, model: { current: () => undefined } }
  const lifetime = new AbortController()
  const exec = {
    agent,
    signal: new AbortController().signal,
    toolStep: { declarations: [{ name: 'cua_run_code' }] },
  }
  const state = {
    caps: {
      platform: 'windows',
      methods: ['findApps', 'listApps', 'getApp', 'listWindows'],
      sessionLocked: false as boolean | null,
      permissions: { accessibility: true },
    },
    apps: [
      {
        id: 'opaque\');inspect("not code")',
        displayName: '计算器',
        isRunning: false,
        identity: null as string | null,
      },
    ],
    windows: [
      {
        windowId: '1',
        isOnScreen: true,
        onCurrentSpace: null as boolean | null,
        title: 'secret',
        bounds: { width: 800, height: 600 },
      },
    ],
    programs: 0,
    filtered: false,
    windowsReads: 0,
    delay: false,
    waits: 0,
    denied: false,
    wrongId: false,
    doubleReply: false,
    onWindows: () => {},
    queries: [] as (string | null)[],
    selectors: [] as string[],
  }
  const cua = {
    getCapabilities: () => state.caps,
    findApps(query: string | null) {
      state.queries.push(query)
      return state.apps
    },
    listApps() {
      state.queries.push('running')
      return state.apps
    },
    getApp(selector: string) {
      state.selectors.push(selector)
      if (state.denied) throw Error('APP_ACCESS_DENIED /secret')
      return {
        getWindows() {
          state.windowsReads++
          state.onWindows()
          if (state.delay && state.windowsReads === 1) return []
          return state.windows
        },
      }
    },
  }
  let flow!: DesktopFlow
  type Handler = (...args: unknown[]) => unknown
  const listeners = new Map<string, Handler>()
  installDesktop(
    {
      on: (event: string, callback: Handler) => listeners.set(event, callback),
      agents: { get: (id: string) => (id === agent.id ? agent : undefined) },
      tools: {
        include: (registry: DesktopFlow) => {
          flow = registry
        },
        guard: guarded ? () => () => {} : undefined,
        get: (name: string, who: Agent) =>
          available && who === agent
            ? name === 'cua_run_code'
              ? {}
              : !state.filtered
                ? flow.get(name, who)
                : undefined
            : undefined,
        async execute(input: {
          toolStep: unknown
          calls: { id: string; name: string; arguments: string }[]
        }) {
          assert.equal(input.toolStep, exec.toolStep)
          assert.equal(input.calls.length, 1)
          const call = input.calls[0]
          assert.equal(call.name, 'cua_run_code')
          const { code } = JSON.parse(call.arguments)
          assert.doesNotMatch(
            code,
            /secret|opaque|\.activate\(|\.launch\(|\.click\(|\.pressKey\(|getScreenshot/,
          )
          state.programs++
          const content: { type: string; text: string }[] = []
          await runInNewContext('(async()=>{' + code + '})()', {
            cua,
            inspect: (text: string) => content.push({ type: 'text', text }),
            setTimeout: (fn: () => void) => {
              state.waits++
              fn()
            },
          })
          assert.equal(content.length, 1)
          assert.match(content[0].text, /^XZOPEN_[a-z]+_END$/u)
          if (state.doubleReply) content.push(content[0])
          return {
            results: [{ callId: state.wrongId ? 'wrong' : call.id, result: { isError: false, content } }],
          }
        },
      },
    } as unknown as DesktopHost,
    lifetime.signal,
  )
  const claim = (message: ReturnType<typeof speech>) => {
    listeners.get('agent/inbox/claimed')!({ agent, turn: 1, message })
    const entries = flow.getAll(agent)
    exec.toolStep.declarations = [{ name: 'cua_run_code' }, ...entries]
    return entries
  }
  const start = (text: string, rpcId = 'xz-desktop-' + crypto.randomUUID()) => {
    const message = speech(text, rpcId)
    claim(message)
    return flow.accept(agent, 1, [message])
  }
  const open = (text = '打开计算器') => {
    assert.match(start(text)?.content[0].text ?? '', /xiaozhi_dive_open_app/u)
    const entries = flow.getAll(agent)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].name, 'xiaozhi_dive_open_app')
    return entries[0]
  }
  return { state, agent, exec, flow, lifetime, start, open, claim, listeners }
}

test('DSH 先领取、冻结工具、再进入首步，声明对象保持一致且仅认领后可执行', async () => {
  const { agent, exec, flow, state, claim, listeners } = fixture()
  const message = speech('打开计算器')
  const [entry] = claim(message)
  assert.equal(entry.name, 'xiaozhi_dive_open_app')
  assert.deepEqual(flow.getAll({ ...agent }), [])
  await assert.rejects(entry.execute({}, exec))
  assert.equal(state.programs, 0)
  await listeners.get('agent/pre-step')!({ agent, turn: 1, signal: exec.signal }, async () => ({
    kind: 'enter',
    messages: [structuredClone(message)],
  }))
  assert.equal(flow.get(entry.name, agent), entry)
  await assert.rejects(
    entry.execute({}, { ...exec, toolStep: { declarations: [{ name: 'cua_run_code' }] } }),
  )
  assert.match(await entry.execute({}, exec), /可见窗口/)
  assert.equal(state.programs, 1)
  assert.deepEqual(claim(message), [])
})

test('冻结后若请求改变、取消、被拒、混入其他输入或宿主缺少能力，不启用快捷工具', async () => {
  for (const variant of ['text', 'id', 'rpc', 'turn', 'batch', 'stop', 'reject', 'filtered']) {
    const { agent, exec, flow, state, claim, listeners } = fixture()
    const message = speech('打开计算器')
    const [entry] = claim(message)
    if (variant === 'text') message.content[0].text = '打开画图'
    if (variant === 'id') message.id = crypto.randomUUID()
    if (variant === 'rpc') message.source.rpcId = 'xz-desktop-' + crypto.randomUUID()
    if (variant === 'stop') flow.stop(agent)
    if (variant === 'filtered') state.filtered = true
    const turn = variant === 'turn' ? 2 : 1
    const messages = variant === 'batch' ? [message, speech('打开画图')] : [message]
    await listeners.get('agent/pre-step')!({ agent, turn, signal: exec.signal }, async () =>
      variant === 'reject' ? { kind: 'reject' } : { kind: 'enter', messages },
    )
    assert.deepEqual(flow.getAll(agent), [], variant)
    await assert.rejects(entry.execute({}, exec))
    assert.equal(state.programs, 0)
  }
  const legacy = fixture()
  assert.doesNotMatch(
    legacy.flow.accept(legacy.agent, 1, [speech('打开计算器')])!.content[0].text,
    /xiaozhi_dive_open_app/,
  )
  const unguarded = fixture(true, false)
  assert.doesNotMatch(unguarded.start('打开计算器')!.content[0].text, /xiaozhi_dive_open_app/)
})

test('一次 DSH 程序按唯一应用选择器打开并复核，已运行应用不等待、不切前台', async () => {
  for (const [text, app, bundle] of [
    ['打开计算器', 'Calculator', ''],
    ['帮我打开画图', '画图', ''],
    ['Launch Notepad', '记事本', ''],
    ['打开计算器', '计算器', 'com.apple.calculator'],
    ['打开文本编辑', 'TextEdit', 'com.apple.TextEdit'],
    ['打开备忘录', 'Notes', 'com.apple.Notes'],
    ['打开访达', 'Finder', 'com.apple.finder'],
  ]) {
    const { open, exec, state, flow, agent } = fixture()
    const match = state.apps[0]
    match.displayName = app
    match.isRunning = true
    if (bundle) {
      state.caps.platform = 'macos'
      match.id = bundle
      match.identity = '/System/Applications/' + app + '.app'
    }
    const tool = open(text)
    const receipt = await tool.execute({}, exec)
    assert.match(receipt, /可见窗口/u)
    assert.doesNotMatch(receipt, /secret|opaque|com\.apple/u)
    assert.equal(state.programs, 1)
    assert.equal(state.waits, 0)
    assert.deepEqual(state.queries, [app === 'Finder' ? 'running' : bundle || null])
    assert.deepEqual(state.selectors, [match.id])
    assert.equal(state.windowsReads, 1)
    assert.deepEqual(flow.getAll(agent), [])
    await assert.rejects(tool.execute({}, exec))
    assert.ok(flow.guard({ agent, token: Symbol(), name: 'cua', arguments: { method: 'getApp' } }))
    assert.equal(state.programs, 1)
  }
})

test('应用启动后仅在没有窗口时补读一次，不重复申请启动', async () => {
  const { state, exec, open } = fixture()
  state.delay = true
  assert.match(await open().execute({}, exec), /可见窗口/)
  assert.equal(state.waits, 1)
  assert.equal(state.windowsReads, 2)
  assert.equal(state.selectors.length, 1)
  assert.equal(state.programs, 1)
})

test('网页、切换、搜索、复合命令、路径、否定和未授权入口不提供原生应用工具', () => {
  const { start, flow, agent } = fixture()
  for (const text of [
    '打开小红书',
    '打开 Safari',
    '切换到记事本',
    '打开微信',
    '打开终端',
    '打开记事本并输入苹果',
    '不要打开计算器',
    '打开画图然后保存',
    '搜索计算器',
    '打开C:\\Windows\\notepad.exe',
    '打开计算器吗？',
  ]) {
    start(text)
    assert.equal(flow.get('xiaozhi_dive_open_app', agent), undefined, text)
  }
  start('打开计算器', 'ordinary')
  assert.deepEqual(flow.getAll(agent), [])
  assert.throws(() => openProgram('C:/other.exe' as 'calculator'))
  const off = fixture(false)
  off.start('打开计算器')
  assert.deepEqual(off.flow.getAll(off.agent), [])
})

test('平台不支持、锁屏、同名应用、重复 ID 或伪装成系统应用时不选择应用', async () => {
  type State = ReturnType<typeof fixture>['state']
  const cases: ((s: State) => void)[] = [
    (s) => {
      s.caps.platform = 'linux'
    },
    (s) => {
      s.caps.sessionLocked = null
    },
    (s) => {
      s.caps.sessionLocked = true
    },
    (s) => {
      s.caps.permissions.accessibility = false
    },
    (s) => {
      s.caps.methods = ['findApps', 'getApp']
    },
    (s) => {
      s.apps = []
    },
    (s) => {
      s.apps.push({ ...s.apps[0], displayName: 'Calculator', id: 'different' })
    },
    (s) => {
      s.apps.push({ ...s.apps[0], displayName: 'something else' })
    },
    (s) => {
      s.apps[0].displayName = '计算器 Plus'
    },
    (s) => {
      s.caps.platform = 'macos'
      s.apps[0].id = 'com.apple.calculator'
      s.apps[0].identity = '/Users/test/Applications/Calculator.app'
    },
  ]
  for (const change of cases) {
    const { state, exec, open } = fixture()
    change(state)
    await assert.rejects(open().execute({}, exec), /未能核实/)
    assert.equal(state.selectors.length, 0)
  }
  const wrong = fixture()
  await assert.rejects(wrong.open('打开访达').execute({}, wrong.exec))
  assert.equal(wrong.state.selectors.length, 0)
})

test('拒绝授权、窗口不可见、错误回执、取消和过期都不报成功或重新启动', async () => {
  for (const reason of [
    'denied',
    'hidden',
    'other space',
    'zero bounds',
    'ambiguous',
    'mismatch',
    'double',
    'stop',
    'error',
  ]) {
    const { state, exec, open, flow, agent } = fixture()
    if (reason === 'denied') state.denied = true
    if (reason === 'hidden') state.windows[0].isOnScreen = false
    if (reason === 'other space') state.windows[0].onCurrentSpace = false
    if (reason === 'zero bounds') state.windows[0].bounds.width = 0
    if (reason === 'ambiguous') state.windows.push({ ...state.windows[0], windowId: '2' })
    if (reason === 'mismatch') state.wrongId = true
    if (reason === 'double') state.doubleReply = true
    if (reason === 'stop') state.onWindows = () => flow.stop(agent)
    if (reason === 'error')
      state.onWindows = () => {
        throw Error('secret')
      }
    const tool = open()
    await assert.rejects(tool.execute({}, exec), /未能核实/)
    await assert.rejects(tool.execute({}, exec))
    if (reason !== 'stop')
      assert.ok(flow.guard({ agent, token: Symbol(), name: 'cua', arguments: { method: 'getApp' } }))
    assert.equal(state.selectors.length, 1, reason)
    assert.equal(state.programs, 1)
  }
})

test('工具不接受模型参数或跨会话复用，普通 CUA 已申请过的打开操作不能重放', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const { state, exec, agent, flow, open } = fixture()
  const tool = open()
  await assert.rejects(tool.execute({ app: 'other' }, exec))
  await assert.rejects(tool.execute({}, { ...exec, agent: { ...agent } }))
  await assert.rejects(tool.execute({}, { ...exec, toolStep: undefined }))
  const call = { agent, token: Symbol(), name: 'cua', arguments: { method: 'getApp' } }
  assert.equal(flow.guard(call), undefined)
  flow.result(call, { isError: true })
  assert.ok(flow.guard({ ...call, token: Symbol() }))
  assert.ok(flow.guard({ ...call, token: Symbol(), arguments: { method: 'launchApp' } }))
  assert.deepEqual(flow.getAll(agent), [])
  await assert.rejects(tool.execute({}, exec))
  const expired = open()
  t.mock.timers.tick(90001)
  await assert.rejects(expired.execute({}, exec))
  assert.equal(state.programs, 0)
})

// Drive the actual stream hook one admitted step at a time. Only the DSH
// skill receipt, native application catalog and window observations are fake.
function fastLoop(platform: 'win32' | 'darwin') {
  const { flow, agent, exec, claim, state } = fixture()
  if (platform === 'darwin') {
    state.caps.platform = 'macos'
    state.apps[0].id = 'com.apple.calculator'
    state.apps[0].identity = '/System/Applications/Calculator.app'
  }
  const message = { ...speech('打开计算器', 'xz-desktop-fast-' + crypto.randomUUID()), role: 'user' }
  const [entry] = claim(message)
  assert.equal(entry.name, 'xiaozhi_dive_open_app')
  exec.toolStep.declarations.push({ name: 'skill' })
  // Only accept() reads the host platform. Restore it synchronously, before
  // any async work, so both desktop variants can run on a Linux test runner.
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')!
  const messages: unknown[] = [message]
  try {
    Object.defineProperty(process, 'platform', { ...descriptor, value: platform })
    const notice = flow.accept(agent, 1, [message], { step: 1, signal: exec.signal })
    assert.ok(notice)
    messages.push(notice)
  } finally {
    Object.defineProperty(process, 'platform', descriptor)
  }
  type Proposal = { type: 'tool-call'; id: string; name: string; arguments: string }
  type Block = Proposal | { type: 'text'; text: string }
  async function read(
    step: number,
    next: () => AsyncIterable<unknown> = () => assert.fail('unexpected model dispatch'),
  ) {
    if (step !== 1) flow.accept(agent, 1, [], { step, signal: exec.signal })
    const request = Object.freeze({
      sessionId: agent.id,
      signal: exec.signal,
      messages: structuredClone(messages),
      tools: exec.toolStep.declarations.map(({ name }) => ({ name })),
    })
    const blocks: Block[] = []
    for await (const event of flow.stream(request, next)) {
      const frame = event as { type: string; block: Block }
      if (frame.type === 'block-end') blocks.push(frame.block)
    }
    assert.equal(blocks.length, 1)
    return blocks[0]
  }
  function receipt(call: Proposal, isError: boolean, value?: unknown) {
    const { id, name } = call
    const dispatch = { agent, name, callId: id, arguments: JSON.parse(call.arguments) }
    flow.result(dispatch, { isError, value })
    messages.push(
      { role: 'assistant', content: [call] },
      { role: 'tool', toolCallId: id, source: { kind: 'tool', callId: id }, isError, content: [] },
    )
    return dispatch
  }
  async function load(denied = false) {
    const skill = await read(1)
    assert.equal(skill.type, 'tool-call')
    assert.equal(skill.name, 'skill')
    assert.deepEqual(JSON.parse(skill.arguments), { name: 'computer-use' })
    assert.equal(state.programs, 0)
    receipt(
      skill,
      denied,
      denied ? undefined : { name: 'computer-use', provider: 'dsh-cua', content: 'fixture rules' },
    )
    return skill.id
  }
  return { flow, agent, entry, exec, state, load, read, receipt }
}

for (const platform of ['win32', 'darwin'] as const) {
  test('本地快速打开依次核对规则、工具与可见窗口回执 · ' + platform, async () => {
    const { flow, agent, entry, exec, state, load, read, receipt } = fastLoop(platform)
    const skillId = await load()
    const open = await read(2)
    assert.equal(open.type, 'tool-call')
    assert.equal(open.name, entry.name)
    assert.notEqual(open.id, skillId)
    assert.deepEqual(JSON.parse(open.arguments), {})
    assert.equal(state.programs, 0)
    const invocation = { ...exec, callId: open.id }
    const value = await entry.execute(JSON.parse(open.arguments), invocation)
    const dispatch = receipt(open, false, value)
    flow.result(dispatch, { isError: false, value })
    const answer = await read(3)
    assert.equal(answer.type, 'text')
    assert.match(answer.text, /计算器窗口可见/u)
    assert.doesNotMatch(answer.text, /secret|opaque|com\.apple/u)
    await assert.rejects(entry.execute({}, invocation))
    assert.deepEqual(flow.getAll(agent), [])
    assert.equal(state.programs, 1)
    assert.deepEqual(state.selectors, [state.apps[0].id])
  })
}

test('本地提议发出前、缺少调用编号、错用规则调用编号时均拒绝，正确提议只执行一次', async () => {
  const { entry, exec, state, load, read } = fastLoop('win32')
  await assert.rejects(entry.execute({}, exec))
  await assert.rejects(entry.execute({}, { ...exec, callId: 'not-proposed' }))
  const skillId = await load()
  await assert.rejects(entry.execute({}, { ...exec, callId: skillId }))
  const open = await read(2)
  assert.equal(open.type, 'tool-call')
  assert.equal(open.name, entry.name)
  await assert.rejects(entry.execute({}, exec))
  await assert.rejects(entry.execute({}, { ...exec, callId: skillId }))
  assert.equal(state.programs, 0)
  const invocation = { ...exec, callId: open.id }
  assert.match(await entry.execute({}, invocation), /可见窗口/u)
  await assert.rejects(entry.execute({}, invocation))
  assert.equal(state.programs, 1)
})

test('宿主未提供规则工具时退回模型，保留原有打开能力与去重', async () => {
  const { entry, exec, state, read } = fastLoop('win32')
  exec.toolStep.declarations = exec.toolStep.declarations.filter(({ name }) => name !== 'skill')
  const open = await read(1, async function* () {
    yield {
      type: 'block-end',
      block: { type: 'tool-call', name: entry.name, id: 'from-model', arguments: '{}' },
    }
  })
  assert.equal(open.type, 'tool-call')
  assert.equal(open.id, 'from-model')
  assert.equal(state.programs, 0)
  assert.match(await entry.execute({}, exec), /可见窗口/u)
  await assert.rejects(entry.execute({}, exec))
  assert.equal(state.programs, 1)
})

test('规则读取被拒时本地提议停止，不派发打开工具', async () => {
  const { load, read, state, entry, exec, flow, agent } = fastLoop('win32')
  const skillId = await load(true)
  await assert.rejects(entry.execute({}, { ...exec, callId: skillId }))
  const answer = await read(2)
  assert.equal(answer.type, 'text')
  assert.match(answer.text, /未能确认.*规则/u)
  await assert.rejects(entry.execute({}, exec))
  await assert.rejects(entry.execute({}, { ...exec, callId: skillId }))
  assert.deepEqual(flow.getAll(agent), [])
  assert.ok(flow.guard({ agent, token: Symbol(), name: 'cua', arguments: { method: 'getApp' } }))
  assert.equal(state.programs, 0)
})

test('打开提议没有回执时结束本轮，迟到的原编号和直接 getApp 均不能再执行', async () => {
  const { load, read, state, entry, exec, flow, agent } = fastLoop('win32')
  await load()
  const open = await read(2)
  assert.equal(open.type, 'tool-call')
  assert.equal(open.name, entry.name)
  const answer = await read(3)
  assert.equal(answer.type, 'text')
  assert.match(answer.text, /未能核实/u)
  await assert.rejects(entry.execute({}, { ...exec, callId: open.id }))
  assert.deepEqual(flow.getAll(agent), [])
  assert.ok(flow.guard({ agent, token: Symbol(), name: 'cua', arguments: { method: 'getApp' } }))
  assert.equal(state.programs, 0)
})

for (const scenario of [
  'denied',
  'no windows',
  'wrong id',
  'duplicate marker',
  'missing execution',
  'rejected proposal',
]) {
  test('本地快速打开不能凭错误或重复回执报成功，不重发 · ' + scenario, async () => {
    const { flow, agent, entry, exec, state, load, read, receipt } = fastLoop('win32')
    await load()
    const open = await read(2)
    assert.equal(open.type, 'tool-call')
    assert.equal(open.name, entry.name)
    state.denied = scenario === 'denied'
    if (scenario === 'no windows') state.windows = []
    state.wrongId = scenario === 'wrong id'
    state.doubleReply = scenario === 'duplicate marker'
    const invocation = { ...exec, callId: open.id }
    const skipped = scenario === 'missing execution' || scenario === 'rejected proposal'
    if (skipped) {
      // A successful looking DSH result alone cannot replace native evidence.
      if (scenario === 'missing execution') receipt(open, false, '已核实指定应用有可见窗口。')
      else receipt(open, true)
      await assert.rejects(entry.execute({}, invocation))
    } else {
      await assert.rejects(entry.execute(JSON.parse(open.arguments), invocation), /未能核实/u)
      const dispatch = receipt(open, true)
      flow.result(dispatch, { isError: false, value: '已核实指定应用有可见窗口。' })
      await assert.rejects(entry.execute({}, invocation))
    }
    const answer = await read(3)
    assert.equal(answer.type, 'text')
    assert.match(answer.text, /未能核实/u)
    assert.doesNotMatch(answer.text, /secret|opaque|窗口可见/u)
    await assert.rejects(entry.execute({}, invocation))
    assert.deepEqual(flow.getAll(agent), [])
    assert.equal(state.programs, skipped ? 0 : 1)
    assert.equal(state.selectors.length, state.programs)
    if (scenario === 'no windows') assert.equal(state.windowsReads, 2)
  })
}
