// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import assert from 'node:assert/strict'
import test from 'node:test'
import { controlProgram, type ControlBatch } from '../src/dsh/control-program.ts'
import { parseBatch } from '../src/dsh/control-request.ts'
import { DesktopFlow, type DesktopHost } from '../src/dsh/desktop-host.ts'
import { batchTool, openTool } from '../src/dsh/desktop-plan.ts'
import { desktopRequest } from '../src/dsh/desktop-request.ts'
import { siteRequest, validSiteRequest } from '../src/dsh/site-request.ts'
import { siteProgram } from '../src/dsh/site-program.ts'
import { conversation } from './conversation-fixture.ts'
import type { Agent } from '../src/dsh/vision-host.ts'

test('小智通话中明确的普通应用和网页批量命令按原话发一次，后续工具回调不能再次提交', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } })
  for (const text of ['在记事本窗口点击查找按钮', '在 Chrome 窗口向下滚动两次，然后点击下一页按钮']) {
    let models = 0
    const d = await conversation(false, async () => {
      models++
      return 'chat'
    })
    try {
      const result = await d.say(text)
      assert.equal(result, 'running')
      await d.link.report({ name: 'dsh_route', value: '' }, text, result)
      assert.deepEqual(d.actions, ['queue ' + text])
      assert.match(d.state.id, /^xz-desktop-fast-/)
      assert.equal(models, 0)
    } finally {
      d.link.dispose()
    }
  }
})

const page = '小智，请在 Chrome 里向下滚动两次，然后往上翻一下，再点击下一页按钮。'
const calc = '帮我在计算器中点击清除按钮。'
const scroll = '用 Microsoft Edge 向上滑动三次'

test('完整语句先去掉礼貌前缀，保留明确应用、每次滚动方向、角色和原始控件名称', () => {
  const cases: [string, ControlBatch][] = [
    [page, { app: 'Chrome', moves: ['down', 'down', 'up'], press: { role: 'button', label: '下一页' } }],
    [calc, { app: '计算器', moves: [], press: { role: 'button', label: '清除' } }],
    [scroll, { app: 'Microsoft Edge', moves: ['up', 'up', 'up'] }],
    [
      '在 Edge 里向下滚动两次，再点击帮助链接',
      { app: 'Edge', moves: ['down', 'down'], press: { role: 'link', label: '帮助' } },
    ],
    [
      '在记事本窗口点击查找下一个按钮',
      { app: '记事本', moves: [], press: { role: 'button', label: '查找下一个' } },
    ],
    ['在计算器里点击5', { app: '计算器', moves: [], press: { role: 'button', label: '5' } }],
    [
      '请在 Safari 里面单击名为「帮助」的链接。',
      { app: 'Safari', moves: [], press: { role: 'link', label: '帮助' } },
    ],
  ]
  for (const [text, batch] of cases) assert.deepEqual(desktopRequest(text)?.batch, batch, text)
})

test('常用方向、次数、角色、引号和应用名组合不丢步骤', () => {
  for (const browser of ['Edge', 'Firefox', '谷歌浏览器', 'Google Chrome'])
    for (const [verb, direction] of [
      ['向下滚动', 'down'],
      ['往上滑', 'up'],
    ])
      for (const [num, count] of [
        ['一', 1],
        ['两', 2],
        ['3', 3],
      ] as const)
        for (const [operation, role] of [
          ['点一下“帮助”链接', 'link'],
          ['点击帮助按钮', 'button'],
        ]) {
          const text = '在' + browser + '里' + verb + num + '次,然后' + operation
          const expected = {
            app: browser,
            moves: Array(count).fill(direction),
            press: { role, label: '帮助' },
          }
          assert.deepEqual(parseBatch(text), expected, text)
          assert.deepEqual(desktopRequest(text)?.batch, expected, text)
        }
})

