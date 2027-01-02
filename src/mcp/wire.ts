import type { NativeReply, NativeRequest } from '../platform/contracts'
import { callParams, definition, maxRequest, output, protect, secretsFor, validName } from './wire-data'
import {
  check,
  exchange,
  header,
  LegacyRequired,
  object,
  response,
  WireError,
  type ObjectValue,
} from './wire-read'

export type Endpoint = { url: string; token?: string; version?: string }
export type McpDefinition = {
  name: string
  description?: string
  inputSchema: Record<string, unknown>
  title?: string
}
export type McpTransport = (req: NativeRequest, signal: AbortSignal) => Promise<NativeReply>

const modern = '2026-07-28'
const legacy = '2025-11-25'
const clientInfo = { name: 'lingyuan', title: '灵元', version: '1.0.0' }
const metadata = {
  'io.modelcontextprotocol/protocolVersion': modern,
  'io.modelcontextprotocol/clientInfo': clientInfo,
  'io.modelcontextprotocol/clientCapabilities': {},
}
type Method = 'tools/list' | 'tools/call' | 'initialize' | 'notifications/initialized'
type Request = NativeRequest & { mcp: true }
let sequence = 0

function visible(value: string, max: number) {
  return typeof value === 'string' && value.length > 0 && value.length <= max && !/[^\x21-\x7e]/.test(value)
}

/** One scope per user-approved action. Never cache a session, bearer or
 * the server's instructions, and never replace the caller-approved URL. */
class Channel {
  private readonly budget = { left: 4 * 1024 * 1024 }
  private session?: string
  private readonly url: string
  private readonly token?: string
  readonly probe: boolean
  version: string
  attempted = false

  constructor(
    target: Endpoint,
    private transport: McpTransport,
    private signal: AbortSignal,
  ) {
    this.url = target.url
    this.token = target.token
    this.probe = target.version === undefined
    this.version = this.probe ? modern : target.version!
    if (!this.url || (this.version !== modern && this.version !== legacy))
      throw new WireError('MCP 地址或协议版本不可用，请重新读取工具列表。')
    if (this.token !== undefined && this.token !== '' && !visible(this.token, 8192))
      throw new WireError('MCP 令牌格式无效，请核对后继续。')
  }

  get secrets() {
    return secretsFor(this.token, this.session)
  }

  private headers(method?: Method, name?: string) {
    const headers: Record<string, string> = {}
    if (this.token) headers.Authorization = 'Bearer ' + this.token
    if (method) {
      headers['Content-Type'] = 'application/json'
      headers.Accept = 'application/json, text/event-stream'
    }
    if (method !== 'initialize') headers['MCP-Protocol-Version'] = this.version
    if (this.session) headers['MCP-Session-Id'] = this.session
    if (method && this.version === modern) {
      headers['Mcp-Method'] = method
      if (method === 'tools/call') headers['Mcp-Name'] = name!
    }
    return headers
  }

  private async post(method: Method, params: ObjectValue, probe = false) {
    check(this.signal)
    if (this.budget.left <= 0) throw new WireError('MCP 响应累计超过容量限制。')
    const notice = method === 'notifications/initialized'
    const id = notice ? 0 : ++sequence
    const body = JSON.stringify({
      jsonrpc: '2.0',
      method,
      ...(!notice && { id, params: this.version === modern ? { ...params, _meta: metadata } : params }),
    })
    if (body.length > maxRequest || new TextEncoder().encode(body).length > maxRequest)
      throw new WireError('MCP 请求超过 256 KiB，请缩短参数。')
    const request: Request = {
      mcp: true,
      stream: true,
      method: 'POST',
      url: this.url,
      headers: this.headers(method, params.name as string | undefined),
      body,
    }
    if (method === 'tools/call') this.attempted = true
    return exchange(
      request,
      this.transport,
      this.signal,
      this.budget,
      async (reply, chunks): Promise<ObjectValue> => {
        if (notice) {
          if (reply.status !== 202) throw new WireError('旧版 MCP 服务未确认初始化通知。')
          for await (const chunk of chunks) {
            if (chunk.length) throw new WireError('旧版 MCP 初始化通知返回了意外的内容。')
          }
          return {}
        }
        const result = await response(reply, chunks, id, probe)
        if (method === 'initialize') {
          if (result.protocolVersion !== legacy) throw new WireError('MCP 服务未确认兼容版本 2025-11-25。')
          const session = header(reply, 'MCP-Session-Id')
          if (session !== undefined && !visible(session, 1024))
            throw new WireError('旧版 MCP 的会话标识无效，已停止。')
          this.session = session
          if (!object(result.capabilities) || !object(result.capabilities.tools))
            throw new WireError('旧版 MCP 服务未声明工具能力。')
        }
        return result
      },
    )
  }

