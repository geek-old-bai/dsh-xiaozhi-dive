// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { OTA_CHANNEL } from '#core/official-contract.ts'
import { clientVersion, voiceRevision } from '#core/voice-contract.ts'
export * from '#core/voice-contract.ts'

// Keep host and panel on the same contract when a standalone client takes precedence.
export function compatibleClient(client: { revision: string; version: string }) {
  return (
    client.revision === voiceRevision &&
    ['0.6.8', '0.6.9', '0.6.10', '0.6.11', clientVersion].includes(client.version)
  )
}

// Keep the desktop RPC contract stable for panels already loaded by DSH.
export const MCP_PATH = OTA_CHANNEL + '/skydive-mcp'
export const MCP_TAG = 'skydive-mcp-v1'