test('否定、问句、敏感标签、超过三步、多个点击、非指定窗口和残缺语句均不可截取前缀执行', () => {
  for (const text of [
    '点击下一页按钮',
    '在浏览器里点击下一页按钮',
    '在未知软件里点击帮助按钮',
    '在 Chrome 里点击',
    '在 Chrome 里向下滚动两次,然后',
    '在 Chrome 里向下滚动四次',
    '在 Chrome 里向下滚动三次,再往上翻一下',
    '在 Chrome 里向下滚动1次,然后向上滚动3次',
    '在 Chrome 里点击上一页,再点击下一页',
    '在 Chrome 里点击下一页或上一页按钮',
    '在 Chrome 中点击下一页然后删除文件',
    '在 Chrome 中点击允许授权',
    '在 Chrome 里点击验证码123456',
    '在 Chrome 中点击登录',
    '在记事本中向下滑一次',
    '在记事本中点击5',
    '在计算器里点击123456',
    '请不要在计算器中点击清除按钮',
    '在计算器里点击清除按钮吗',
    '在计算器里点击清除按钮,算了',
    '在记事本点击帮助按钮,再打开谷歌浏览器',
    '在 Chrome 中点击帮助按钮,不要执行',
  ]) {
    assert.equal(parseBatch(text), undefined, text)
    assert.equal(desktopRequest(text)?.batch, undefined, text)
  }
})

type Proposal = { type: 'tool-call'; name: string; id: string; arguments: string }
type Block = Proposal | { type: 'text'; text: string }
type ProgramCall = {
  agent: Agent
  signal: AbortSignal
  toolStep: unknown
  calls: { id: string; name: string; arguments: string }[]
}

// Exercise the actual DesktopFlow and DesktopPlan as a DSH loop. The host
// only captures the generated CUA program and returns synthetic markers.
function fixture(text = page, fast = true) {
  const agent: Agent = { id: 'local', session: { id: 'local' }, model: { current: () => undefined } }
  const lifetime = new AbortController()
  const controller = new AbortController()
  const signal = controller.signal
  const input = {
    id: crypto.randomUUID(),
    role: 'user',
    source: { kind: 'user', rpcId: (fast ? 'xz-desktop-fast-' : 'xz-desktop-') + crypto.randomUUID() },
    content: [{ type: 'text', text }],
  }
  const state = {
    programs: [] as ProgramCall[],
    marker: 'XZBATCH_updated_3_END',
    fault: '',
    onDispatch: (_call: ProgramCall) => {},
  }
  const flow: DesktopFlow = new DesktopFlow(
    {
      agents: { get: (id: string) => (id === agent.id ? agent : undefined) },
      tools: {
        get: (name: string, who: Agent) =>
          who !== agent ? undefined : name === 'cua_run_code' ? {} : flow.get(name, who),
        async execute(call: ProgramCall) {
          state.programs.push(call)
          state.onDispatch(call)
          const [item] = call.calls
          if (state.fault === 'throw') throw Error('private window detail')
          const content = [{ type: 'text', text: state.marker }]
          if (state.fault === 'duplicate') content.push(content[0])
          if (state.fault === 'non-text') content[0].type = 'image'
          return {
            results: [
              {
                callId: state.fault === 'id' ? 'other' : item.id,
                result: { isError: state.fault === 'error', content },
              },
            ],
          }
        },
      },
    } as unknown as DesktopHost,
    lifetime.signal,
  )
  flow.claim(agent, 1, input)
  const entries = flow.getAll(agent)
  const toolStep = { declarations: [{ name: 'skill' }, { name: 'cua_run_code' }, ...entries] }
  const exec = { agent, signal, toolStep }
  const messages: unknown[] = [input]
  const accept = () => {
    const notice = flow.accept(agent, 1, [input], { step: 1, signal })
    assert.ok(notice)
    messages.push(notice)
    return notice.content[0].text
  }
  const read = async (step: number, fallback = false) => {
    if (step !== 1) flow.accept(agent, 1, [], { step, signal })
    const request = Object.freeze({
      sessionId: agent.id,
      signal,
      messages: structuredClone(messages),
      tools: toolStep.declarations.map(({ name }) => ({ name })),
    })
    const blocks: Block[] = []
    async function* model() {
      assert.ok(fallback, 'unexpected model call')
      yield { type: 'block-end', block: { type: 'text', text: 'model' } }
    }
    for await (const event of flow.stream(request, model)) {
      const frame = event as { type: string; block: Block }
      if (frame.type === 'block-end') blocks.push(frame.block)
    }
    assert.equal(blocks.length, 1)
    return blocks[0]
  }
  const record = (call: Proposal, value?: unknown, isError = false) => {
    flow.result(
      { agent, name: call.name, callId: call.id, arguments: JSON.parse(call.arguments) },
      { isError, value },
    )
    messages.push(
      { role: 'assistant', content: [call] },
      {
        role: 'tool',
        source: { kind: 'tool', callId: call.id },
        toolCallId: call.id,
        isError,
        content: [],
      },
    )
  }
  const load = async () => {
    const skill = await read(1)
    assert.ok(skill.type === 'tool-call' && skill.name === 'skill')
    assert.deepEqual(JSON.parse(skill.arguments), { name: 'computer-use' })
    record(skill, { name: 'computer-use', provider: 'dsh-cua', content: 'synthetic rules' })
    const proposal = await read(2)
    assert.ok(proposal.type === 'tool-call' && proposal.name === batchTool)
    assert.equal(proposal.arguments, '{}')
    return proposal
  }
  return {
    agent,
    flow,
    lifetime,
    controller,
    exec,
    state,
    input,
    entries,
    entry: entries[0],
    messages,
    accept,
    read,
    record,
    load,
  }
}

