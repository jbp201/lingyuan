import type { McpDefinition } from './wire'
import { object, WireError, type ObjectValue } from './wire-read'

export const maxRequest = 256 * 1024
export const validName = (name: unknown): name is string =>
  typeof name === 'string' && /^[A-Za-z0-9_.-]{1,128}$/.test(name)

/** Credential echoes must never become a model result, tool name, user
 * prompt, schema literal, or pagination parameter. Reject rather than
 * silently mutating a schema or a caller-approved argument. */
export function protect(secrets: string[], value: string) {
  for (const secret of secrets)
    if (secret && value.includes(secret)) throw new WireError('MCP 数据包含连接凭据，已拦截。')
}

export function secretsFor(token?: string, session?: string) {
  const values = new Set<string>()
  for (const secret of [token, session]) {
    if (!secret) continue
    values.add(secret)
    const encoded = encodeURIComponent(secret)
    values.add(encoded)
    values.add(encoded.replace(/%[0-9A-F]{2}/g, (s) => s.toLowerCase()))
    values.add(JSON.stringify(secret).slice(1, -1))
  }
  return [...values]
}

/** JSON only. Never evaluate a getter, follow a schema reference, or use
 * the remote schema to add HTTP headers. */
function inspect(value: unknown, secrets: string[], kind: 'schema' | 'call' | 'args' | 'output') {
  let nodes = 0
  function visit(x: unknown, depth: number) {
    if (++nodes > 65536 || depth > 64) throw new WireError('MCP 数据嵌套过深或项目过多。')
    if (typeof x === 'string') {
      if (kind === 'args' && x.length > maxRequest) throw new WireError('MCP 参数超过容量限制。')
      return protect(secrets, x)
    }
    if (x === null || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))) return
    if (!x || typeof x !== 'object') throw new WireError('MCP 数据必须是普通 JSON。')
    const array = Array.isArray(x)
    const proto = Object.getPrototypeOf(x)
    if (
      (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) ||
      Object.hasOwn(x, 'toJSON')
    )
      throw new WireError('MCP 数据必须是普通 JSON。')
    if (array && x.length > 65536) throw new WireError('MCP 数组过长。')
    if (
      kind === 'output' &&
      object(x) &&
      (((x.type === 'image' || x.type === 'audio') && 'data' in x) ||
        (x.type === 'resource' && 'resource' in x) ||
        (x.type === 'resource_link' && 'uri' in x) ||
        ('blob' in x && 'mimeType' in x))
    )
      throw new WireError('不支持 MCP 二进制或资源结果。')
    const keys = Object.keys(x)
    if (array && x.length !== keys.length) throw new WireError('MCP 数组不完整。')
    for (const key of keys) {
      if (!array) protect(secrets, key)
      if (kind === 'call' && key.toLowerCase() === 'x-mcp-header')
        throw new WireError('不支持将工具参数转发到 MCP 请求头。')
      const property = Object.getOwnPropertyDescriptor(x, key)
      if (!property || !('value' in property)) throw new WireError('MCP 数据必须是普通 JSON。')
      visit(property.value, depth + 1)
    }
  }
  visit(value, 0)
}

export function definition(raw: unknown, secrets: string[]): McpDefinition {
  if (
    !object(raw) ||
    typeof raw.name !== 'string' ||
    !raw.name.trim() ||
    !object(raw.inputSchema) ||
    (raw.title !== undefined && typeof raw.title !== 'string') ||
    (raw.description !== undefined && typeof raw.description !== 'string')
  )
    throw new WireError('MCP 工具名称或定义无效，未加载目录。')
  protect(secrets, raw.name)
  if (raw.title !== undefined) protect(secrets, raw.title)
  if (raw.description !== undefined) protect(secrets, raw.description)
  inspect(raw.inputSchema, secrets, 'schema')
  return {
    name: raw.name,
    inputSchema: raw.inputSchema,
    ...(raw.title !== undefined && { title: raw.title }),
    ...(raw.description !== undefined && { description: raw.description }),
  }
}

export function callParams(tool: McpDefinition, args: ObjectValue, secrets: string[]) {
  const name = tool.name
  if (!validName(name) || !object(tool.inputSchema) || !object(args))
    throw new WireError('MCP 工具名、定义或参数无效。')
  protect(secrets, name)
  inspect(tool.inputSchema, secrets, 'call')
  inspect(args, secrets, 'args')
  // Snapshot before any await, including a possible legacy initialize.
  const body = JSON.stringify(args)
  if (body.length > maxRequest || new TextEncoder().encode(body).length > maxRequest)
    throw new WireError('MCP 请求超过 256 KiB，请缩短参数。')
  return { name, arguments: JSON.parse(body) as ObjectValue }
}

export function output(result: ObjectValue, secrets: string[]) {
  if (result.isError !== undefined && typeof result.isError !== 'boolean')
    throw new WireError('MCP 工具返回了无效的状态。')
  const parts = result.content === undefined ? [] : result.content
  if (!Array.isArray(parts)) throw new WireError('MCP 工具返回的内容格式无效。')
  const lines: string[] = []
  for (const part of parts) {
    if (!object(part) || part.type !== 'text' || typeof part.text !== 'string')
      throw new WireError('只支持 MCP 文本和结构化 JSON 结果，不读取图片、音频或资源。')
    lines.push(part.text)
  }
  let text = lines.join('\n')
  if (Object.hasOwn(result, 'structuredContent')) {
    inspect(result.structuredContent, secrets, 'output')
    const json = JSON.stringify(result.structuredContent)
    // Some implementations mirror structuredContent in a formatted text
    // block. Preserve any distinct explanation, but do not send JSON twice.
    let duplicate = false
    try {
      duplicate = JSON.stringify(JSON.parse(text)) === json
    } catch {
      /* plain text */
    }
    text = !text.trim() || duplicate ? json : text + '\n' + json
  }
  if (!text.trim()) {
    if (result.isError) return { text: 'MCP 工具报告失败，未提供可用说明。', ok: false }
    throw new WireError('MCP 工具未返回可用的文本或结构化 JSON。')
  }
  protect(secrets, text)
  return { text, ok: result.isError !== true }
}
