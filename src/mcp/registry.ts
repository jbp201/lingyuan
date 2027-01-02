import { scope, toast, useStoreStatus } from '../core/app'
import { readData, writeData } from '../core/storage'
import { platform, isDesktop } from '../platform'
import { maskText, sensitiveParts } from '../shared/credential-preview'
import { describeTool } from './schema'
import { caption } from './schema-guard'
import { officialTools } from './names'
import { listRemote, type McpDefinition, type Endpoint } from './wire'
import { clearPicked, destination, picked, sameTarget, usePicked, type Picked } from './selection'
import type { ManagerAPI, Service, Setup, Catalog, ListedTool } from './view-model'

type Stored = {
  id: string
  rev: string
  label: string
  url: string
  version: string
  tools: McpDefinition[]
  secret?: string
  ignored: number
}
type Trial = { key: string; data: Stored; token: string; input: Setup }
const index = (owner: string) => 'mcp-services-v1/' + owner
const slot = (owner: string, secret: string) => owner + '.ly.mcp.' + secret
const uuid = () => crypto.randomUUID()
const loaded = (owner: string) => readData<Stored[]>(index(owner), [])
const serviceChanged = () => Error('服务已更新。请重新选择工具。')
function current(owner: string) {
  if (platform.kind === 'browser') throw Error('请在灵元 Windows 或 Android 客户端连接工具服务。')
  if (scope() !== owner || !useStoreStatus.getState().ready) throw Error('账号已切换，请重新打开工具服务。')
}

