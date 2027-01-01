// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { readFileSync, realpathSync, readdirSync } from 'node:fs'
import { client, manifest, resolveClient, url } from './source.ts'

const root = resolve(import.meta.dirname, '..')
const { source, dev } = resolveClient(root, process.argv[2])
// Verify what DSH actually resolves, independently of the compiler alias.
const bundle = dev ? join(root, '.local', 'development') : root
const spec = manifest(bundle).dependencies[client]
const runtime = realpathSync(join(bundle, 'node_modules', client))
if (dev) {
  assert.equal(spec, 'link:../../../dsh-xiaozhi-client')
  assert.equal(runtime, realpathSync(resolve(root, '../dsh-xiaozhi-client')))
} else {
  assert.equal(spec, 'git+' + url + '#' + source.slice(-40))
  assert.notEqual(runtime, resolve(root, '../dsh-xiaozhi-client'))
}
assert.equal(manifest(runtime).version, '0.6.9')
const pkg = manifest(bundle)
assert.equal(pkg.version, manifest(root).version)
assert.equal(pkg.license, 'MIT')
assert.equal(pkg.icon, './icon.svg')
assert.equal(pkg.repository.url, 'git+' + pkg.homepage + '.git')
assert.equal(pkg.homepage, 'https://github.com/geek-old-bai/dsh-xiaozhi-dive')
assert.equal(pkg.name, '@geek-old-bai/dsh-xiaozhi-dive')
assert.ok(pkg.files.includes('docs/assets/xiaozhi-dive-overview.svg'))
for (const file of pkg.files.filter((f: string) => f.startsWith('README'))) {
  const doc = readFileSync(join(root, file), 'utf8')
  assert.ok(doc.includes('XiaozhiDive') && doc.includes(pkg.name), file)
  assert.ok(doc.includes(pkg.homepage) && doc.includes('OpenAI'), file)
}
for (const item of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'icon.svg']) {
  assert.ok(pkg.files.includes(item), 'Missing distribution file: ' + item)
  assert.deepEqual(readFileSync(join(root, item)), readFileSync(join(bundle, item)))
}
// Some client modules are compiled into XiaozhiDive. A single license covers both
// only while their permission text and attribution still match.
const license = (dir: string) => readFileSync(join(dir, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').trim()
assert.equal(license(source), license(bundle), 'Review the bundled client attribution before release')
const pinnedRevision = manifest(root).dependencies[client].split('#')[1]
const notices = readFileSync(join(bundle, 'THIRD_PARTY_NOTICES.md'), 'utf8')
assert.ok(pinnedRevision && notices.includes(pinnedRevision), 'Check the client revision in the notices')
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
      if (/\.(ts|css)$/.test(file))
        assert.doesNotMatch(readFileSync(join(root, dir, file), 'utf8'), appOnly, file)
    }
  }
  for (const file of files.filter((item) => /\.(ts|css)$/.test(item))) {
    const header = readFileSync(join(root, dir, file), 'utf8').slice(0, 260)
    assert.ok(header.includes('SPDX-License-Identifier: MIT') && header.includes(pkg.homepage), file)
    assert.ok(header.includes('SPDX-FileCopyrightText: 2026 geek-old-bai'), file)
  }
}
const patch = readFileSync(join(bundle, 'cordis.patch.yml'), 'utf8')
assert.equal(patch.split(client).length, 2)
assert.ok(patch.includes('id: geek-old-bai-xiaozhi-dive'))
assert.equal(patch.split(pkg.name).length, 2)
assert.ok(patch.indexOf(client) < patch.indexOf(manifest(bundle).name))
for (const file of ['index.js', 'client.js']) {
  const built = readFileSync(join(bundle, 'dist', file), 'utf8')
  assert.match(built, /^\/\*! SPDX-License-Identifier: MIT\r?\n/)
  assert.ok(!appOnly.test(built), 'Unexpected application content in ' + file)
  assert.ok(built.slice(0, 460).includes(pkg.homepage))
  assert.ok(!built.includes(root) && !built.includes(source) && !built.includes('dsh-picnic/plugins/'))
}
console.log('Verified DSH bundle', spec)
const outfile = join(root, '.local', dev ? 'dev.test.mjs' : 'release.test.mjs')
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
  alias: { '#core': join(source, 'src'), '#ui': join(source, 'src/ui') },
  loader: { '.css': 'text' },
})
execFileSync(process.execPath, ['--test', outfile], { stdio: 'inherit' })
