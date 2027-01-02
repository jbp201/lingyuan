import { createServer } from 'node:http'
import { publicSources } from './sources.mjs'

const version = '2026-07-28'
const previous = '2025-11-25'
const serverInfo = { name: 'lingyuan-public', version: '1.2.0' }
const maxBody = 16 * 1024
const cache = { ttlMs: 60_000, cacheScope: 'public' }
const discovery = {
  resultType: 'complete',
  supportedVersions: [version, previous],
  capabilities: { tools: {} },
  ...cache,
  _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
}
const inputSchema = {
  type: 'object',
  properties: {
    query: { type: 'string', description: '一个或多个关键词，用空格分隔。', minLength: 1, maxLength: 120 },
  },
  required: ['query'],
  additionalProperties: false,
}
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}
const tools = [
  {
    name: 'find_skills',
    title: '查找灵元技能',
    description: '查找灵元内置技能和市场扩展，返回名称、斜杠命令和用途，标明哪些需要安装。',
    inputSchema,
    annotations,
  },
  {
    name: 'search_manual',
    title: '查询灵元手册',
    description: '按关键词查找灵元使用手册中的操作步骤，返回章节标题、站内链接和原文摘录。',
    inputSchema,
    annotations,
  },
]

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const only = (value, keys) => Object.keys(value).every((key) => keys.includes(key))
const label = (value) => typeof value === 'string' && !!value.trim()

function send(res, status, data, extra = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  })
  res.end(JSON.stringify(data))
}

function error(res, status, id, code, message, data) {
  send(res, status, { jsonrpc: '2.0', id, error: { code, message, data } })
}

function accepts(header) {
  const types = new Set()
  for (const range of (header || '').toLowerCase().split(',')) {
    const [type, ...params] = range.split(';').map((s) => s.trim())
    const quality = params
      .find((s) => /^q\s*=/.test(s))
      ?.split('=')[1]
      .trim()
    if (quality !== undefined && (!/^(?:0\.\d{1,3}|1(?:\.0{0,3})?)$/.test(quality) || !Number(quality)))
      continue
    types.add(type)
  }
  return types.has('application/json') && types.has('text/event-stream')
}

function legacyRequest(headers, method, params) {
  // Neither missing headers nor malformed modern metadata are a version
  // negotiation. Only initialize may arrive without a version header.
  if ('mcp-method' in headers || 'mcp-name' in headers) return false
  const meta = params._meta
  if (meta && Object.keys(meta).some((key) => key.startsWith('io.modelcontextprotocol/'))) return false
  return (
    headers['mcp-protocol-version'] === previous ||
    (method === 'initialize' && !('mcp-protocol-version' in headers))
  )
}

const validClient = (info) => object(info) && label(info.name) && label(info.version)