test('站点快速操作只从完整原话选择固定 HTTPS 路径，模型不传网址或关键词', async () => {
  for (const [text, url, browser] of [
    ['用 Edge 打开百度', 'https://www.baidu.com/', 'Edge'],
    [
      '用 Chrome 打开小红书搜索纸飞机',
      'https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent('纸飞机'),
      'Chrome',
    ],
    ['在 B 站搜索折纸', 'https://search.bilibili.com/all?keyword=' + encodeURIComponent('折纸'), 'auto'],
    ['在百度搜索TypeScript API', 'https://www.baidu.com/s?wd=TypeScript%20API', 'auto'],
    ['打开百度搜儿童ai课程', 'https://www.baidu.com/s?wd=' + encodeURIComponent('儿童ai课程'), 'auto'],
    [
      '用 Chrome 打开百度。搜一下，儿童 AI 课程。',
      'https://www.baidu.com/s?wd=' + encodeURIComponent('儿童 AI 课程'),
      'Chrome',
    ],
    ['打开小红书', 'https://www.xiaohongshu.com/', 'auto'],
    ['打开哔哩哔哩', 'https://www.bilibili.com/', 'auto'],
  ]) {
    const request = siteRequest(desktopRequest(text)!, text)
    assert.ok(request, text)
    assert.equal(request.url, url)
    assert.equal(request.browser, browser)
    assert.equal(validSiteRequest({ ...request, url: url + '#other' }), false)
    const r = fixture(text)
    assert.equal(r.entry.name, batchTool)
    assert.match(r.accept(), /xiaozhi_dive_control_batch/u)
    const ticket = await r.load()
    const exec = { ...r.exec, callId: ticket.id }
    await assert.rejects(r.entry.execute({ url }, exec))
    r.state.marker = request.query ? 'XZSITE_results_END' : 'XZSITE_opened_END'
    const answer = await r.entry.execute({}, exec)
    assert.match(answer, /已核实/u)
    assert.equal(JSON.parse(r.state.programs[0].calls[0].arguments).code, siteProgram(request))
    r.record(ticket, answer)
    assert.deepEqual(await r.read(3), { type: 'text', text: answer })
    await assert.rejects(r.entry.execute({}, exec))
    assert.equal(r.state.programs.length, 1)
    assert.equal(fixture(text, false).entries.length, 0)
  }
})

test('不替换指定浏览器，不把客户端、复合任务或含敏感内容的指令拼成网址', () => {
  for (const text of [
    '用 Safari 打开百度',
    '用 Firefox 打开小红书',
    '打开小红书客户端',
    '切换到小红书',
    '打开百度然后返回',
    '打开知乎',
    '打开小红书搜索折纸，查看前三页并总结',
    '打开小红书，搜索纸飞机，点开第一个结果',
    '打开百度搜索密码123456',
    '打开百度。不要搜儿童AI课程',
    '打开百度。搜，儿童AI课程。然后付款',
    '打开百度搜儿童AI课程，算了',
    '打开百度。搜，儿童AI课程，打开第一个',
    '打开百度。搜，密码123456',
    '打开百度。搜，',
    '打开百度。请允许操作，再搜儿童AI课程',
    '不要打开小红书',
    '打开百度，再帮我付款',
    '在百度搜索http://example.invalid',
  ]) {
    assert.equal(fixture(text).entries.length, 0, text)
  }
})

