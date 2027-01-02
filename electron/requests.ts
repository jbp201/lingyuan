import { isIP } from 'node:net'
import type { NativeRequest } from '../src/platform/contracts'
import type { NativeCalls, NetworkStop } from '../src/platform/desktop-contract'
import { mcpReadFailure, prepareMcp } from './mcp-request'
import { deepSeekStreamSize } from '../src/engine/output-budget'

export type ResponseStart = NativeCalls['net.open'][1]
type Live = {
  control: AbortController
  mcp?: ReturnType<typeof prepareMcp>['action']
  stopped?: NetworkStop['stopped']
  stream?: ReadableStreamDefaultReader<string>
  timer?: NodeJS.Timeout
  count: number
  responseLimit: number
}
const allowedHeaders = new Set([
  'content-type',
  'accept',
  'accept-language',
  'authorization',
  'x-api-key',
  'anthropic-version',
  'anthropic-beta',
  'x-auth-session',
  'origin',
  'cookie',
  'new-api-user',
  'x-lingyuan-device',
  'x-lingyuan-key',
  'if-none-match',
])
const privateHeaders = new Set([
  'x-auth-session',
  'cookie',
  'new-api-user',
  'x-lingyuan-device',
  'x-lingyuan-key',
])
const modelPath =
  /\/(chat\/completions|responses|messages|models|images\/generations|audio\/transcriptions|audio\/speech)\/?$/
const libraryHosts = new Set([
  'api.openalex.org',
  'api.crossref.org',
  'www.ebi.ac.uk',
  'api.semanticscholar.org',
  'export.arxiv.org',
])
const maxSize = 60 * 1024 * 1024
function validate(options: NativeRequest, version: string) {
  const url = new URL(options.url)
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    options.probe ||
    options.pin ||
    url.hash ||
    !(url.protocol === 'https:' || (isLoopback && url.protocol === 'http:'))
  )
    throw new Error('请使用安全的服务地址')
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(options.method)) throw new Error('不支持此请求')
  const station = url.origin === 'https://tonkenbyg.com'
  const model = modelPath.test(url.pathname)
  const library = libraryHosts.has(url.hostname) && options.method === 'GET' && !url.port
  if (!station && !model && !library) throw new Error('请使用受支持的模型、知识和资料接口')
  if (!station && !isLoopback && isIP(url.hostname) && url.hostname.startsWith('169.254.'))
    throw new Error('地址不可用')
  const headers: Record<string, string> = {
    'user-agent': 'Lingyuan/' + version + ' (https://tonkenbyg.com/lingyuan/)',
  }
  for (const [key, value] of Object.entries(options.headers)) {
    const name = key.toLowerCase()
    if (!allowedHeaders.has(name) || (!station && privateHeaders.has(name))) continue
    if (name === 'origin' && value !== 'https://tonkenbyg.com') continue
    if (name === 'authorization' && !station && !model) continue
    headers[name] = value
  }
  if (options.body && Buffer.byteLength(options.body) > maxSize)
    throw new Error('本次发送的数据较大，请拆分任务')
  return { url, headers }
}
export class Requests {
  constructor(private readonly version: string) {}
  private live = new Map<string, Live>()
  private touch(id: string, request: Live, ms: number) {
    if (request.timer) clearTimeout(request.timer)
    request.timer = setTimeout(() => this.abort(id, 'timeout'), ms)
    request.timer.unref()
  }
  abort(id: string, reason: NetworkStop['stopped'] = 'cancelled') {
    const request = this.live.get(id)
    if (!request) return
    request.stopped = reason
    this.release(id, request)
  }
  private release(id: string, request: Live) {
    if (this.live.get(id) === request) this.live.delete(id)
    clearTimeout(request.timer)
    request.control.abort()
    void request.stream?.cancel().catch(() => {})
  }
  stop() {
    for (const id of this.live.keys()) this.abort(id)
  }
  async open(id: string, options: NativeRequest): Promise<ResponseStart> {
    if (!id || this.live.has(id)) throw new Error('请求编号重复')
    if (options.mcp !== undefined && typeof options.mcp !== 'boolean') throw Error('请求通道无效')
    const route = options.mcp === true ? prepareMcp(options) : validate(options, this.version)
    const item: Live = {
      control: new AbortController(),
      count: 0,
      responseLimit: maxSize,
      mcp: 'send' in route ? route.action : undefined,
    }
    this.live.set(id, item)
    this.touch(id, item, options.stream ? 185000 : 75000)
    try {
      const res =
        'send' in route
          ? await route.send(item.control.signal)
          : await fetch(route.url, {
              method: options.method,
              headers: route.headers,
              body: options.body,
              redirect: 'manual',
              signal: item.control.signal,
            })
      if (item.stopped) {
        if (item.mcp) void res.body?.cancel().catch(() => {})
        return { stopped: item.stopped }
      }
      const responseHeaders = Object.fromEntries([...res.headers].filter(([name]) => name !== 'set-cookie'))
      const start = {
        status: res.status,
        headers: responseHeaders,
        ...('send' in route
          ? {}
          : { cookies: route.url.origin === 'https://tonkenbyg.com' ? res.headers.getSetCookie() : [] }),
      }
      if (
        options.stream &&
        res.ok &&
        'url' in route &&
        route.url.origin === 'https://api.deepseek.com' &&
        /^text\/event-stream\b/i.test(res.headers.get('content-type') ?? '')
      )
        item.responseLimit = deepSeekStreamSize
      if (Number(res.headers.get('content-length')) > item.responseLimit)
        throw new Error('服务器返回的数据过大')
      if (!res.body) {
        this.abort(id)
        return { ...start, text: '' }
      }
      item.stream = res.body.pipeThrough(new TextDecoderStream('utf-8', { fatal: !!item.mcp })).getReader()
      // Read error payloads directly so an early HTTP error cannot leave a
      // streaming handle waiting for a consumer which never starts reading.
      if (options.stream && res.ok) return start
      const parts: string[] = []
      while (true) {
        const chunk = await this.read(id)
        if ('stopped' in chunk) return chunk
        const { done, text } = chunk
        if (text) parts.push(text)
        if (done) break
      }
      return { ...start, text: parts.join('') }
    } catch (err) {
      if (item.stopped) return { stopped: item.stopped }
      this.release(id, item)
      if (item.mcp) throw mcpReadFailure(err, item.mcp === 'tools/call' && !!item.stream)
      if (err instanceof TypeError) throw new Error('无法连接到服务。请检查网络或模型地址。')
      throw err
    }
  }
  async read(id: string): Promise<NativeCalls['net.read'][1]> {
    const request = this.live.get(id)
    if (!request?.stream) return { stopped: 'closed' }
    try {
      const { done, value } = await request.stream.read()
      if (request.stopped) return { stopped: request.stopped }
      if (done) {
        this.live.delete(id)
        clearTimeout(request.timer)
      } else this.touch(id, request, 185000)
      if (value) request.count += Buffer.byteLength(value)
      if (request.count > request.responseLimit) throw new Error('数据量超出限制')
      return { done, text: value }
    } catch (e) {
      if (request.stopped) return { stopped: request.stopped }
      this.release(id, request)
      if (request.mcp) throw mcpReadFailure(e, request.mcp === 'tools/call')
      if (request.count > request.responseLimit) throw e
      throw new Error('连接中断，请检查网络')
    }
  }
}
