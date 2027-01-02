import type { HttpReply, HttpRequest, Transport } from './contracts'

export type JsonObject = Record<string, unknown>
export function object(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : {}
}
export function rows(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.map(object) : []
}
export function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}
export function finite(value: unknown): number | null {
  const n =
    typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  return Number.isFinite(n) ? n : null
}
export function num(value: unknown, fallback = 0): number {
  return finite(value) ?? fallback
}
export function bounded(value: unknown, fallback: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(num(value, fallback))))
}
export function header(reply: HttpReply, key: string): string | undefined {
  const name = Object.keys(reply.headers).find((v) => v.toLowerCase() === key.toLowerCase())
  return name ? reply.headers[name] : undefined
}
export function requestId(reply: HttpReply): string | undefined {
  for (const key of ['x-new-api-request-id', 'x-oneapi-request-id', 'x-request-id', 'request-id']) {
    const id = header(reply, key)
    if (id && /^[a-z0-9_:.+-]{1,180}$/i.test(id) && redact(id) === id) return id
  }
}

export function redact(text: string, secrets: readonly string[] = []): string {
  let safe = text
  for (const value of secrets) {
    if (value && value.length >= 6) safe = safe.replaceAll(value, '[已隐藏]')
  }
  return safe
    .replace(/\b(?:sk-|nap_)[\w-]{8,}/gi, '[已隐藏]')
    .replace(/\b(?:Bearer\s+|new_api_refresh=)[^\s,;"']+/gi, '[已隐藏]')
    .replace(/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}\b/g, '[已隐藏]')
}

export function errorText(reason: unknown, secrets: readonly string[] = []): string {
  const message = reason instanceof Error ? reason.message : str(reason)
  return redact(message || '请求未完成，请检查网络和模型设置。', secrets).slice(0, 640)
}

export class EngineError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status?: number,
    readonly requestId?: string,
    readonly retryAt?: number,
    readonly serviceCode?: string,
  ) {
    super(message)
    this.name = 'EngineError'
  }
}

// Provider identifiers are untrusted. Store a stable code only when known.
const serviceReasons = new Set([
  'context_length_exceeded',
  'context_window_exceeded',
  'input_too_long',
  'model_context_window_exceeded',
  'max_tokens_exceeded',
  'max_output_tokens_exceeded',
  'max_completion_tokens_exceeded',
  'insufficient_quota',
  'insufficient_balance',
  'quota_exceeded',
  'billing_hard_limit_reached',
  'rate_limit_exceeded',
  'rate_limit_error',
  'too_many_requests',
  'model_not_found',
  'invalid_api_key',
  'authentication_error',
  'invalid_request_error',
  'unsupported_parameter',
  'service_unavailable',
  'server_error',
  'invalid_model',
  'channel_not_found',
  'permission_denied',
  'insufficient_user_quota',
  'overloaded_error',
  'bad_request',
  'model_not_available',
  'no_available_channel',
  'token_quota_exhausted',
])
export function serviceReason(input: JsonObject) {
  for (const raw of [input.code, input.type]) {
    const code = str(raw).toLowerCase()
    if (serviceReasons.has(code)) return code
  }
}

export function retryTime(reply: HttpReply, now = Date.now()) {
  const value = header(reply, 'retry-after')?.trim()
  if (!value) return
  if (/^\d+$/.test(value)) {
    const delay = Number(value) * 1000
    if (Number.isSafeInteger(now + delay)) return now + delay
    return
  }
  const date = Date.parse(value)
  if (Number.isFinite(date) && date >= now) return date
}

