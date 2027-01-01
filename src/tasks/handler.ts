// SPDX-FileCopyrightText: 2026 geek-old-bai
// SPDX-License-Identifier: MIT
// https://github.com/geek-old-bai/dsh-xiaozhi-dive

import { voiceRevision, clientVersion, isRecord } from './voice-contract.ts'
export type VoiceHandler = (request: Request) => Promise<Response>
const noCache = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
const reject = (status: number) => new Response(null, { status, headers: noCache })

/** Only exact, authenticated DSH Fetch routes are registered. Reject form posts and cross-origin clients. */
export function voiceHandler(
  tag: string,
  maxBytes: number,
  run: (input: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>,
  lifetime?: AbortSignal,
): VoiceHandler {
  return async (request) => {
    const { headers, signal } = request
    const site = headers.get('sec-fetch-site')
    if (
      request.method !== 'POST' ||
      headers.get('x-xiaozhi-voice') !== tag ||
      (site !== null && site !== 'same-origin') ||
      new URL(request.url).search ||
      signal.aborted
    )
      return reject(403)
    if (headers.get('content-type') !== 'application/json') return reject(415)
    if (Number(headers.get('content-length')) > maxBytes) return reject(413)
    let msg: unknown
    try {
      const bytes = await request.arrayBuffer()
      if (bytes.byteLength > maxBytes) return reject(413)
      msg = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
      return reject(400)
    }
    if (!isRecord(msg) || typeof msg.op !== 'string' || signal.aborted) return reject(400)
    // Report route availability without starting SAPI, creating an identity or making a connection.
    if (msg.op === 'probe') {
      if (Object.keys(msg).length !== 1 || lifetime?.aborted) return reject(400)
      return Response.json(
        { ok: true, channel: tag, revision: voiceRevision, version: clientVersion },
        { headers: noCache },
      )
    }
    try {
      const result = await run(msg, signal)
      if (signal.aborted) return reject(408)
      return result === undefined ? reject(400) : Response.json(result, { headers: noCache })
    } catch {
      return reject(503)
    }
  }
}