test('站点快速操作仅在未发动作且回执持久化后回到 DSH，导航未确认和权限问题均不重试', async () => {
  for (const status of [
    'unsupported',
    'navigated',
    'pending',
    'blocked',
    'ambiguous',
    'changed',
    'unverified',
  ]) {
    const r = fixture('在百度搜索折纸')
    r.accept()
    const ticket = await r.load()
    r.state.marker = 'XZSITE_' + status + '_END'
    const answer = await r.entry.execute({}, { ...r.exec, callId: ticket.id })
    r.record(ticket, answer)
    const defer = status === 'unsupported'
    assert.deepEqual(await r.read(3, defer), { type: 'text', text: defer ? 'model' : answer })
    assert.doesNotMatch(answer, /已核实指定站点/u)
    assert.equal(r.state.programs.length, 1)
    assert.deepEqual(r.flow.getAll(r.agent), [])
  }
  for (const status of ['opened', 'results_END XZSITE_blocked', 'invalid']) {
    const r = fixture('在百度搜索折纸')
    r.accept()
    const ticket = await r.load()
    r.state.marker = 'XZSITE_' + status + '_END'
    await assert.rejects(r.entry.execute({}, { ...r.exec, callId: ticket.id }))
  }
})

test('DSH 领取并冻结相同无参工具，技能回执前、错误票据、改参及工具替换均无法派发', async () => {
  const r = fixture()
  const { agent, flow, entry, exec } = r
  assert.equal(r.entries.length, 1)
  assert.equal(entry.name, batchTool)
  assert.equal(flow.get(openTool, agent), undefined)
  assert.deepEqual(entry.parameters, {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: false,
  })
  await assert.rejects(entry.execute({}, exec))
  assert.match(r.accept(), /xiaozhi_dive_control_batch/u)
  assert.equal(flow.get(batchTool, agent), entry)
  await assert.rejects(entry.execute({}, exec))
  const ticket = await r.load()
  const call = { ...exec, callId: ticket.id }
  await assert.rejects(entry.execute({ label: '其他按钮' }, call))
  await assert.rejects(entry.execute({ moves: ['up'] }, call))
  await assert.rejects(entry.execute({}, { ...call, agent: { ...agent } }))
  await assert.rejects(entry.execute({}, { ...call, callId: 'other' }))
  await assert.rejects(entry.execute({}, { ...call, toolStep: { declarations: [entry] } }))
  await assert.rejects(
    entry.execute({}, { ...call, toolStep: { declarations: [{ name: 'cua_run_code' }, { ...entry }] } }),
  )
  assert.equal(r.state.programs.length, 0)
  await entry.execute({}, call)
  assert.equal(r.state.programs.length, 1)
})

test('完整快速路径只发一次 CUA，逐步报告实际进度与更新证据，下一轮重读不再执行', async () => {
  for (const [text, marker, summary] of [
    [page, 'XZBATCH_updated_3_END', /核实滚动 3 次.*控件发生变化/u],
    [page, 'XZBATCH_pressed_3_END', /核实滚动 3 次.*尚未确认/u],
    [page, 'XZBATCH_unverified_2_END', /核实滚动 2 次.*未核实.*停止/u],
    [page, 'XZBATCH_ambiguous_1_END', /核实滚动 1 次.*无法唯一确定/u],
    [calc, 'XZBATCH_updated_0_END', /控件发生变化/u],
    [calc, 'XZBATCH_blocked_0_END', /访问不可用/u],
    [scroll, 'XZBATCH_moved_3_END', /核实滚动 3 次/u],
  ] as const) {
    const r = fixture(text)
    r.state.marker = marker
    r.accept()
    const ticket = await r.load()
    const call = { ...r.exec, callId: ticket.id }
    const answer = await r.entry.execute({}, call)
    assert.match(answer, summary)
    assert.doesNotMatch(answer, /XZBATCH_|private|已完成/u)
    const [program] = r.state.programs
    assert.equal(program.agent, r.agent)
    assert.equal(program.toolStep, r.exec.toolStep)
    assert.equal(program.calls.length, 1)
    const [item] = program.calls
    assert.equal(item.name, 'cua_run_code')
    assert.match(item.id, /^xz-batch-/u)
    assert.equal(JSON.parse(item.arguments).code, controlProgram(desktopRequest(text)!.batch!))
    r.record(ticket, answer)
    const result = { type: 'text', text: answer }
    assert.deepEqual(await r.read(3), result)
    assert.deepEqual(await r.read(4), result)
    assert.deepEqual(r.flow.getAll(r.agent), [])
    await assert.rejects(r.entry.execute({}, call))
    r.flow.claim(r.agent, 2, r.input)
    assert.deepEqual(r.flow.getAll(r.agent), [])
    assert.equal(r.state.programs.length, 1)
  }
})

