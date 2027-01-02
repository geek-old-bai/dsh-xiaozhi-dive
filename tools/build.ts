// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { build } from 'esbuild'
import ts from 'typescript'
import { manifest, resolveClient } from './source.ts'
import { buildEmbedded, stageEmbedded } from './embedded.ts'

const root = resolve(import.meta.dirname, '..')
const { source, dev } = resolveClient(root, process.argv[2])
const ui = join(source, 'src/ui')
const dest = dev ? join(root, '.local', 'development') : root
const modules = join(root, 'node_modules')
const legalFiles = ['LICENSE', 'THIRD_PARTY_NOTICES.md']
const banner = [
  '/*! SPDX-License-Identifier: MIT',
  ' * Copyright (c) 2026 geek-old-bai · https://github.com/geek-old-bai/dsh-xiaozhi-dive',
  ' * Includes dsh-xiaozhi-client · https://github.com/geek-old-bai/dsh-xiaozhi-client',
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
// DevicePort has private fields. Type-check the two client installations
// independently, keeping one class identity per TypeScript program.
function checkTypes(client: string) {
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
      '#client-ui': [join(client, 'types/ui.d.ts')],
      '#ui/*': [join(client, 'src/ui/*')],
      '#core/*': [join(client, 'src/*')],
      '#embedded/*': [join(client, 'src/*')],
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
    throw Error('Dive type check failed')
  }
}
checkTypes(source)
const stage = stageEmbedded(root, source)
try {
  checkTypes(stage.source)
  const define = await buildEmbedded(stage.source)
  for (const browser of [false, true]) {
    const name = browser ? 'client' : 'index'
    await build({
      entryPoints: [join(root, 'src', name + '.ts')],
      outfile: join(stage.source, 'dist', name + '.js'),
      platform: browser ? 'browser' : 'node',
      format: browser ? 'iife' : 'esm',
      bundle: true,
      packages: browser ? 'bundle' : 'external',
      loader: { '.css': 'text' },
      alias: { '#ui': ui, '#core': join(source, 'src'), '#embedded': join(stage.source, 'src') },
      define,
      target: browser ? 'chrome120' : 'node24',
      minify: true,
      charset: 'utf8',
      legalComments: 'inline',
      banner: { js: banner },
    })
  }
  for (const file of legalFiles)
    cpSync(join(source, file), join(stage.source, 'dist/licenses/client-' + file))
  cpSync(join(stage.source, 'dist'), join(dest, 'dist'), { recursive: true })
} finally {
  stage.clean()
}
for (const file of ['robot-windows.ps1', 'robot-macos.swift']) {
  const content = readFileSync(join(root, 'src', 'desktop', file), 'utf8').replace(/^\uFEFF/u, '')
  if (!content.includes('SPDX-License-Identifier: MIT')) throw Error('Missing helper license')
  writeFileSync(join(dest, 'dist', file), (file.endsWith('.ps1') ? '\uFEFF' : '') + content)
}
if (dev) {
  const pkg = manifest(root)
  delete pkg.scripts
  delete pkg.devDependencies
  delete pkg.xiaozhiClientSource
  writeFileSync(join(dest, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  // Development follows exactly the same one-plugin installation as release.
  for (const f of pkg.files.filter((item: string) => !item.startsWith('dist/'))) {
    mkdirSync(dirname(join(dest, f)), { recursive: true })
    writeFileSync(join(dest, f), readFileSync(join(root, f)))
  }
}
console.log(dev ? 'Development' : 'Release', source, '->', dest)
