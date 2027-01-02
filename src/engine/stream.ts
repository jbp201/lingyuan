import type { HttpReply } from './contracts'
import { EngineError, check, interruptible, object, type JsonObject } from './common'

export interface Frame {
  event: string
  data: JsonObject
}
const limit = 32_000_000

function decode(value: string, event: string): Frame {
  if (value.trim() === '[DONE]') return { event: 'done', data: {} }
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    return { event, data: object(parsed) }
  } catch {
    throw new EngineError('响应内容不完整或格式异常，已停止并保留收到的内容。', 'invalid_stream')
  }
}

async function* chunks(body: HttpReply['body'], signal: AbortSignal): AsyncGenerator<string> {
  if (typeof body === 'string') {
    yield body
    return
  }
  const stream = body[Symbol.asyncIterator]()
  let finished = false
  try {
    while (!finished) {
      check(signal)
      const part = await interruptible(stream.next(), signal)
      if (part.done) finished = true
      else yield part.value
    }
  } finally {
    if (!finished) void stream.return?.().catch(() => undefined)
  }
}

/** Read either SSE or a complete JSON reply. Split CR/LF pairs and UTF-8 boundaries are normal
 * on the native mobile bridge. The bridge decodes bytes with a streaming TextDecoder. */
export async function* frames(
  body: HttpReply['body'],
  signal: AbortSignal,
  pulse: () => void,
  streamSize = limit,
): AsyncGenerator<Frame> {
  let pending = ''
  let plain = ''
  let event = ''
  let values: string[] = []
  let total = 0
  let sse = false
  let start = true
  const dispatch = (): Frame | undefined => {
    const raw = values.join('\n').trim()
    const type = event
    values = []
    event = ''
    if (!raw || raw === '[KEEPALIVE]') return undefined
    return decode(raw, type)
  }
  function line(raw: string): Frame | undefined {
    if (!sse && (plain || raw.trimStart().startsWith('{'))) {
      plain += raw + '\n'
      return
    }
    if (!raw.trim()) return dispatch()
    if (raw.startsWith(':') || raw.startsWith('id:') || raw.startsWith('retry:')) return
    const colon = raw.indexOf(':')
    const key = raw.slice(0, colon)
    const value = raw.slice(colon + 1).replace(/^ /, '')
    if (key === 'event') {
      sse = true
      const older = values.length ? dispatch() : undefined
      event = value.trim()
      return older
    }
    if (key === 'data') {
      sse = true
      // Some compatible endpoints omit the blank separator between complete JSON events.
      const older =
        values.length === 1 &&
        values[0].trimEnd().endsWith('}') &&
        (value.trimStart().startsWith('{') || value.trim() === '[DONE]')
          ? dispatch()
          : undefined
      values.push(value)
      return older
    }
  }
  for await (const chunk of chunks(body, signal)) {
    check(signal)
    if (!chunk) continue
    pulse()
    total += chunk.length
    if (total > streamSize) throw new EngineError('单轮模型响应超过容量限制。', 'size')
    pending += start ? chunk.replace(/^\uFEFF/, '') : chunk
    start = false
    let offset = 0
    for (let i = 0; i < pending.length; i++) {
      const c = pending[i]
      if (c !== '\r' && c !== '\n') continue
      if (c === '\r' && i === pending.length - 1) break
      const frame = line(pending.slice(offset, i))
      if (c === '\r' && pending[i + 1] === '\n') i++
      offset = i + 1
      if (frame) {
        yield frame
        if (frame.event === 'done') return
      }
    }
    pending = pending.slice(offset)
    if (pending.length + plain.length > limit) throw new EngineError('单条模型消息超过容量限制。', 'size')
  }
  if (pending) {
    const last = line(pending.replace(/\r$/, ''))
    if (last) yield last
  }
  const last = dispatch()
  if (last) yield last
  if (plain.trim()) yield decode(plain, 'json')
}
