// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { readFileSync, realpathSync, readdirSync } from 'node:fs'
import { client, manifest, resolveClient, url } from './source.ts'
import { buildEmbedded, embeddedPath, nativeHelpers, stageEmbedded } from './embedded.ts'

const root = resolve(import.meta.dirname, '..')
const { source, dev } = resolveClient(root, process.argv[2])
// Verify what DSH actually resolves, independently of the compiler alias.
const bundle = dev ? join(root, '.local', 'development') : root
const pkg = manifest(bundle)
const spec = dev ? source : pkg.xiaozhiClientSource
for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
  const deps = pkg[field] ?? {}
  assert.ok(!(client in deps), 'No Git dependency or auto-installed peer in either bundle')
  for (const version of Object.values(deps)) {
    assert.doesNotMatch(String(version), /^(?:git|https?:|file:|link:|github:)/i)
  }
}
assert.deepEqual(pkg.dependencies, manifest(source).dependencies)
assert.deepEqual(pkg.exports['./api'], { types: './types/api.d.ts' })
for (const item of ['types/api.d.ts', 'docs/developers.md']) {
  assert.ok(pkg.files.includes(item))
  assert.ok(readFileSync(join(bundle, item)).length)
}
if (dev) {
  assert.equal(realpathSync(source), realpathSync(resolve(root, '../dsh-xiaozhi-client')))
} else {
  assert.equal(spec, 'git+' + url + '#' + source.slice(-40))
  assert.equal(pkg.scripts.prepare, 'node tools/build.ts --release')
  assert.equal(pkg.scripts.prepare, pkg.scripts.build)
  assert.ok(pkg.devDependencies.esbuild && pkg.devDependencies.typescript)
  assert.ok(!readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8').includes(client))
  assert.equal(pkg.main, './dist/index.js')
  for (const entry of [pkg.main, pkg.exports['./client']]) {
    assert.ok(pkg.files.includes(entry.slice(2)))
  }
}
assert.equal(manifest(source).version, '0.6.11')
assert.equal(pkg.version, manifest(root).version)
assert.equal(pkg.license, 'MIT')
assert.equal(pkg.icon, './icon.svg')
assert.equal(pkg.repository.url, 'git+' + pkg.homepage + '.git')
assert.equal(pkg.homepage, 'https://github.com/geek-old-bai/dsh-xiaozhi-dive')
assert.equal(pkg.name, '@geek-old-bai/dsh-xiaozhi-dive')
assert.ok(pkg.files.includes('docs/assets/xiaozhi-dive-overview.svg'))
for (const helper of ['robot-windows.ps1', 'robot-macos.swift']) {
  assert.ok(pkg.files.includes('dist/' + helper), 'Missing native robot in Git package')
  const script = readFileSync(join(root, 'src', 'desktop', helper), 'utf8').replace(/^\uFEFF/u, '')
  const packaged = readFileSync(join(bundle, 'dist', helper), 'utf8')
  assert.equal(packaged, (helper.endsWith('.ps1') ? '\uFEFF' : '') + script)
}
for (const file of pkg.files.filter((f: string) => f.startsWith('README'))) {
  const doc = readFileSync(join(root, file), 'utf8')
  assert.ok(doc.includes('XiaozhiDive') && doc.includes(pkg.name), file)
  assert.ok(doc.includes(`[${pkg.author}](https://github.com/${pkg.author})`), file)
  assert.ok(doc.includes(pkg.version) && doc.includes(pkg.homepage + '.git'), file)
  assert.ok(doc.includes(manifest(root).xiaozhiClientSource.slice(4)), file)
}
for (const item of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'icon.svg']) {
  assert.ok(pkg.files.includes(item), 'Missing distribution file: ' + item)
  assert.deepEqual(readFileSync(join(root, item)), readFileSync(join(bundle, item)))
}
// Keep both original notices and the complete set of browser runtime licenses.
const license = (dir: string) => readFileSync(join(dir, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').trim()
assert.equal(license(source), license(bundle), 'Review the bundled client attribution before release')
const pinnedRevision = manifest(root).xiaozhiClientSource.split('#')[1]
const notices = readFileSync(join(bundle, 'THIRD_PARTY_NOTICES.md'), 'utf8')
assert.ok(pinnedRevision && notices.includes(pinnedRevision), 'Check the client revision in the notices')
const dist = join(bundle, 'dist')
const chunk = 'client.speech' + manifest(source).version.replaceAll('.', '') + '.js'
for (const f of ['native-inference.js', chunk, 'LICENSE-WebRTC.txt', ...nativeHelpers]) {
  assert.ok(pkg.files.includes('dist/' + f))
  assert.ok(readFileSync(join(dist, f)).length)
}
assert.ok(pkg.files.includes('dist/licenses'))
for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md'])
  assert.deepEqual(readFileSync(join(source, file)), readFileSync(join(dist, 'licenses/client-' + file)))
for (const file of nativeHelpers)
  assert.deepEqual(readFileSync(join(source, 'src', file)), readFileSync(join(dist, file)))
// The package loader keys chunks by owner. Inspect the inert packed data
// registration without starting any audio worker or accessing a device.
const registrations: { id: string; chunk: string; factory(): { data: string } }[] = []
runInNewContext(readFileSync(join(dist, chunk), 'utf8'), {
  window: {
    __ModuleLoader__: { load: (value: (typeof registrations)[number]) => registrations.push(value) },
  },
})
assert.equal(registrations.length, 1)
assert.equal(registrations[0].id, pkg.name)
assert.equal(registrations[0].chunk, chunk)
const digest = createHash('sha256')
  .update(Buffer.from(registrations[0].factory().data, 'base64'))
  .digest('hex')
const panel = readFileSync(join(dist, 'client.js'), 'utf8')
assert.ok(panel.includes(digest) && panel.includes(chunk), 'Client and speech worker must match')
// Check both the source tree and each shipped bundle. A dormant feature can
// still pull its content catalog into the build through a transitive import.
const appOnly =
  /\bkids_[a-z_]+|sketchSkillPrompt|knowledgeSkillPrompt|experimentSkillPrompt|quickdraw|picnic-step|picnic:open-|\/current-step\b|\/board-vision\b/i
const contentPath =
  /^(?:shared|guide|skills?|datasets?|tasks\/guide)\/|(?:^|\/)SKILL\.md$|^dsh\/(?:agent-prompt|step-host|step-client|art-host|art-contract)\.ts$/i
for (const dir of ['src', 'tests', 'tools', 'types']) {
  const files = readdirSync(join(root, dir), { encoding: 'utf8', recursive: dir !== 'tools' })
  if (dir === 'src') {
    for (const file of files) {
      assert.doesNotMatch(file.replaceAll('\\', '/'), contentPath)
      if (/\.(ts|css|swift|ps1)$/.test(file))
        assert.doesNotMatch(readFileSync(join(root, dir, file), 'utf8'), appOnly, file)
    }
  }
  for (const file of files.filter((item) => /\.(ts|css|swift|ps1)$/.test(item))) {
    const header = readFileSync(join(root, dir, file), 'utf8').slice(0, 260)
    assert.ok(header.includes('SPDX-License-Identifier: MIT') && header.includes(pkg.homepage), file)
    assert.ok(header.includes('SPDX-FileCopyrightText: 2026 geek-old-bai'), file)
  }
}
const patch = readFileSync(join(bundle, 'cordis.patch.yml'), 'utf8')
assert.ok(!patch.includes(client) && !patch.includes('geek-old-bai-xiaozhi-client'))
assert.ok(patch.includes('id: geek-old-bai-xiaozhi-dive'))
assert.equal(patch.split(pkg.name).length, 2)
for (const file of ['index.js', 'client.js']) {
  const built = readFileSync(join(bundle, 'dist', file), 'utf8')
  assert.match(built, /^\/\*! SPDX-License-Identifier: MIT\r?\n/)
  assert.ok(!appOnly.test(built), 'Unexpected application content in ' + file)
  assert.ok(built.slice(0, 460).includes(pkg.homepage))
  assert.ok(built.includes(embeddedPath) && built.includes('/api/dsh-xiaozhi-client'))
  assert.doesNotMatch(built, /__(?:AUDIO_(?:CHUNK|DIGEST)|XIAOZHI_WORKLET|FVAD_WASM)__/)
  assert.ok(!built.includes(root) && !built.includes(source) && !built.includes('dsh-picnic/plugins/'))
}
console.log('Verified DSH bundle', spec)
if (process.argv.includes('--bundle-only')) process.exit(0)
const outfile = join(root, '.local', dev ? 'dev.test.mjs' : 'release.test.mjs')
const stage = stageEmbedded(root, source)
try {
  const define = await buildEmbedded(stage.source)
  await build({
    stdin: {
      contents: readdirSync(join(root, 'tests'))
        .filter((file) => file.endsWith('.test.ts'))
        .sort()
        .map((file) => 'import ' + JSON.stringify('./tests/' + file))
        .join('\n'),
      resolveDir: root,
    },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    alias: {
      '#core': join(source, 'src'),
      '#ui': join(source, 'src/ui'),
      '#embedded': join(stage.source, 'src'),
    },
    define,
    external: Object.keys(pkg.dependencies),
    loader: { '.css': 'text' },
  })
} finally {
  stage.clean()
}
execFileSync(process.execPath, ['--test', outfile], { stdio: 'inherit' })
