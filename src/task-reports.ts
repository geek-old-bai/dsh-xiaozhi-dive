// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import type { ReportMode as Mode, TaskReportsUI as Reports } from '#client-ui'
import { readSetting } from './settings-storage.ts'

type Policy = { enabled: boolean; mode: Mode; release?: () => void }
const policies = new WeakMap<Reports, Policy>()
export function reportsOf(core: unknown) {
  return (core as { taskReports?: Reports } | undefined)?.taskReports
}
const key = 'dsh-xiaozhi-dive.receipts.v1'
function savedProvider(): Mode {
  try {
    const mode = readSetting(localStorage, key)
    if (mode === 'custom' || mode === 'off') return mode
    if (!mode && readSetting(localStorage, 'dsh-xiaozhi-dive.progress.v1') === 'off') return 'off'
  } catch {}
  return 'client'
}

// The client owns its persistent preferences. XiaozhiDive may mute them for its
// lifetime, but releasing the mute must never opt the user back in.
function apply(api: Reports, policy: Policy) {
  const mode = policy.enabled ? policy.mode : 'off'
  const release = policy.release
  policy.release = mode === 'client' ? undefined : api.use(mode)
  release?.()
}

export function reportsMuted(core: unknown) {
  const api = reportsOf(core)
  return !!api && policies.get(api)?.enabled === false
}

// Only an explicit project choice can enable the legacy synthetic prompt.
// A failed client negotiation or another plugin's custom provider cannot.
export function customReports(core: unknown) {
  const api = reportsOf(core)
  const policy = api && policies.get(api)
  return !!api && !!policy?.enabled && policy.mode === 'custom' && api.mode() === 'custom'
}

export function chooseReports(core: unknown, mode: Mode) {
  const api = reportsOf(core)
  const policy = api && policies.get(api)
  if (!api || !policy?.enabled) return false
  try {
    localStorage.setItem(key, mode)
  } catch {
    return false
  }
  policy.mode = mode
  apply(api, policy)
  return true
}

export function installReports(core: unknown, enabled = true) {
  const api = reportsOf(core)
  if (!api) return () => {}
  const previous = policies.get(api)
  const policy = { enabled, mode: savedProvider(), release: previous?.release }
  policies.set(api, policy)
  apply(api, policy)
  return () => {
    if (policies.get(api) !== policy) return
    policies.delete(api)
    policy.release?.()
  }
}