export function remoteError(data: unknown, reply: HttpReply, privateValues: string[] = []): EngineError {
  const value = object(data)
  const nested = object(value.error)
  const status = reply.status
  const description = str(nested.message) || str(value.message) || str(value.error)
  const message =
    description ||
    (
      {
        401: '登录或密钥已失效，请重新登录或更换密钥。',
        402: '可用额度不足。',
        403: '当前凭据没有访问权限。',
        404: '服务未开放此模型或请求协议。',
        429: '请求过于频繁或当前额度不足，请稍后再试。',
        503: '暂无可用渠道，请稍后再试。',
      } as Record<number, string>
    )[status] ||
    `服务返回异常（HTTP ${status}）。`
  const toolParam = /^(?:tools?|tool_choice|functions?|function_call)$/i.test(str(nested.param))
  const rejectsTools =
    [400, 404, 422, 501].includes(status) &&
    ((toolParam && /unsupported|unknown_parameter|unrecognized/i.test(str(nested.code))) ||
      (/(?:\btools?\b|tool[_. -]?(?:use|calls?|choice|calling)|function[_. -]?call(?:ing)?|\bfunctions\b|工具|函数调用)/i.test(
        message,
      ) &&
        /(?:not (?:supported|allowed|enabled|available|implemented)|unsupported|does(?:n['’]?t| not) support|unknown (?:parameter|field)|unrecognized|不支持|无法使用|未开放|不可用|尚未启用)/i.test(
          message,
        )))
  const retryAt = status === 429 ? retryTime(reply) : undefined
  const hint = retryAt
    ? ' 请在 ' + Math.max(1, Math.ceil((retryAt - Date.now()) / 1000)) + ' 秒后再试。'
    : ''
  return new EngineError(
    redact(message, privateValues).slice(0, 560) + hint,
    rejectsTools ? 'tool_support' : 'provider',
    status,
    requestId(reply),
    retryAt,
    serviceReason(nested) ?? serviceReason(value),
  )
}

export function identifier(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function check(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new EngineError('已停止。', 'cancelled')
}

/** The native bridge gets the original signal. This also releases a caller waiting for a modal. */
export function interruptible<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason ?? new EngineError('已停止。', 'cancelled'))
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

export function linkSignals(
  controller: AbortController,
  ...sources: (AbortSignal | undefined)[]
): () => void {
  const detach: (() => void)[] = []
  for (const signal of sources) {
    if (!signal) continue
    const forward = () => controller.abort(signal.reason)
    if (signal.aborted) forward()
    else {
      signal.addEventListener('abort', forward, { once: true })
      detach.push(() => signal.removeEventListener('abort', forward))
    }
  }
  return () => {
    for (const remove of detach) remove()
  }
}

export async function readBody(
  body: HttpReply['body'],
  signal: AbortSignal,
  maximum = 12_000_000,
): Promise<string> {
  check(signal)
  if (typeof body === 'string' && body.length <= maximum) return body
  let text = ''
  if (typeof body !== 'string') {
    for await (const chunk of body) {
      check(signal)
      text += chunk
      if (text.length > maximum) break
    }
    if (text.length <= maximum) return text
  }
  throw new EngineError('服务返回的内容过大。', 'size')
}

/** Management and discovery requests only. No retries or redirects are delegated to the bridge. */
export async function jsonRequest(
  transport: Transport,
  request: HttpRequest,
  caller?: AbortSignal,
  privateValues: string[] = [],
): Promise<{ reply: HttpReply; data: JsonObject }> {
  const controller = new AbortController()
  const unlink = linkSignals(controller, caller)
  const { signal } = controller
  const timer = setTimeout(() => controller.abort(new EngineError('连接服务超时。', 'timeout')), 25_000)
  try {
    check(signal)
    const reply = await interruptible(transport(request, signal), signal)
    const text = await interruptible(readBody(reply.body, signal), signal)
    let value: unknown
    try {
      value = JSON.parse(text.replace(/^\uFEFF/, '').trim())
    } catch {
      if (reply.status < 200 || reply.status >= 300) throw remoteError(null, reply, privateValues)
      throw new EngineError('服务返回的内容不是有效的 JSON。', 'format', reply.status, requestId(reply))
    }
    const data = object(value)
    if (reply.status < 200 || reply.status >= 300 || data.success === false || data.error) {
      throw remoteError(data, reply, privateValues)
    }
    return { reply, data }
  } catch (error) {
    check(signal)
    if (error instanceof EngineError) throw error
    throw new EngineError('无法连接服务，请检查网络和地址。', 'network')
  } finally {
    clearTimeout(timer)
    unlink()
  }
}
