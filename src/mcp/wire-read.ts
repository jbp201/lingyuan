import type { NativeReply, NativeRequest } from '../platform/contracts'
import type { McpTransport } from './wire'

export type ObjectValue = Record<string, unknown>
export const object = (v: unknown): v is ObjectValue => !!v && typeof v === 'object' && !Array.isArray(v)

// Only these local diagnostics may leave the wire layer. In particular,
// errors returned by a server, bridge or JSON parser are untrusted content.
export class WireError extends Error {}
export class LegacyRequired extends WireError {}

const maxResponse = 1024 * 1024
export type Budget = { left: number }

export function check(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('MCP 请求已取消。', 'AbortError')
}

function waiting<T>(job: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new DOMException('MCP 请求已取消。', 'AbortError'))
    const release = () => signal.removeEventListener('abort', stop)
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    job.then(
      (value) => {
        release()
        resolve(value)
      },
      (error) => {
        release()
        reject(error)
      },
    )
  })
}

export function header(reply: NativeReply, key: string) {
  const matches = Object.keys(reply.headers).filter((k) => k.toLowerCase() === key.toLowerCase())
  if (matches.length > 1) throw new WireError('MCP 响应头重复，无法安全读取。')
  return matches.length ? reply.headers[matches[0]] : undefined
}

type ReadBody = AsyncIterable<string>

function release(iterator?: AsyncIterator<string>) {
  try {
    void iterator?.return?.().catch(() => undefined)
  } catch {
    /* already closed */
  }
}

/** Each POST owns its stream. Abort even if header validation fails before
 * we pull the first chunk, or if an SSE server never closes after its reply. */
export async function exchange<T>(
  request: NativeRequest & { mcp: true },
  transport: McpTransport,
  signal: AbortSignal,
  budget: Budget,
  read: (reply: NativeReply, body: ReadBody) => Promise<T>,
) {
  check(signal)
  const child = new AbortController()
  const stop = () => child.abort()
  signal.addEventListener('abort', stop, { once: true })
  let iterator: AsyncIterator<string> | undefined
  let finished = false
  try {
    const incoming = transport(request, child.signal).then((reply) => {
      if (child.signal.aborted && typeof reply.body !== 'string')
        release(reply.body[Symbol.asyncIterator]())
      check(child.signal)
      return reply
    })
    const reply = await waiting(incoming, child.signal)
    const body = reply.body
    if (typeof body !== 'string') iterator = body[Symbol.asyncIterator]()
    check(signal)
    async function* parts() {
      let left = maxResponse
      let split = false
      let count = 0
      const encoder = new TextEncoder()
      while (!finished) {
        check(signal)
        const piece = iterator ? await waiting(iterator.next(), child.signal) : { value: body, done: false }
        finished = !iterator || !!piece.done
        if (piece.done) break
        const text = piece.value
        if (typeof text !== 'string') throw new WireError('MCP 只支持 UTF-8 文字响应。')
        if (++count > 131072 || text.length > Math.min(left, budget.left))
          throw new WireError('MCP 响应过大或分片过多，已停止接收。')
        if (!text) continue
        // A transport may split a UTF-16 surrogate pair between reads.
        const bytes = encoder.encode(text).length - (split && /^[\uDC00-\uDFFF]/.test(text) ? 2 : 0)
        split = /[\uD800-\uDBFF]$/.test(text)
        left -= bytes
        budget.left -= bytes
        if (left < 0 || budget.left < 0) throw new WireError('MCP 响应超过容量限制，已停止接收。')
        yield text
      }
    }
    const result = await read(reply, parts())
    check(signal)
    return result
  } finally {
    signal.removeEventListener('abort', stop)
    if (!finished) {
      stop()
      // Do not block cancellation on a remote peer or a stuck iterator.
      release(iterator)
    }
  }
}

function rpcError(code: unknown): never {
  switch (code) {
    case -32020:
      throw new WireError('MCP 请求头与消息不匹配，请核对协议版本。')
    case -32021:
      throw new WireError('MCP 服务需要当前客户端未提供的能力。')
    case -32022:
      throw new WireError('MCP 服务不支持所选协议版本，请重新读取工具列表。')
    case -32601:
      throw new WireError('MCP 服务未提供所需的方法。')
    case -32602:
      throw new WireError('MCP 服务拒绝了参数，请核对输入和工具定义。')
    default:
      throw new WireError('MCP 服务返回了协议错误，请核对服务状态。')
  }
}

async function textOf(body: ReadBody) {
  let result = ''
  for await (const chunk of body) result += chunk
  return result.replace(/^\uFEFF/, '')
}