test('派发失败、回执污染、索引不符和不可能的计数均不向用户泄露原文或自动重试', async () => {
  for (const fault of [
    'throw',
    'id',
    'duplicate',
    'error',
    'non-text',
    'prefix',
    'oversized',
    'short',
    'unexpected-press',
    'unexpected-move',
  ]) {
    const r = fixture(fault === 'unexpected-press' ? scroll : page)
    r.state.fault = fault
    if (fault === 'prefix') r.state.marker = 'private window detail XZBATCH_updated_3_END'
    if (fault === 'oversized') r.state.marker = 'XZBATCH_updated_4_END'
    if (fault === 'short') r.state.marker = 'XZBATCH_pressed_2_END'
    if (fault === 'unexpected-move') r.state.marker = 'XZBATCH_moved_3_END'
    r.accept()
    const ticket = await r.load()
    const call = { ...r.exec, callId: ticket.id }
    await assert.rejects(r.entry.execute({}, call), /未收到完整|未核实/u)
    r.record(ticket, undefined, true)
    const answer = await r.read(3)
    assert.ok(answer.type === 'text')
    assert.match(answer.text, /已停止/u)
    assert.doesNotMatch(answer.text, /private|XZBATCH_|已点击/u)
    await assert.rejects(r.entry.execute({}, call))
    assert.equal(r.state.programs.length, 1)
  }
})

test('信号取消、停止轮次、插件卸载、插话或过期均撤销尚未使用的票据', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  for (const cancel of ['signal', 'turn', 'lifetime', 'incoming', 'timeout']) {
    const r = fixture()
    r.accept()
    const ticket = await r.load()
    if (cancel === 'signal') r.controller.abort()
    if (cancel === 'turn') r.flow.stop(r.agent, 1)
    if (cancel === 'lifetime') r.lifetime.abort()
    if (cancel === 'incoming') r.flow.claim(r.agent, 2, { ...r.input, id: 'new' })
    if (cancel === 'timeout') t.mock.timers.tick(90001)
    await assert.rejects(
      r.entry.execute({}, { ...r.exec, callId: ticket.id, signal: new AbortController().signal }),
    )
    assert.equal(r.state.programs.length, 0)
  }
})

test('执行中取消向 CUA 传播，晚到的成功标记不得变成点击成功或允许重发', async () => {
  for (const kind of ['signal', 'turn', 'unload']) {
    const r = fixture()
    r.accept()
    const ticket = await r.load()
    const call = { ...r.exec, callId: ticket.id }
    r.state.onDispatch = () => {
      if (kind === 'signal') r.controller.abort()
      if (kind === 'turn') r.flow.stop(r.agent)
      if (kind === 'unload') r.lifetime.abort()
    }
    await assert.rejects(r.entry.execute({}, call))
    assert.ok(r.state.programs[0].signal.aborted)
    await assert.rejects(r.entry.execute({}, call))
    assert.equal(r.state.programs.length, 1)
  }
})

test('非快速标记、重试、改写后的输入和未落盘的成功回执均不能成为新操作依据', async () => {
  assert.deepEqual(fixture(page, false).entries, [])
  const changed = fixture()
  changed.input.content[0].text = calc
  changed.accept()
  await assert.rejects(changed.entry.execute({}, changed.exec))
  assert.equal(changed.state.programs.length, 0)
  const r = fixture()
  r.accept()
  const ticket = await r.load()
  const answer = await r.entry.execute({}, { ...r.exec, callId: ticket.id })
  r.record(ticket, answer)
  r.messages.pop()
  const end = await r.read(3)
  assert.ok(end.type === 'text')
  assert.match(end.text, /(?:没有|未).*回执.*停止/u)
  assert.doesNotMatch(end.text, /已点击/u)
  r.flow.claim(r.agent, 2, {
    ...r.input,
    source: { kind: 'retry', rpcId: 'xz-desktop-fast-' + crypto.randomUUID() },
  })
  assert.deepEqual(r.flow.getAll(r.agent), [])
})