function cleanUrl(raw: string) {
  const text = raw.trim()
  if (!text || text.length > 2048 || /[\s\\?#]/u.test(text) || sensitiveParts(text).length)
    throw Error('请填写不含账号、密钥或查询参数的服务地址。')
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw Error('请填写完整的服务地址。')
  }
  if (url.username || url.password || url.port === '0' || !/^https?:\/\//iu.test(text))
    throw Error('请核对工具服务的地址。')
  if (
    url.protocol === 'http:' &&
    isDesktop &&
    /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[0-9]{1,5}(?:\/|$)/iu.test(text) &&
    (url.port || /:0*80(?:\/|$)/.test(text))
  )
    return url.port ? url.href : 'http://' + url.hostname + ':80' + url.pathname
  if (
    url.protocol !== 'https:' ||
    /^(?:localhost|127\.|169\.254\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[::1\])/iu.test(
      url.hostname,
    )
  )
    throw Error(isDesktop ? '使用公网 HTTPS，或带端口的本机 HTTP 地址。' : '手机仅支持公网 HTTPS 服务。')
  return url.href
}

async function credential(owner: string, row: Stored) {
  current(owner)
  if (!row.secret) return ''
  const value = await platform.readSecret(slot(owner, row.secret))
  current(owner)
  if (value) {
    const data = JSON.parse(value)
    if (data?.url === row.url && typeof data.token === 'string' && data.token) return data.token as string
  }
  throw Error('未找到此地址的访问令牌，请重新填写。')
}
const visible = (tool: McpDefinition): ListedTool => {
  try {
    const parsed = describeTool(tool)
    return {
      name: tool.name,
      title: caption(tool.title, 55) || undefined,
      description: parsed.description.replace(/^外部工具用途（服务方提供）· /u, ''),
    }
  } catch (e) {
    return {
      name: tool.name,
      description: '',
      problem: e instanceof Error ? maskText(e.message).slice(0, 196) : '暂不支持这项工具参数。',
    }
  }
}
function summary(row: Stored): Service {
  return {
    id: row.id,
    rev: row.rev,
    label: row.label,
    url: row.url,
    version: row.version,
    hasToken: !!row.secret,
    tools: row.tools.map(visible),
    ignored: row.ignored,
  }
}
function unchanged(rows: Stored[], state: { id?: string; rev?: string }) {
  if (!state.id) return
  const previous = rows.find((r) => r.id === state.id)
  if (!previous || previous.rev !== state.rev) throw serviceChanged()
  return previous
}
let writing = false
async function change<T>(fn: () => Promise<T>) {
  if (writing) throw Error('正在保存，请稍后再试。')
  writing = true
  try {
    return await fn()
  } finally {
    writing = false
  }
}
async function forget(owner: string, secret?: string) {
  if (secret) await platform.writeSecret(slot(owner, secret), null)
}
async function persist(owner: string, data: Stored[], old?: Stored) {
  current(owner)
  await writeData(index(owner), data)
  if (old && usePicked.getState().choice?.id === old.id) clearPicked()
  if (old?.secret)
    await forget(owner, old.secret).catch(() => {
      if (scope() === owner) toast('服务已更新，移除旧令牌时遇到问题。', 'alert')
    })
}
export async function connected(choice: Picked): Promise<Endpoint> {
  const owner = choice.target.owner
  current(owner)
  const saved = unchanged(await loaded(owner), choice)
  if (!saved || cleanUrl(saved.url) !== saved.url) throw serviceChanged()
  const token = await credential(owner, saved)
  current(owner)
  return { url: saved.url, version: saved.version, token: token || undefined }
}

/** The visible dialog owns the uncommitted credentials. Only an explicit
 * Save can exchange this in-memory ticket for an encrypted local entry. */
export function manager(close: () => void): ManagerAPI {
  const owner = scope()
  const target = destination()
  const currentPick = picked(target?.page === 'code')
  let known: Stored[] = []
  let sequence = 0
  let trial: Trial | undefined
  const check = () => current(owner)
  return {
    desktop: isDesktop,
    active: currentPick ? { id: currentPick.id, names: currentPick.tools.map((t) => t.name) } : undefined,
    async list() {
      check()
      known = await loaded(owner)
      check()
      return known.map(summary)
    },
    async discover(input, signal): Promise<Catalog> {
      check()
      trial = undefined
      const turn = ++sequence
      const url = cleanUrl(input.url)
      const prior = unchanged(known, input)
      const label = input.label.trim() || new URL(url).host
      if (
        label.length > 50 ||
        sensitiveParts(label).length ||
        /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(label)
      )
        throw Error('请填写 50 个字以内的服务名称，不要包含密钥。')
      const explicit = input.token.trim().replace(/^Bearer\s+/i, '')
      if (explicit && !/^[\x21-\x7e]{1,8192}$/u.test(explicit)) throw Error('访问令牌不应包含空白或换行。')
      if (prior?.secret && !explicit && !input.forget && url !== prior.url)
        throw Error('地址已变更。请重新填写令牌，或选择不使用令牌。')
      const token =
        explicit || (!input.forget && prior && prior.url === url ? await credential(owner, prior) : '')
      if (url === officialTools.url && token) throw Error('灵元工具服务无需访问令牌，请清空后重试。')
      if (token && label.includes(token)) throw Error('请不要把访问令牌用作名称。')
      check()
      signal.throwIfAborted()
      const result = await listRemote(
        { url, token: token || undefined, version: input.protocol === 'auto' ? undefined : input.protocol },
        platform.transport,
        AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      )
      signal.throwIfAborted()
      check()
      if (sequence !== turn) throw serviceChanged()
      const data: Stored = {
        id: prior?.id ?? uuid(),
        rev: uuid(),
        url,
        label,
        version: result.version,
        tools: result.tools,
        ignored: result.ignored ?? 0,
      }
      trial = { key: uuid(), data, token, input: { ...input } }
      return {
        url,
        version: data.version,
        tools: data.tools.map(visible),
        ignored: data.ignored,
        ticket: trial.key,
      }
    },
    save: (input, ticket) =>
      change(async () => {
        check()
        const draft = trial
        if (
          !draft ||
          draft.key !== ticket ||
          draft.data.url !== cleanUrl(input.url) ||
          draft.input.id !== input.id ||
          draft.input.rev !== input.rev ||
          draft.input.token !== input.token ||
          !!draft.input.forget !== !!input.forget ||
          draft.input.protocol !== input.protocol
        )
          throw Error('请按当前设置重新读取工具。')
        const rows = await loaded(owner)
        const prior = unchanged(rows, input)
        const label = input.label.trim() || new URL(draft.data.url).host
        if (
          label.length > 50 ||
          sensitiveParts(label).length ||
          /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(label) ||
          (draft.token && label.includes(draft.token))
        )
          throw Error('请核对服务名称。')
        const next: Stored = { ...draft.data, label, secret: draft.token ? uuid() : undefined }
        if (rows.some((s) => s.id !== next.id && s.label === label))
          throw Error('已有同名服务，请换个名称。')
        const updated = [next, ...rows.filter((s) => s.id !== next.id)]
        check()
        if (next.secret)
          await platform.writeSecret(
            slot(owner, next.secret),
            JSON.stringify({ url: next.url, token: draft.token }),
          )
        try {
          await persist(owner, updated, prior)
        } catch (err) {
          await forget(owner, next.secret).catch(() => {})
          throw err
        }
        trial = undefined
        known = updated
        return summary(next)
      }),
    remove: (item) =>
      change(async () => {
        const rows = await loaded(owner)
        const old = unchanged(rows, item)
        const next = rows.filter((s) => s.id !== item.id)
        await persist(owner, next, old)
        known = next
        if (trial?.data.id === item.id) trial = undefined
      }),
    use: target
      ? (item, names) => {
          check()
          const selected = unchanged(known, item)
          if (!sameTarget(target) || !selected) throw Error('对话已切换，请在目标对话重新选择。')
          const tools = selected.tools.filter((tool) => names.includes(tool.name))
          if (tools.length !== names.length || !tools.length || tools.length > 6)
            throw Error('一次请选择 1 至 6 个工具。')
          const size = tools.reduce((sum, tool) => sum + JSON.stringify(describeTool(tool)).length, 0)
          if (size > 32000) throw Error('所选工具的参数说明太长，请减少选择。')
          usePicked.setState({
            choice: { target, id: selected.id, rev: selected.rev, label: selected.label, tools },
          })
          close()
        }
      : undefined,
    clear: currentPick
      ? () => {
          clearPicked()
          close()
        }
      : undefined,
  }
}
