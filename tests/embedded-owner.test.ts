// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import test from 'node:test'
import assert from 'node:assert/strict'
import { VoiceGate } from '#embedded/audio/gate.ts'
import { defaults } from '#embedded/audio/settings.ts'
import { createOwnerGate } from '#embedded/audio/voiceprint-gate.ts'
import { normalizeEmbedding } from '#embedded/audio/voiceprint.ts'

// Exercise the copy that actually ships when no standalone client is installed.
test('内置客户端不会把播放预留帧或背景噪声算入插话的声纹时长', async () => {
  const unit = (x: number) => normalizeEmbedding(Float32Array.of(x, Math.sqrt(1 - x * x), 0, 0))
  for (const score of [0.55, 0.85]) {
    const events: string[] = []
    const filter = createOwnerGate(
      {
        preserveBargeIn: true,
        endFrames: 34,
        start: () => events.push('start'),
        utterance: () => events.push('speech'),
        filtered: () => events.push('filtered'),
        noise() {},
        lost: () => assert.fail('unexpected device loss'),
      },
      () => async () => unit(score),
      { name: 'owner', id: 'owner', updatedAt: 1, embeddings: [unit(1)] },
      0.5,
    )
    const gate = new VoiceGate({ ...defaults, wake: 'off', voiceprint: 'owner' }, filter.hooks, async () => 0)
    try {
      gate.setEngaged(true)
      for (let i = 0; i < 84; i++) {
        const voice = i >= 32 && i < 50
        gate.write(new Int16Array(320).fill(voice ? 950 : 120), {
          voice,
          early: voice,
          render: true,
          keyword: false,
        })
      }
      await Promise.resolve()
      assert.deepEqual(events, score < 0.6 ? ['filtered'] : ['start', 'speech'])
    } finally {
      gate.close()
    }
  }
})