async function dispatch(req, res, body, sources) {
  if (
    !object(body) ||
    body.jsonrpc !== '2.0' ||
    !label(body.method) ||
    ('params' in body && !object(body.params)) ||
    (body.params?._meta !== undefined && !object(body.params._meta)) ||
    !only(body, ['jsonrpc', 'method', 'id', 'params'])
  )
    return error(res, 400, null, -32600, 'Invalid Request')

  const { id, method, params = {} } = body
  const headers = req.headers
  const legacy = legacyRequest(headers, method, params)
  if (legacy && id === undefined && method === 'notifications/initialized' && only(params, ['_meta'])) {
    res.writeHead(202, { 'Cache-Control': 'no-store' })
    return res.end()
  }
  if (!Number.isSafeInteger(id) && typeof id !== 'string')
    return error(res, 400, null, -32600, 'Invalid Request')
  const invalid = () => error(res, 200, id, -32602, 'Invalid params')
  const result = (value) => send(res, 200, { jsonrpc: '2.0', id, result: value })
  if (legacy) {
    if (method === 'initialize') {
      if (
        !only(params, ['_meta', 'protocolVersion', 'clientInfo', 'capabilities']) ||
        !validClient(params.clientInfo) ||
        !object(params.capabilities) ||
        !label(params.protocolVersion)
      )
        return invalid()
      return result({ protocolVersion: previous, capabilities: { tools: {} }, serverInfo })
    }
    if (method === 'ping') return only(params, ['_meta']) ? result({}) : invalid()
  } else {
    const meta = params._meta
    const protocol = meta?.['io.modelcontextprotocol/protocolVersion']
    if (
      headers['mcp-method'] !== method ||
      !label(protocol) ||
      headers['mcp-protocol-version'] !== protocol ||
      (method === 'tools/call'
        ? !label(params.name) || headers['mcp-name'] !== params.name
        : 'mcp-name' in headers)
    )
      return error(res, 400, id, -32020, 'MCP header mismatch')
    if (protocol !== version)
      return error(res, 400, id, -32022, 'Unsupported protocol version', {
        supported: discovery.supportedVersions,
        ...(/^\d{4}-\d{2}-\d{2}$/.test(protocol) && { requested: protocol }),
      })
    if (
      !validClient(meta['io.modelcontextprotocol/clientInfo']) ||
      !object(meta['io.modelcontextprotocol/clientCapabilities'])
    )
      return invalid()
    if (method === 'server/discover') return only(params, ['_meta']) ? result(discovery) : invalid()
  }
  if (method === 'tools/list') {
    if (!only(params, ['_meta'])) return invalid()
    return result(legacy ? { tools } : { resultType: 'complete', tools, ...cache })
  }
  if (method !== 'tools/call') return error(res, 200, id, -32601, 'Method not found')

  const args = params.arguments
  if (
    !only(params, ['_meta', 'name', 'arguments']) ||
    !tools.some((tool) => tool.name === params.name) ||
    !object(args) ||
    !only(args, ['query']) ||
    !label(args.query) ||
    !args.query.isWellFormed() ||
    Array.from(args.query).length > 120
  )
    return invalid()
  const reply = (text, isError) =>
    result({ ...(!legacy && { resultType: 'complete' }), content: [{ type: 'text', text }], isError })
  try {
    return reply(await sources[params.name](args.query), false)
  } catch {
    return reply('公开资料暂时不可用，请稍后再试。', true)
  }
}

async function handle(req, res, sources) {
  // Never forward, log or reflect headers, request arguments or parser errors.
  const reject = (status, allow) => {
    req.resume()
    send(res, status, { ok: false }, { Connection: 'close', ...(allow && { Allow: allow }) })
  }
  const headers = req.headers
  if ('origin' in headers && headers.origin !== 'https://tonkenbyg.com') return reject(403)
  const privateHeader =
    /^(?:cookie|set-cookie|authorization|proxy-authorization|mcp-session-id|mcp-param-.*|x-mcp-.*|(?:x-)?(?:api-key|(?:auth-|access-)?token))$/
  if (Object.keys(headers).some((name) => privateHeader.test(name))) return reject(403)
  if (Number(headers['content-length']) > maxBody) return reject(413)
  if (req.url === '/healthz') {
    if (req.method !== 'GET') return reject(405, 'GET')
    if ('transfer-encoding' in headers || Number(headers['content-length']) > 0) return reject(400)
    try {
      return send(res, 200, { ok: true, ...(await sources.counts()) })
    } catch {
      return send(res, 503, { ok: false })
    }
  }
  if (req.url !== '/mcp') return reject(404)
  if (req.method !== 'POST') return reject(405, 'POST')
  if (
    req.headersDistinct['content-type']?.length !== 1 ||
    !/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-?8|"utf-?8"))?$/i.test(headers['content-type']) ||
    ('content-encoding' in headers && headers['content-encoding'] !== 'identity')
  )
    return reject(415)
  if (!accepts(headers.accept)) return reject(406)
  const chunks = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > maxBody) return reject(413)
    chunks.push(chunk)
  }
  let body
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    return error(res, 400, null, -32700, 'Parse error')
  }
  return dispatch(req, res, body, sources)
}

export function createService() {
  const sources = publicSources(process.env.LINGYUAN_PUBLIC || '/public')
  const server = createServer(
    {
      maxHeaderSize: 16 * 1024,
      requestTimeout: 15_000,
      headersTimeout: 10_000,
      connectionsCheckingInterval: 1000,
    },
    (req, res) => {
      handle(req, res, sources).catch(() => {
        if (!res.destroyed && !res.headersSent) error(res, 500, null, -32603, 'Internal error')
      })
    },
  )
  server.maxRequestsPerSocket = 100
  return server
}

if (import.meta.main) createService().listen(8092, '0.0.0.0')
