import { lookup, type LookupAddress } from 'node:dns'
import { request as http, type IncomingMessage } from 'node:http'
import { request as https } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { Readable } from 'node:stream'
import type { NativeRequest } from '../src/platform/contracts'

const legacy = '2025-11-25'
const current = '2026-07-28'
const meta = 'io.modelcontextprotocol/'
const maxBody = 256 * 1024
const mcpLimit = 1024 * 1024
type Fields = Record<string, unknown>
type Action = 'initialize' | 'notifications/initialized' | 'tools/list' | 'tools/call' | 'close'
type Message = { action: Action; body?: string; headers: Record<string, string>; discovery?: boolean }
const invalid = () => Error('MCP 请求格式不正确，请检查协议版本和工具参数。')
const unsafe = () => Error('MCP 仅支持公网 HTTPS，或带端口的本机 HTTP 地址。')

function object(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function shape(value: unknown, required: string[], optional: string[] = []): value is Fields {
  return (
    object(value) &&
    required.every((k) => Object.hasOwn(value, k)) &&
    Object.keys(value).every((k) => required.includes(k) || optional.includes(k))
  )
}
function visible(value: unknown, max: number): value is string {
  return typeof value === 'string' && !!value.length && value.length <= max && !/[^\x21-\x7e]/.test(value)
}
function client(value: unknown) {
  return (
    shape(value, ['name', 'title', 'version']) &&
    value.name === 'lingyuan' &&
    value.title === '灵元' &&
    typeof value.version === 'string' &&
    /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value.version)
  )
}
function metadata(value: unknown) {
  return (
    shape(value, [meta + 'protocolVersion', meta + 'clientInfo', meta + 'clientCapabilities']) &&
    value[meta + 'protocolVersion'] === current &&
    client(value[meta + 'clientInfo']) &&
    shape(value[meta + 'clientCapabilities'], [])
  )
}
const allowed = new Set([
  'accept',
  'content-type',
  'authorization',
  'mcp-protocol-version',
  'mcp-method',
  'mcp-name',
  'mcp-session-id',
])

/** Build a fresh wire message. Never forward unparsed JSON (in particular
 * duplicate keys), a generic header bag or station/model authentication. */
function message(request: NativeRequest): Message {
  if (!object(request.headers)) throw invalid()
  const headers: Record<string, string> = Object.create(null)
  for (const [raw, value] of Object.entries(request.headers)) {
    const name = raw.toLowerCase()
    if (
      !allowed.has(name) ||
      Object.hasOwn(headers, name) ||
      typeof value !== 'string' ||
      /[\r\n]/.test(value)
    )
      throw invalid()
    headers[name] = value
  }
  const auth = headers.authorization
  if (auth !== undefined && (!auth.startsWith('Bearer ') || !visible(auth.slice(7), 8192)))
    throw Error('请检查 MCP 服务的访问令牌。')
  const version = headers['mcp-protocol-version']
  const session = headers['mcp-session-id']
  const method = headers['mcp-method']
  const name = headers['mcp-name']
  if (session !== undefined && (version !== legacy || !visible(session, 1024))) throw invalid()
  if (version !== current && (method !== undefined || name !== undefined)) throw invalid()
  if (request.method === 'DELETE') {
    if (
      request.body !== undefined ||
      version !== legacy ||
      !session ||
      headers['content-type'] !== undefined ||
      headers.accept !== undefined
    )
      throw invalid()
    return { action: 'close', headers }
  }
  if (
    request.method !== 'POST' ||
    headers['content-type']?.toLowerCase() !== 'application/json' ||
    !/^application\/json, *text\/event-stream$/i.test(headers.accept) ||
    typeof request.body !== 'string'
  )
    throw invalid()
  headers['content-type'] = 'application/json'
  headers.accept = 'application/json, text/event-stream'
  if (Buffer.byteLength(request.body) > maxBody) throw Error('MCP 请求不能超过 256 KiB。')
  let rpc: unknown, body: string
  try {
    rpc = JSON.parse(request.body)
    body = JSON.stringify(rpc, (_, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw invalid()
      return value
    })
  } catch {
    throw invalid()
  }
  if (Buffer.byteLength(body) > maxBody || !object(rpc) || rpc.jsonrpc !== '2.0') throw invalid()
  const action = rpc.method
  if (action === 'notifications/initialized') {
    if (version !== legacy || !shape(rpc, ['jsonrpc', 'method'])) throw invalid()
    return { action, headers, body }
  }
  if (
    !shape(rpc, ['jsonrpc', 'method', 'id', 'params']) ||
    typeof rpc.id !== 'number' ||
    !Number.isSafeInteger(rpc.id) ||
    rpc.id < 1
  )
    throw invalid()
  const params = rpc.params
  if (action === 'initialize') {
    if (
      version !== undefined ||
      !shape(params, ['protocolVersion', 'clientInfo', 'capabilities']) ||
      params.protocolVersion !== legacy ||
      !client(params.clientInfo) ||
      !shape(params.capabilities, [])
    )
      throw invalid()
    return { action, headers, body }
  }
  if ((action !== 'tools/list' && action !== 'tools/call') || !object(params)) throw invalid()
  const keys: string[] = []
  if (version === current) {
    if (method !== action || !metadata(params._meta)) throw invalid()
    keys.push('_meta')
  } else if (version !== legacy) throw invalid()
  if (action === 'tools/list') {
    if (
      name !== undefined ||
      !shape(params, keys, ['cursor']) ||
      (params.cursor !== undefined &&
        (typeof params.cursor !== 'string' || !params.cursor.length || params.cursor.length > 4096))
    )
      throw invalid()
  } else if (
    !shape(params, [...keys, 'name', 'arguments']) ||
    !object(params.arguments) ||
    typeof params.name !== 'string' ||
    !/^[a-zA-Z0-9_.-]{1,128}$/.test(params.name) ||
    (version === current && name !== params.name)
  )
    throw invalid()
  return {
    action,
    headers,
    body,
    discovery: action === 'tools/list' && version === current && !Object.hasOwn(params, 'cursor'),
  }
}

