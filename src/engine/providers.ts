import type { DirectRoute, EngineOptions, Protocol, Route } from './contracts'
import { check, EngineError, jsonRequest, object, rows, str } from './common'
import { STATION_ORIGIN } from './station-session'
import type { Station } from './station'

export const DEEPSEEK_ORIGIN = 'https://api.deepseek.com'
export const DEEPSEEK_MODEL = 'deepseek-flash'
export type Connection = {
  url: string
  headers: Record<string, string>
  key: string
  signal: AbortSignal
  forget?: () => void
}

function privateSlot(route: DirectRoute): string {
  if (route.kind === 'deepseek') return 'ly.deepseek'
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,64}$/.test(route.secretId)) {
    throw new EngineError('自定义服务编号无效。', 'provider_id')
  }
  return 'ly.custom.' + route.secretId
}

function base(route: DirectRoute): string {
  if (route.kind === 'deepseek') return DEEPSEEK_ORIGIN
  let url: URL
  try {
    url = new URL(route.baseUrl)
  } catch {
    throw new EngineError('请填写有效的模型服务地址。', 'address')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new EngineError('请使用不含密钥、账号或查询参数的 HTTPS 服务地址。', 'address')
  }
  const root = url.href.replace(/\/+$/, '')
  return url.pathname === '/' ? root + '/v1' : root
}

function endpoints(route: Route) {
  if (route.kind === 'station') return STATION_ORIGIN + '/v1'
  if (route.kind === 'deepseek' && route.protocol === 'anthropic') return DEEPSEEK_ORIGIN + '/anthropic/v1'
  return base(route)
}
export function modelUrl(route: Route): string {
  let endpoint: string
  switch (route.protocol) {
    case 'chat':
      endpoint = '/chat/completions'
      break
    case 'responses':
      endpoint = '/responses'
      break
    case 'anthropic':
      endpoint = '/messages'
      break
    default:
      throw new EngineError('未选择可用的请求协议。', 'protocol')
  }
  return endpoints(route) + endpoint
}
function auth(key: string, protocol: Protocol): Record<string, string> {
  return protocol === 'anthropic'
    ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : { Authorization: 'Bearer ' + key }
}

export class Providers {
  private readonly leases = new Map<string, AbortController>()
  constructor(
    private readonly host: EngineOptions,
    private readonly station: Station,
  ) {}

  async setApiKey(route: DirectRoute, value: string | null): Promise<void> {
    const slot = privateSlot(route)
    const address = base(route)
    const key = value?.trim()
    if (value !== null && (!key || /[\s\p{Cc}]/u.test(key))) {
      throw new EngineError('请填写有效的 API 密钥。', 'api_key')
    }
    await this.host.writeSecret(slot, key ? JSON.stringify({ address, key }) : null)
    this.leases.get(slot)?.abort(new EngineError('模型密钥已更换。', 'revoked'))
    this.leases.delete(slot)
  }

  private async credential(route: DirectRoute, signal?: AbortSignal) {
    const slot = privateSlot(route)
    const address = base(route)
    let lease = this.leases.get(slot)
    if (!lease) {
      lease = new AbortController()
      this.leases.set(slot, lease)
    }
    const entry = await this.host.readSecret(slot)
    check(signal)
    check(lease.signal)
    let value
    try {
      value = object(entry ? JSON.parse(entry) : null)
    } catch {
      throw new EngineError('无法读取已保存的密钥，请重新设置。', 'api_key')
    }
    // A stored secret never follows a user-edited host or API path.
    return { key: value.address === address ? str(value.key) : '', signal: lease.signal }
  }

  async hasApiKey(route: DirectRoute): Promise<boolean> {
    return !!(await this.credential(route)).key
  }
  async listModels(route: DirectRoute, signal?: AbortSignal): Promise<string[]> {
    const { key } = await this.credential(route, signal)
    if (!key) throw new EngineError('请先为此地址设置 API 密钥。', 'api_key')
    const root = route.kind === 'deepseek' ? DEEPSEEK_ORIGIN : endpoints(route)
    const { data } = await jsonRequest(
      this.host.transport,
      {
        url: root + '/models',
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...auth(key, route.kind === 'deepseek' ? 'chat' : route.protocol),
        },
      },
      signal,
      [key],
    )
    return [
      ...new Set(
        rows(data.data)
          .map((row) => str(row.id))
          .filter(Boolean),
      ),
    ]
  }
  async connect(route: Route, signal: AbortSignal): Promise<Connection> {
    check(signal)
    const url = modelUrl(route)
    const grant =
      route.kind === 'station'
        ? await this.station.acquire(route, signal)
        : await this.credential(route, signal)
    const { key, signal: lease } = grant
    check(signal)
    check(lease)
    if (!key) throw new EngineError('此服务尚未设置密钥，或服务地址已经更改。', 'api_key')
    return { url, headers: auth(key, route.protocol), ...grant }
  }
}
