// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DesktopPlan, localStream, openTool, type LoopRequest } from '../src/dsh/desktop-plan.ts'
import { localOpenSupported } from '../src/dsh/desktop-open.ts'
import { desktopId } from '../src/dsh/desktop-request.ts'

const rules = { name: 'computer-use', provider: 'dsh-cua', content: 'rules' }
function record(id: string) {
  return {
    role: 'tool',
    toolCallId: id,
    source: { kind: 'tool', callId: id },
    isError: false,
    content: [{ type: 'text', text: 'rules' }],
  }
}
function run(app = false) {
  const input = {
    id: crypto.randomUUID(),
    rpcId: 'xz-desktop-fast-' + crypto.randomUUID(),
    text: app ? '打开计算器' : '在百度搜索折纸，查看前十二页并汇总',
  }
  const user = {
    role: 'user',
    id: input.id,
    source: { kind: 'user', rpcId: input.rpcId },
    content: [{ type: 'text', text: input.text }],
  }
  const control = new AbortController()
  const { signal } = control
  const plan = new DesktopPlan({ step: 1, signal }, input, app ? '已核实' : undefined)
  const messages: unknown[] = [user]
  const tools = ['skill', openTool, 'cua_run_code'].map((name) => ({ name }))
  const request = (patch: Partial<LoopRequest> = {}) =>
    Object.freeze({ messages: [...messages], tools, signal, ...patch })
  const decide = (patch: Partial<LoopRequest> = {}, loaded?: string) =>
    plan.decide(request(patch), true, true, loaded)
  function skill() {
    const first = decide()
    assert.ok(first && typeof first === 'object' && first.name === 'skill')
    return { name: first.name, callId: first.id, arguments: { name: 'computer-use' } }
  }
  function launch() {
    const call = skill()
    plan.receipt(call, { isError: false, value: rules }, false)
    messages.push(record(call.callId))
    plan.advance({ signal, step: 2 })
    const open = decide()
    assert.ok(open && typeof open === 'object' && open.name === openTool)
    return { name: open.name, callId: open.id, arguments: {} }
  }
  return { input, user, control, signal, plan, request, messages, tools, decide, skill, launch }
}

test('快速标签严格匹配，Mac 与 Windows 只支持各自可核验的系统应用', () => {
  for (const prefix of ['xz-desktop-', 'xz-desktop-fast-']) {
    const value = prefix + crypto.randomUUID()
    assert.ok(desktopId(value))
    for (const bad of [prefix, value + '.', value.slice(1), value.toUpperCase()]) assert.ok(!desktopId(bad))
  }
  const apps = ['calculator', 'textedit', 'notes', 'finder', 'paint', 'notepad'] as const
  for (const platform of ['win32', 'darwin', 'linux']) {
    const allowed = apps.filter((name) => localOpenSupported(name, platform))
    assert.deepEqual(
      allowed,
      platform === 'darwin'
        ? apps.slice(0, 4)
        : platform === 'win32'
          ? ['calculator', 'paint', 'notepad']
          : [],
    )
  }
})

test('模型辅助调用、未冻结请求、其他轮次与已取消信号均不可被本机计划接管', () => {
  const r = run(true)
  assert.equal(r.plan.decide({ ...r.request() }, true, true), undefined)
  assert.equal(r.decide({ purpose: 'summary' }), undefined)
  assert.equal(r.decide({ signal: new AbortController().signal }), undefined)
  assert.equal(r.decide({ signal: undefined }), undefined)
  r.skill()
  r.control.abort()
  assert.equal(r.decide(), undefined)
})

test('当前消息正文、来源、重试标记、RPC 和消息编号必须一致', () => {
  const { user } = run(true)
  for (const patch of [
    { id: 'other' },
    { source: { ...user.source, kind: 'retry' } },
    { source: { kind: 'user', rpcId: 'other' } },
    { content: [{ type: 'text', text: '改为画图' }] },
    { content: [...user.content, ...user.content] },
    { source: undefined },
  ]) {
    const r = run(true)
    assert.equal(r.decide({ messages: [r.user, { ...r.user, ...patch }] }), undefined)
  }
})
test('缺少所需工具或宿主不可用时把未执行请求交给原规划', () => {
  for (const key of ['skill', 'cua_run_code', openTool]) {
    const r = run(true)
    assert.equal(r.decide({ tools: r.tools.filter((t) => t.name !== key) }), undefined)
    assert.equal(r.decide(), undefined)
  }
  for (const live of [true, false]) {
    const r = run(true)
    assert.equal(r.plan.decide(r.request(), live, !live), undefined)
  }
})

