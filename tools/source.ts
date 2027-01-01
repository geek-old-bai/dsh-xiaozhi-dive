// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

export const client = '@geek-old-bai/dsh-xiaozhi-client'
export const url = 'https://github.com/geek-old-bai/dsh-xiaozhi-client.git'
export const manifest = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))

export function resolveClient(root: string, mode: string) {
  const dev = mode === '--dev'
  if (!dev && mode !== '--release') throw Error('Specify --dev or --release')
  let source = resolve(root, '../dsh-xiaozhi-client')
  if (!dev) {
    const spec = manifest(root).dependencies[client]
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
    const installed = join(root, 'node_modules', client)
    const lock = readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')
    if (
      !lock.includes('specifier: ' + spec) ||
      !realpathSync(installed).startsWith(join(realpathSync(root), 'node_modules') + sep)
    )
      throw Error('Install the pinned dependency with pnpm')
    // The Git tree deliberately excludes dist. pnpm runs the pinned package's
    // prepare before installation. Check its published API against the checkout.
    for (const file of ['types/ui.d.ts', 'types/mcp.d.ts', 'cordis.patch.yml']) {
      const normalize = (dir: string) => readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n')
      if (normalize(installed) !== normalize(source)) throw Error('Client dependency mismatch: ' + file)
    }
    const bundled = manifest(installed)
    if (
      bundled.name !== client ||
      bundled.version !== manifest(source).version ||
      !lock.includes('tar.gz/' + commit)
    )
      throw Error('Installed client is not the pinned dependency')
    const speech = 'dist/client.speech' + bundled.version.replaceAll('.', '') + '.js'
    for (const file of ['dist/index.js', 'dist/client.js', speech]) {
      if (!existsSync(join(installed, file)))
        throw Error('Missing client build. Enable pinned prepare: ' + file)
    }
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