// Only globally routed addresses are candidates for a public endpoint.
// Do not translate mapped/transition IPv6 addresses into a local exemption.
const blocked = new BlockList()
for (const [network, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['168.63.129.16', 32],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  blocked.addSubnet(network, bits, 'ipv4')
for (const [network, bits] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  blocked.addSubnet(network, bits, 'ipv6')
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')
function publicAddress(address: string) {
  if (isIP(address) === 4) return !blocked.check(address, 'ipv4')
  return (
    isIP(address) === 6 &&
    !address.includes('%') &&
    globalV6.check(address, 'ipv6') &&
    !blocked.check(address, 'ipv6')
  )
}
function endpoint(raw: string) {
  if (typeof raw !== 'string' || /[\s\\?#\u0000-\u001f\u007f]/u.test(raw)) throw unsafe()
  const authority = /^https?:\/\/([^/]+)/i.exec(raw)?.[1]
  if (!authority || /[@%]/.test(authority) || authority.endsWith(':')) throw unsafe()
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw unsafe()
  }
  if (url.username || url.password || url.search || url.hash || url.port === '0') throw unsafe()
  if (url.protocol === 'http:') {
    // Match the raw authority too: WHATWG URL can normalize shorthand,
    // integer or octal spellings, and removes an explicit default port.
    const local = /^(127\.0\.0\.1|localhost|\[::1\]):([0-9]{1,5})$/i.exec(authority)
    if (!local || local[1].toLowerCase() !== url.hostname || Number(local[2]) < 1) throw unsafe()
  } else {
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host)) {
      if (!publicAddress(host)) throw unsafe()
    } else if (
      !host.includes('.') ||
      host.length > 253 ||
      host.split('.').some((part) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) ||
      /\.(?:local|localhost|lan|internal|home|arpa|onion)$/.test(host)
    )
      throw unsafe()
  }
  return url
}

class McpFailure extends Error {}
function failure(note: string, call: boolean) {
  return new McpFailure(note + (call ? ' 工具可能已收到请求，请先核对结果，不要重复执行。' : ''))
}
export function mcpReadFailure(reason: unknown, call: boolean) {
  return reason instanceof McpFailure ? reason : failure('MCP 响应中断或编码不正确。', call)
}

/** This is the socket's lookup, not a preflight followed by a second DNS
 * query. The URL hostname remains intact for TLS and certificate checks. */
function resolved(url: URL, signal: AbortSignal): LookupFunction {
  return (host, options, callback) => {
    const local = url.protocol === 'http:'
    if (signal.aborted || host !== url.hostname) {
      callback(failure('MCP 目标地址已变化。', false), '', 0)
      return
    }
    const done = (rows: LookupAddress[]) => {
      if (signal.aborted || !rows.length || (!local && rows.some((row) => !publicAddress(row.address)))) {
        callback(failure('无法核对 MCP 服务的公网地址。', false), '', 0)
        return
      }
      if (options.all) callback(null, rows)
      else callback(null, rows[0].address, rows[0].family)
    }
    if (local) {
      queueMicrotask(() =>
        done([
          { address: '127.0.0.1', family: 4 },
          { address: '::1', family: 6 },
        ]),
      )
      return
    }
    lookup(host, { all: true, verbatim: true }, (error, rows) => done(error ? [] : rows))
  }
}

function response(data: IncomingMessage, payload: Message) {
  const { action } = payload
  const status = data.statusCode ?? 0
  const call = action === 'tools/call'
  if (status >= 300 && status < 400) throw failure('MCP 不允许重定向。', call)
  if (status < 200 || status > 599) throw failure('MCP 响应状态无效。', call)
  if (Number(data.headers['content-length']) > mcpLimit) throw failure('MCP 响应超过 1 MiB。', call)
  const headers: Record<string, string> = {}
  const types = data.headersDistinct['content-type']
  const raw = types?.[0] ?? ''
  const type = raw.split(';', 1)[0].trim().toLowerCase()
  if (type === 'application/json' || type === 'text/event-stream' || type === 'text/plain')
    headers['content-type'] = type
  if (status === 200 && action === 'initialize') {
    const ids = data.headersDistinct['mcp-session-id']
    if (ids) {
      if (ids.length !== 1 || !visible(ids[0], 1024)) throw failure('MCP 会话编号无效。', false)
      headers['mcp-session-id'] = ids[0]
    }
  }
  // A 400 response to listing may contain the RPC code used to choose the
  // legacy handshake. Never relay arbitrary error pages or response cookies.
  const fallback = status === 400 && payload.discovery
  const notice = action === 'notifications/initialized' && status === 202
  if (
    (status >= 400 && !fallback) ||
    status === 204 ||
    status === 205 ||
    (status === 202 && !notice) ||
    action === 'close'
  ) {
    data.destroy()
    return new Response(null, { status, headers })
  }
  const charset = /;\s*charset\s*=\s*"?([^;"\s]+)/i.exec(raw)?.[1]
  if (
    (types && types.length !== 1) ||
    (charset && !/^utf-?8$/i.test(charset)) ||
    (!notice &&
      type !== 'application/json' &&
      type !== 'text/event-stream' &&
      !(fallback && (!type || type === 'text/plain'))) ||
    (data.headers['content-encoding'] && data.headers['content-encoding'] !== 'identity')
  )
    throw failure('MCP 响应格式不受支持。', call)
  let total = 0
  const bytes = Readable.toWeb(data, { strategy: { highWaterMark: 1 } }) as ReadableStream<Uint8Array>
  const body = bytes.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (notice && chunk.byteLength) throw failure('旧版 MCP 初始化通知不应返回正文。', false)
        total += chunk.byteLength
        if (total > mcpLimit) throw failure('MCP 响应超过 1 MiB。', call)
        controller.enqueue(chunk)
      },
    }),
  )
  return new Response(body, { status, headers })
}