test('跨页任务新会话先取得官方规则，仅把后续规划交给模型', async () => {
  const r = run()
  const call = r.skill()
  r.plan.receipt(call, { isError: false, value: rules }, false)
  assert.equal(r.plan.skillReceipt, call.callId)
  r.messages.push(record(call.callId))
  r.plan.advance({ signal: r.signal, step: 2 })
  assert.equal(r.decide(), undefined)
  r.plan.advance({ signal: r.signal, step: 3 })
  assert.equal(r.decide(), undefined)
  const frames = []
  for await (const frame of localStream({ name: 'skill', id: call.callId })) frames.push(frame)
  assert.deepEqual(
    frames.map((x) => x.type),
    ['block-start', 'tool-call-delta', 'block-end', 'finish'],
  )
  assert.deepEqual(frames[2].block, {
    type: 'tool-call',
    name: 'skill',
    id: call.callId,
    arguments: '{"name":"computer-use"}',
  })
})
test('会话只复用还有正文的匹配规则回执，裁剪或伪造后重新读取', () => {
  const id = 'trusted'
  const previous = record(id)
  const reused = run()
  reused.messages.unshift(previous)
  assert.equal(reused.decide({}, id), undefined)
  for (const invalid of [
    null,
    { ...previous, content: [] },
    { ...previous, content: [{ type: 'text', text: ' ' }] },
    { ...previous, source: { kind: 'other', callId: id } },
    { ...previous, isError: true },
    record('another'),
  ]) {
    const r = run()
    r.messages.unshift(invalid)
    const pick = r.decide({}, id)
    assert.ok(pick && typeof pick === 'object' && pick.name === 'skill')
  }
})

for (const fault of [
  'wrong provider',
  'empty body',
  'wrong id',
  'nested',
  'history lost',
  'history changed',
  'denied',
  'no hook',
  'late',
]) {
  test('规则回执异常不能启动应用 · ' + fault, () => {
    const r = run(true)
    const call = r.skill()
    const exec = {
      ...call,
      ...(fault === 'nested' ? { parent: {} } : {}),
      callId: fault === 'wrong id' ? 'other' : call.callId,
    }
    const value = {
      ...rules,
      provider: fault === 'wrong provider' ? 'third-party' : rules.provider,
      content: fault === 'empty body' ? '' : rules.content,
    }
    if (fault !== 'no hook') r.plan.receipt(exec, { isError: fault === 'denied', value }, false)
    if (fault !== 'history lost') r.messages.push(record(call.callId))
    if (fault === 'history changed') r.messages.push({ role: 'assistant' })
    r.plan.advance({ signal: r.signal, step: fault === 'late' ? 3 : 2 })
    assert.match(String(r.decide()), /未能确认/)
    assert.equal(r.plan.allowsOpen(call.callId), false)
  })
}
test('请求被重复构造不会再次调用工具或切换到模型重试', () => {
  for (const step of [1, 2]) {
    const r = run(true)
    const exec = step === 1 ? r.skill() : r.launch()
    const stop = r.decide()
    assert.match(String(stop), /已停止/)
    assert.equal(r.decide(), stop)
    assert.equal(r.plan.allowsOpen(exec.callId), false)
  }
})
test('应用操作拒绝、错序或不可核实时，重复取结果只返回停止提示', () => {
  for (const issue of ['denied', 'invisible', 'wrong-history', 'lost', 'skipped', 'ok']) {
    const r = run(true)
    const call = r.launch()
    assert.ok(r.plan.allowsOpen(call.callId))
    assert.ok(!r.plan.allowsOpen('other'))
    if (issue !== 'lost') r.plan.receipt(call, { isError: issue === 'denied' }, issue !== 'invisible')
    r.plan.receipt(call, { isError: true }, false)
    r.messages.push(record(issue === 'wrong-history' ? 'wrong' : call.callId))
    r.plan.advance({ step: issue === 'skipped' ? 4 : 3, signal: r.signal })
    const answer = r.decide()
    if (issue === 'ok') assert.equal(answer, '已核实')
    else assert.match(String(answer), /未能核实/)
    assert.equal(r.decide(), answer)
    assert.equal(r.plan.allowsOpen(call.callId), false)
  }
})