  async initialize() {
    this.version = legacy
    await this.post('initialize', { protocolVersion: legacy, clientInfo, capabilities: {} })
    await this.post('notifications/initialized', {})
  }

  async list() {
    if (this.version === legacy) await this.initialize()
    const tools: McpDefinition[] = []
    let ignored = 0
    const names = new Set<string>(),
      cursors = new Set<string>()
    let cursor: string | undefined
    for (let page = 0; page < 24; page++) {
      let result: ObjectValue
      try {
        result = await this.post('tools/list', cursor ? { cursor } : {}, this.probe && !page)
      } catch (error) {
        if (!(error instanceof LegacyRequired) || !this.probe || page) throw error
        // Only the first discovery POST may fall back. Never probe a call.
        await this.initialize()
        result = await this.post('tools/list', {})
      }
      if (!Array.isArray(result.tools)) throw new WireError('MCP 服务未返回有效的工具列表。')
      if (names.size + result.tools.length > 512) throw new WireError('MCP 工具列表超过 512 项。')
      const secrets = this.secrets
      for (const row of result.tools) {
        const tool = definition(row, secrets)
        if (names.has(tool.name)) throw new WireError('MCP 列表出现重名工具，未加载目录。')
        names.add(tool.name)
        if (validName(tool.name)) tools.push(tool)
        else ignored++
      }
      const next = result.nextCursor
      if (next === undefined || next === null)
        return { version: this.version, tools, ...(ignored && { ignored }) }
      if (typeof next !== 'string' || !next || next.length > 4096 || cursors.has(next))
        throw new WireError('MCP 分页标识无效或重复，未加载不完整的目录。')
      protect(secrets, next)
      cursors.add(next)
      cursor = next
    }
    throw new WireError('MCP 工具列表超过 24 页，未加载不完整的目录。')
  }

  async call(tool: McpDefinition, args: ObjectValue) {
    if (this.probe) throw new WireError('请先读取 MCP 工具列表，确认协议版本。')
    const params = callParams(tool, args, this.secrets)
    if (this.version === legacy) await this.initialize()
    // Never re-list, negotiate another version, or repeat a side effect.
    const result = await this.post('tools/call', params)
    return output(result, this.secrets)
  }

  async close() {
    if (this.signal.aborted) this.session = undefined
    if (!this.session) return
    const request: Request = {
      mcp: true,
      stream: true,
      url: this.url,
      method: 'DELETE',
      headers: this.headers(),
    }
    this.session = undefined
    const controller = new AbortController()
    const stop = () => controller.abort()
    const timer = setTimeout(stop, 1000)
    this.signal.addEventListener('abort', stop, { once: true })
    try {
      // Servers may reject DELETE. Never turn a completed call into a retry.
      await exchange(request, this.transport, controller.signal, this.budget, async () => undefined)
    } catch {
      // Best effort, without another request or exposing server details.
    } finally {
      clearTimeout(timer)
      this.signal.removeEventListener('abort', stop)
    }
  }
}

async function once<T>(
  target: Endpoint,
  transport: McpTransport,
  signal: AbortSignal,
  action: (channel: Channel) => Promise<T>,
) {
  check(signal)
  let channel: Channel | undefined
  try {
    channel = new Channel(target, transport, signal)
    try {
      return await action(channel)
    } finally {
      await channel.close()
      check(signal)
    }
  } catch (error) {
    if (signal.aborted && channel?.attempted)
      throw new DOMException('已停止等待 MCP 工具。请核对远端执行情况，避免重复操作。', 'AbortError')
    check(signal)
    const reason =
      error instanceof WireError && error.message ? error.message : 'MCP 通信中断，请检查服务状态。'
    throw new Error(reason + (channel?.attempted ? ' 请先核对远端执行情况，避免重复操作。' : ''))
  }
}

export function listRemote(
  target: Endpoint,
  transport: McpTransport,
  signal: AbortSignal,
): Promise<{ version: string; tools: McpDefinition[]; ignored?: number }> {
  return once(target, transport, signal, (channel) => channel.list())
}

export function callRemote(
  target: Endpoint,
  tool: McpDefinition,
  args: Record<string, unknown>,
  transport: McpTransport,
  signal: AbortSignal,
): Promise<{ text: string; ok: boolean }> {
  return once(target, transport, signal, (channel) => channel.call(tool, args))
}