function send(url: URL, payload: Message, signal: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    const options = {
      agent: false as const,
      signal,
      headers: payload.headers,
      lookup: resolved(url, signal),
      method: payload.action === 'close' ? 'DELETE' : 'POST',
    }
    const receive = (data: IncomingMessage) => {
      try {
        resolve(response(data, payload))
      } catch (e) {
        data.destroy()
        reject(e instanceof McpFailure ? e : failure('MCP 响应无效。', payload.action === 'tools/call'))
      }
    }
    const request =
      url.protocol === 'http:'
        ? http(url, options, receive)
        : https(url, { ...options, rejectUnauthorized: true }, receive)
    request.on('upgrade', (_, socket) => {
      socket.destroy()
      reject(failure('MCP 不接受协议切换。', payload.action === 'tools/call'))
    })
    request.on('error', (e) => {
      const sent = request.writableFinished || !!request.socket?.bytesWritten
      reject(
        e instanceof McpFailure
          ? e
          : failure('无法连接到 MCP 服务。', sent && payload.action === 'tools/call'),
      )
    })
    request.end(payload.body)
  })
}

export function prepareMcp(options: NativeRequest) {
  if (
    options.mcp !== true ||
    !shape(options, ['mcp', 'url', 'method', 'headers'], ['body', 'stream']) ||
    (options.stream !== undefined && typeof options.stream !== 'boolean')
  )
    throw invalid()
  const url = endpoint(options.url)
  const payload = message(options)
  return { action: payload.action, send: (signal: AbortSignal) => send(url, payload, signal) }
}
