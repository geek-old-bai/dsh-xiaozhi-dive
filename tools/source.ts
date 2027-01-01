// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const client = '@geek-old-bai/dsh-xiaozhi-client'
export const url = 'https://github.com/geek-old-bai/dsh-xiaozhi-client.git'
export const manifest = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))

export function resolveClient(root: string, mode: string) {
  const dev = mode === '--dev'
  if (!dev && mode !== '--release') throw Error('Specify --dev or --release')
  let source = resolve(root, '../dsh-xiaozhi-client')
  if (!dev) {
    // Only use the pinned source for compile-time imports. The actual client
    // runs as a top-level DSH plugin, never as a transitive Git dependency.
    const spec = manifest(root).xiaozhiClientSource
    const commit = spec.split('#')[1]
    if (!/^[0-9a-f]{40}$/.test(commit) || spec !== 'git+' + url + '#' + commit)
      throw Error('Release requires a pinned GitHub client')
    source = join(root, '.cache', commit)
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'http.sslVerify=true', '-C', source, ...args], { encoding: 'utf8' }).trim()
    if (!existsSync(join(source, '.git'))) {
      mkdirSync(source, { recursive: true })
      git('init', '-q')
      git('remote', 'add', 'origin', url)
    }
    if (git('config', '--get', 'remote.origin.url') !== url) throw Error('Unexpected Git remote')
    if (!existsSync(join(source, 'package.json'))) {
      git('fetch', '--depth=1', 'origin', commit)
      git('checkout', '--detach', 'FETCH_HEAD')
    }
    if (git('rev-parse', 'HEAD') !== commit || git('status', '--porcelain', '--ignored'))
      throw Error('Client cache is not a clean checkout of ' + commit)
  }
  const pkg = manifest(source)
  const expected = '0.6.9'
  if (
    pkg.name !== client ||
    pkg.version !== expected ||
    !existsSync(join(source, 'src/service.ts')) ||
    (dev && (!existsSync(join(source, 'dist/client.js')) || !existsSync(join(source, 'dist/index.js'))))
  )
    throw Error('Expected a built ' + client + ' ' + expected + ' in ' + source)
  return { source, dev }
}
