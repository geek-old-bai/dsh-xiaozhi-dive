// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

export * from '#core/native.ts'
export type BrowserEvent = import('#core/native.ts').BrowserEvent | import('./mcp/contract.ts').ToolEvent
