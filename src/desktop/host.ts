// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { voiceHandler } from '../tasks/handler.ts'
import { isPet, petTag, type Pet, type Command } from './protocol.ts'

type Helper = { paint(pet: Pet): void; close(): void }
type Launch = (event: (s: string) => void, lost: () => void) => Helper | undefined
const launch: Launch = (event, lost) => {
  if (!process.versions.electron || process.env.ELECTRON_RUN_AS_NODE !== '1') return
  let program: string, args: string[]
  if (process.platform === 'win32') {
    program = join(
      process.env.SystemRoot || 'C:/Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    )
    args = [
      '-NoProfile',
      '-NonInteractive',
      '-STA',
      '-File',
      fileURLToPath(new URL('./robot-windows.ps1', import.meta.url)),
    ]
  } else if (process.platform === 'darwin') {
    // Do not start macOS's interactive developer tools installer.
    try {
      execFileSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore', timeout: 1500 })
    } catch {
      return
    }
    program = '/usr/bin/xcrun'
    args = ['swift', fileURLToPath(new URL('./robot-macos.swift', import.meta.url))]
  } else return
  const proc = spawn(program, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  proc.once('error', lost)
  proc.once('exit', lost)
  proc.stdin.once('error', lost)
  proc.stdout.once('error', lost)
  const lines = createInterface({ input: proc.stdout, crlfDelay: Infinity })
  lines.on('line', event)
  return {
    paint(pet) {
      if (!proc.stdin.destroyed) proc.stdin.write(JSON.stringify(pet) + '\n')
    },
    close() {
      lines.close()
      proc.stdin.end()
      const timer = setTimeout(() => {
        if (proc.exitCode === null) proc.kill()
      }, 1200)
      timer.unref()
      proc.once('exit', () => clearTimeout(timer))
    },
  }
}

// A single renderer holds a renewable lease. An old window cannot consume
// another window's click, nor can any renderer submit an action via HTTP.
export function robotHandler(life: AbortSignal, start: Launch = launch) {
  type Owner = {
    key: string
    helper?: Helper
    ready: boolean
    timer?: NodeJS.Timeout
    wait?: () => void
    event?: Command
    rev: number
  }
  let owner: Owner | undefined
  function close(slot: Owner) {
    if (slot !== owner) return
    owner = undefined
    clearTimeout(slot.timer)
    slot.wait?.()
    slot.helper?.close()
  }
  life.addEventListener(
    'abort',
    () => {
      if (owner) close(owner)
    },
    { once: true },
  )
  const renew = (slot: Owner) => {
    clearTimeout(slot.timer)
    slot.timer = setTimeout(() => close(slot), 20000)
    slot.timer.unref()
  }
  return voiceHandler(
    petTag,
    1200,
    async (input, signal) => {
      const { op, key, pet, rev } = input
      if (
        life.aborted ||
        typeof key !== 'string' ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(key)
      )
        return
      if (
        op === 'paint' &&
        Object.keys(input).length === 4 &&
        isPet(pet) &&
        typeof rev === 'number' &&
        Number.isSafeInteger(rev) &&
        rev > 0
      ) {
        if (!owner) {
          const slot: Owner = { key, ready: false, rev: 0 }
          owner = slot
          try {
            slot.helper = start(
              (line) => {
                if (owner !== slot) return
                if (line === 'ready') slot.ready = true
                else if (slot.ready && (line === 'primary' || line === 'hangup' || line === 'hide')) {
                  if (!slot.event || line === 'hangup' || (slot.event === 'primary' && line === 'hide'))
                    slot.event = line
                } else return
                slot.wait?.()
              },
              () => close(slot),
            )
          } catch {
            close(slot)
            return { ok: false }
          }
          if (!slot.helper || owner !== slot) {
            close(slot)
            return { ok: false }
          }
        }
        if (key !== owner.key || rev <= owner.rev) return { ok: false }
        renew(owner)
        owner.rev = rev
        if (owner.event === 'primary') owner.event = undefined
        owner.helper?.paint(pet)
        return { ok: true, ready: owner.ready }
      }
      const slot = owner
      if (!slot || slot.key !== key || Object.keys(input).length !== 2) return { ok: false }
      if (op === 'leave') {
        close(slot)
        return { ok: true }
      }
      if (op !== 'next' || slot.wait) return
      renew(slot)
      if (!slot.event)
        await new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(timer)
            signal.removeEventListener('abort', finish)
            slot.wait = undefined
            resolve()
          }
          const timer = setTimeout(finish, 3500)
          slot.wait = finish
          signal.addEventListener('abort', finish, { once: true })
        })
      if (owner !== slot || signal.aborted) return { ok: false }
      const event = slot.event
      slot.event = undefined
      return { ok: true, ready: slot.ready, event, rev: slot.rev }
    },
    life,
  )
}
