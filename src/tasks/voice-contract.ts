// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { OTA_CHANNEL } from '#core/official-contract.ts'
export * from '#core/voice-contract.ts'
// Keep the desktop RPC contract stable for panels already loaded by DSH.
export const MCP_PATH = OTA_CHANNEL + '/skydive-mcp'
export const MCP_TAG = 'skydive-mcp-v1'
