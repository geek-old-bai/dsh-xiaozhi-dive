// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { build } from 'esbuild'
import {
  copyFileSync,
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { manifest } from './source.ts'

export const embeddedPath = '/api/dsh-xiaozhi-dive/client'
export const nativeHelpers = ['windows-speech.ps1', 'windows-call-state.ps1']

/** Both builds use a private copy. Never patch the sibling, the verified
 * checkout or the #core imports used by the independent client adapter. */
export function stageEmbedded(root: string, source: string) {
  const parent = join(root, '.local')
  mkdirSync(parent, { recursive: true })
  const dir = mkdtempSync(join(realpathSync(parent), 'embed-'))
  function clean() {
    if (realpathSync(dir) !== dir || lstatSync(dir).isSymbolicLink()) throw Error('Unexpected stage path')
    rmSync(dir, { recursive: true, maxRetries: 3 })
  }
  function adapt(file: string, marker: string, replacement: string) {
    const path = join(dir, file)
    const body = readFileSync(path, 'utf8')
    if (body.split(marker).length !== 2) throw Error('Review embedded client integration in ' + file)
    writeFileSync(path, body.replace(marker, replacement))
  }
  try {
    for (const folder of ['src', 'types', 'vendor', 'models']) {
      cpSync(join(source, folder), join(dir, folder), {
        recursive: true,
        filter(path) {
          const info = lstatSync(path)
          if (info.isSymbolicLink()) throw Error('Unexpected link in embedded source: ' + path)
          return folder !== 'models' || info.isDirectory() || /\.(txt|md)$/.test(path)
        },
      })
    }
    copyFileSync(join(source, 'package.json'), join(dir, 'package.json'))
    mkdirSync(join(dir, 'scripts'))
    const audio = 'scripts/voice-build.ts'
    copyFileSync(join(source, audio), join(dir, audio))
    // The pinned script verifies all browser bindings, WASM payloads and
    // upstream notices. Point its relative dependency path at this project.
    adapt(audio, "'../node_modules/'", "'../../../node_modules/'")
    adapt('src/official-contract.ts', "'/api/dsh-xiaozhi-client'", JSON.stringify(embeddedPath))
    // Only the chunk belongs to Dive's module id. Client version, OTA and
    // compatibility checks must still use the client manifest.
    adapt('src/audio/packed.ts', 'id: manifest.name,', 'id: ' + JSON.stringify(manifest(root).name) + ',')
    // Installed and updated with Dive. A permanently inactive update service
    // avoids both automatic checks and writes to the standalone preferences.
    adapt('src/service.ts', 'createUpdates(lifetime, openPlugins)', 'createUpdates(AbortSignal.abort())')
    adapt('src/ui/device.ts', '<button id="updatesTab"', '<button hidden id="updatesTab"')
    // Dive owns the single robot switch. Do not offer a second, ineffective
    // switch that would write the standalone client's preferences.
    const settings = 'src/ui/report-settings.ts'
    adapt(
      settings,
      '<label><span>显示悬浮机器人</span>',
      '<label hidden style="display:none"><span>显示悬浮机器人</span>',
    )
    adapt(settings, '>打开小智客户端</button>', '>小智设备设置</button>')
    return { source: dir, clean }
  } catch (error) {
    clean()
    throw error
  }
}

export async function buildEmbedded(dir: string) {
  const dist = join(dir, 'dist')
  mkdirSync(dist, { recursive: true })
  const { buildAcoustics, clientBanner } = (await import(
    pathToFileURL(join(dir, 'scripts/voice-build.ts')).href
  )) as { buildAcoustics(dir: string): Promise<Record<string, string>>; clientBanner: string }
  const options = {
    absWorkingDir: dir,
    bundle: true,
    charset: 'utf8' as const,
    legalComments: 'inline' as const,
    banner: { js: clientBanner },
  }
  const worklet = await build({
    ...options,
    entryPoints: [join(dir, 'src/audio/capture.worklet.ts')],
    platform: 'browser',
    target: 'es2022',
    format: 'iife',
    write: false,
  })
  await build({
    ...options,
    entryPoints: [join(dir, 'src/audio/native-inference.ts')],
    platform: 'node',
    target: 'node24',
    format: 'esm',
    packages: 'external',
    outdir: dist,
  })
  for (const file of nativeHelpers) copyFileSync(join(dir, 'src', file), join(dist, file))
  const fvad = join(dir, '../../node_modules/@echogarden/fvad-wasm')
  copyFileSync(join(fvad, 'LICENSE'), join(dist, 'LICENSE-WebRTC.txt'))
  const acoustics = await buildAcoustics(dir)
  if (
    JSON.parse(acoustics.__AUDIO_CHUNK__) !==
    'client.speech' + manifest(dir).version.replaceAll('.', '') + '.js'
  )
    throw Error('Unexpected speech worker filename')
  return {
    ...acoustics,
    __XIAOZHI_WORKLET__: JSON.stringify(worklet.outputFiles[0].text),
    __FVAD_WASM__: JSON.stringify(readFileSync(join(fvad, 'fvad.wasm')).toString('base64')),
  }
}
