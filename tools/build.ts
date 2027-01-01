// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { mkdirSync, readFileSync, writeFileSync, symlinkSync, realpathSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { build } from 'esbuild'
import ts from 'typescript'
import { client, manifest, resolveClient } from './source.ts'

const root = resolve(import.meta.dirname, '..')
const { source, dev } = resolveClient(root, process.argv[2])
const ui = join(source, 'src/ui')
const dest = dev ? join(root, '.local', 'development') : root
const modules = join(root, 'node_modules')
const legalFiles = ['LICENSE', 'THIRD_PARTY_NOTICES.md']
const banner = [
  '/*! SPDX-License-Identifier: MIT',
  ' * Copyright (c) 2026 geek-old-bai · https://github.com/geek-old-bai/dsh-xiaozhi-dive',
  ' * See LICENSE and THIRD_PARTY_NOTICES.md. */',
].join('\n')
for (const file of legalFiles) {
  if (!readFileSync(join(root, file), 'utf8').trim()) throw Error('Missing notice: ' + file)
}
const inputs = ts.sys.readDirectory(
  root,
  ['.ts'],
  [],
  ['src/**/*.ts', 'types/**/*.ts', 'tools/**/*.ts', 'tests/**/*.ts'],
)
const options: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2024,
  module: ts.ModuleKind.NodeNext,
  strict: true,
  noEmit: true,
  allowImportingTsExtensions: true,
  resolveJsonModule: true,
  skipLibCheck: true,
  verbatimModuleSyntax: true,
  erasableSyntaxOnly: true,
  types: ['node'],
  typeRoots: [join(modules, '@types')],
  paths: {
    '#client-ui': [join(source, 'types/ui.d.ts')],
    '#ui/*': [join(ui, '*')],
    '#core/*': [join(source, 'src/*')],
    react: [join(modules, '@types/react/index.d.ts')],
    ws: [join(modules, '@types/ws/index.d.ts')],
    '@foxglove/wasm-bz2': [join(modules, '@foxglove/wasm-bz2/dist/index.d.ts')],
  },
}
const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram(inputs, options))
if (diagnostics.length) {
  console.error(
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (f) => f,
      getCurrentDirectory: () => root,
      getNewLine: () => '\n',
    }),
  )
  process.exit(1)
}
for (const browser of [false, true]) {
  const name = browser ? 'client' : 'index'
  await build({
    entryPoints: [join(root, 'src', name + '.ts')],
    outfile: join(dest, 'dist', name + '.js'),
    platform: browser ? 'browser' : 'node',
    format: browser ? 'iife' : 'esm',
    bundle: true,
    loader: { '.css': 'text' },
    alias: { '#ui': ui, '#core': join(source, 'src') },
    target: browser ? 'chrome120' : 'node24',
    minify: true,
    charset: 'utf8',
    banner: { js: banner },
  })
}
if (dev) {
  const pkg = manifest(root)
  delete pkg.scripts
  delete pkg.devDependencies
  delete pkg.xiaozhiClientSource
  pkg.dependencies = { [client]: 'link:../../../dsh-xiaozhi-client' }
  const link = join(dest, 'node_modules', client)
  mkdirSync(dirname(link), { recursive: true })
  if (!existsSync(link)) symlinkSync(source, link, 'junction')
  if (realpathSync(link) !== realpathSync(source)) throw Error('Wrong dev link')
  writeFileSync(join(dest, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  // Only the isolated development bundle owns both rows. In production DSH
  // loads the standalone client, so Dive must not register it a second time.
  const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  const clientPatch = readFileSync(join(source, 'cordis.patch.yml'), 'utf8')
  writeFileSync(join(dest, 'cordis.patch.yml'), clientPatch.trimEnd() + '\n' + patch)
  for (const f of ['icon.svg', ...legalFiles]) {
    mkdirSync(dirname(join(dest, f)), { recursive: true })
    writeFileSync(join(dest, f), readFileSync(join(root, f)))
  }
}
console.log(dev ? 'Development' : 'Release', source, '->', dest)