function decode(text: string): unknown {
  // Bound pathological nesting before allocating a large JSON tree.
  let depth = 0,
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted && c === '\\') i++
    else if (c === '"') quoted = !quoted
    else if (!quoted && (c === '[' || c === '{')) {
      if (++depth > 80) throw new WireError('MCP 响应嵌套过深。')
    } else if (!quoted && (c === ']' || c === '}')) depth--
  }
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Version fallback is a discovery-only action. A recognized modern error
 * is never a reason to send a second request in another protocol. */
async function probeFailure(body: ReadBody): Promise<never> {
  const data = decode(await textOf(body))
  if (object(data)) {
    const code = object(data.error) ? data.error.code : undefined
    if (code === -32601 || (typeof code === 'number' && code <= -32020 && code >= -32099)) rpcError(code)
    if ('result' in data || 'method' in data) throw new WireError('MCP 服务返回了异常的 HTTP 400 消息。')
  }
  throw new LegacyRequired()
}

const malformed = () => new WireError('MCP 响应不完整或与本次请求不匹配。')

/** Never answer server-initiated requests. Only request-scoped notifications
 * may precede the response, and none of their payload enters the result. */
function message(text: string, id: number) {
  const data = decode(text)
  if (!object(data) || data.jsonrpc !== '2.0') throw malformed()
  if ('method' in data) {
    if (
      !('id' in data) &&
      !('result' in data) &&
      !('error' in data) &&
      typeof data.method === 'string' &&
      data.method.startsWith('notifications/')
    )
      return
    throw new WireError('此 MCP 服务请求了客户端操作，已停止。')
  }
  if ('error' in data && !('result' in data) && object(data.error)) rpcError(data.error.code)
  if (data.id !== id || 'error' in data || !object(data.result)) throw malformed()
  const r = data.result
  if (r.resultType === 'input_required' || 'inputRequests' in r || 'requestState' in r)
    throw new WireError('此 MCP 服务需要额外交互，本次不会提交补充信息。')
  if (r.resultType !== undefined && r.resultType !== 'complete')
    throw new WireError('此 MCP 服务返回了不支持的结果类型。')
  return r
}

async function events(body: ReadBody, id: number) {
  let first = true,
    cr = false,
    partial = ''
  let data: string[] = []
  let lines = 0
  const line = (value: string) => {
    if (++lines > 16384) throw new WireError('MCP 事件流过长，已停止接收。')
    if (!value) {
      const payload = data.join('\n').trim()
      data = []
      if (payload) return message(payload, id)
    } else if (value === 'data') data.push('')
    else if (value.startsWith('data:')) data.push(value.slice(value[5] === ' ' ? 6 : 5))
    // Comments, event names and resume hints have no authority or routing effect.
  }
  for await (let part of body) {
    if (first) part = part.replace(/^\uFEFF/, '')
    first = false
    let start = 0
    for (let i = 0; i < part.length; i++) {
      const c = part[i]
      if (cr && c === '\n') {
        cr = false
        start = i + 1
        continue
      }
      cr = c === '\r'
      if (!cr && c !== '\n') continue
      const found = line(partial + part.slice(start, i))
      if (found) return found
      partial = ''
      start = i + 1
    }
    partial += part.slice(start)
  }
  // An SSE event is complete only after the blank line.
  throw malformed()
}

export async function response(reply: NativeReply, body: ReadBody, id: number, probe: boolean) {
  const content = header(reply, 'Content-Type') ?? ''
  const mime = content.split(';', 1)[0].trim().toLowerCase()
  if (reply.status === 400 && probe && mime !== 'text/event-stream') return probeFailure(body)
  if (reply.status !== 200) {
    if (reply.status === 401 || reply.status === 403)
      throw new WireError('MCP 服务拒绝访问，请核对令牌和权限。')
    if (reply.status === 429) throw new WireError('MCP 服务限制了请求频率。')
    if (reply.status >= 300 && reply.status < 400) throw new WireError('MCP 服务要求重定向，已停止。')
    if (reply.status === 404) throw new WireError('MCP 地址、方法或会话不可用，请重新读取工具列表。')
    throw new WireError('MCP 服务未正常响应。')
  }
  const charset = /;\s*charset\s*=\s*"?([^;"\s]+)/i.exec(content)?.[1]
  if (charset && !/^utf-?8$/i.test(charset)) throw new WireError('MCP 响应必须使用 UTF-8。')
  if (mime === 'text/event-stream') return events(body, id)
  if (mime !== 'application/json') throw new WireError('MCP 服务未返回 JSON 或 SSE。')
  const result = message(await textOf(body), id)
  if (!result) throw malformed()
  return result
}
