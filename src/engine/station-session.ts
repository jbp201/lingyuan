import type { HttpRequest, LinkSession, StationLogin, Transport } from './contracts'
import { EngineError, check, identifier, jsonRequest, num, object, str } from './common'
import { readLogExport } from './export-log'
import { LoginDirectory } from './login-devices'

export const STATION_ORIGIN = 'https://tonkenbyg.com'
export const STATION_SECRET = 'ly.station'
const refreshName = 'new_api_refresh'

export function normalizeLogin(value: unknown): StationLogin {
  const data = object(value)
  if (data.kind === 'pat') {
    const pat = str(data.pat)
      .trim()
      .replace(/^Bearer\s+/i, '')
    if (!pat || /[\s\p{Cc}]/u.test(pat) || pat.startsWith('sk-')) {
      throw new EngineError('请输入账号访问令牌，模型 API 密钥不能登录账号。', 'login')
    }
    return { kind: 'pat', pat }
  }
  const refresh = str(data.refresh)
  const sid = str(data.sid)
  if (data.kind !== 'web' || !refresh || /[\s;\p{Cc}]/u.test(refresh + sid)) {
    throw new EngineError('未取得有效的网页登录会话。', 'login')
  }
  return { kind: 'web', refresh, sid: sid || undefined }
}

function makeRequest(
  path: string,
  method: HttpRequest['method'],
  headers: Record<string, string>,
  data?: unknown,
): HttpRequest {
  return {
    url: STATION_ORIGIN + path,
    method,
    headers: {
      Accept: 'application/json',
      'Accept-Language': 'zh-CN',
      Origin: STATION_ORIGIN,
      ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  }
}

export async function publicData(transport: Transport, path: string, signal?: AbortSignal) {
  const { data } = await jsonRequest(transport, makeRequest(path, 'GET', {}), signal)
  return data
}

export class Session {
  readonly id: string
  private access = ''
  private expiresAt = 0
  private rotating?: Promise<void>
  private readonly leases = new Map<number, AbortController>()

  constructor(
    private login: StationLogin,
    private readonly transport: Transport,
    private readonly onRotation: (session: Session) => Promise<void>,
    public accountId?: number,
    id?: string,
  ) {
    this.id = id || identifier()
  }

  get kind() {
    return this.login.kind
  }

  encode(): string {
    return JSON.stringify({
      origin: STATION_ORIGIN,
      login: this.login,
      accountId: this.accountId,
      id: this.id,
    })
  }

  private readonly modelKeys = new Map<
    number,
    { key: string; expires: number; timer: ReturnType<typeof setTimeout> }
  >()
  private keyWaitUntil = 0

  private dropKey(id: number) {
    const previous = this.modelKeys.get(id)
    if (!previous) return
    clearTimeout(previous.timer)
    this.modelKeys.delete(id)
  }

  /** Station.acquire serializes lookups and rechecks scope, token, group and model
   * on every turn. This short-lived value never goes in encode() or the UI. */
  async modelKey(id: number, signal: AbortSignal) {
    check(signal)
    let current = this.modelKeys.get(id)
    if (current && current.expires <= Date.now()) {
      this.dropKey(id)
      current = undefined
    }
    if (!current) {
      const blocked = () => {
        const left = Math.max(1, Math.ceil((this.keyWaitUntil - Date.now()) / 1000))
        return new EngineError(
          '站点暂时限制读取模型令牌。本次没有发送给模型，请至少等 ' + left + ' 秒后再尝试。',
          'token_rate',
          429,
          undefined,
          this.keyWaitUntil,
        )
      }
      if (Date.now() < this.keyWaitUntil) throw blocked()
      let raw: string
      try {
        const reply = await this.request('/api/token/' + id + '/key', signal, 'POST')
        check(signal)
        raw = str(object(reply.data).key)
      } catch (error) {
        if (error instanceof EngineError && error.status === 429) {
          this.keyWaitUntil = error.retryAt ?? Date.now() + 60_000
          throw blocked()
        }
        throw error
      }
      if (!raw || /[\s*•\p{Cc}]/u.test(raw))
        throw new EngineError('无法取得令牌，请核对账号权限。', 'token')
      const lifetime = 300_000
      const timer = setTimeout(() => this.dropKey(id), lifetime)
      if (typeof timer === 'object' && 'unref' in timer) timer.unref()
      current = { key: raw.startsWith('sk-') ? raw : 'sk-' + raw, expires: Date.now() + lifetime, timer }
      this.modelKeys.set(id, current)
    }
    const acquired = current
    return {
      key: acquired.key,
      signal: this.lease(id),
      forget: () => {
        if (this.modelKeys.get(id) === acquired) this.dropKey(id)
      },
    }
  }

  private lease(id: number): AbortSignal {
    const existing = this.leases.get(id)
    if (existing) return existing.signal
    const created = new AbortController()
    this.leases.set(id, created)
    return created.signal
  }

  revoke(id?: number): void {
    if (id === undefined) {
      for (const token of this.modelKeys.keys()) this.dropKey(token)
    } else this.dropKey(id)
    for (const [token, controller] of this.leases) {
      if (id === undefined || token === id) {
        controller.abort(new EngineError('账号或令牌已更换，已停止本次任务。', 'revoked'))
        this.leases.delete(token)
      }
    }
  }

  private async webAction(action: 'refresh' | 'logout') {
    if (this.login.kind !== 'web') return
    const credentials: Record<string, string> = { Cookie: refreshName + '=' + this.login.refresh }
    if (this.login.sid) credentials['X-Auth-Session'] = this.login.sid
    const { data, reply } = await jsonRequest(
      this.transport,
      makeRequest('/api/user/auth/' + action, 'POST', credentials),
      undefined,
      [this.login.refresh, this.login.sid ?? ''],
    )
    if (action === 'logout') return
    const bundle = object(data.data)
    const cookie = reply.cookies?.find((line) => line.trim().startsWith(refreshName + '='))
    const refresh = cookie
      ?.trim()
      .split(';', 1)[0]
      .slice(refreshName.length + 1)
    const access = str(bundle.access_token)
    if (!refresh || !access) {
      throw new EngineError('网页登录已失效，请在独立登录窗口重新登录。', 'session', 401)
    }
    this.login = normalizeLogin({
      kind: 'web',
      refresh,
      sid: str(object(bundle.session).sid) || this.login.sid,
    })
    this.access = access
    const expiry = num(bundle.access_expires_at)
    this.expiresAt = expiry > 10_000_000_000 ? expiry : expiry * 1000
    await this.onRotation(this)
  }

  private readonly devices = new LoginDirectory()
  async loginDevices(signal?: AbortSignal) {
    const reply = await this.request('/api/user/sessions', signal)
    check(signal)
    return this.devices.list(reply.data, this.login.kind === 'web' ? this.login.sid : undefined)
  }
  async signOutDevice(handle: string, signal?: AbortSignal) {
    check(signal)
    const sid = this.devices.take(handle, this.login.kind === 'web' ? this.login.sid : undefined)
    try {
      await this.request('/api/user/sessions/' + encodeURIComponent(sid), signal, 'DELETE')
    } catch (error) {
      check(signal)
      if (error instanceof EngineError && error.status === 401)
        throw new EngineError('请重新登录后再管理设备。', 'login', 401)
      throw new EngineError('站点未确认这次退出。请刷新列表核对该设备，再决定是否重试。', 'logout')
    }
  }

  async logout(): Promise<void> {
    this.revoke()
    await this.webAction('logout')
  }

  private async bearer(): Promise<string> {
    if (this.login.kind === 'pat') return this.login.pat
    if (!this.access || this.expiresAt < Date.now() + 45_000) {
      // Token rotation cannot be interrupted between consuming the old cookie and storing its replacement.
      this.rotating ??= this.webAction('refresh').finally(() => {
        this.rotating = undefined
      })
      await this.rotating
    }
    return this.access
  }

  async linkSession(signal?: AbortSignal): Promise<LinkSession> {
    const id = this.accountId
    if (!id) throw new EngineError('请重新登录后连接设备。', 'login')
    const bearer = await this.bearer()
    check(signal)
    const headers: Record<string, string> = {
      Authorization: 'Bearer ' + bearer,
      'New-Api-User': String(id),
    }
    const sid = this.login.kind === 'web' ? this.login.sid : undefined
    if (sid) headers['X-Auth-Session'] = sid
    // Never reuse the cookie-bearing refresh request for the separate device-link service.
    const response = await jsonRequest(
      this.transport,
      makeRequest('/lingyuan/api/v1/session', 'POST', headers, {}),
      signal,
      [bearer, sid ?? ''],
    )
    const result = object(response.data.data)
    const token = str(result.token)
    const expires = num(result.expires)
    if (
      response.data.success !== true ||
      result.userId !== id ||
      !token ||
      token === bearer ||
      (this.login.kind === 'web' && token === this.login.refresh) ||
      /\s/u.test(token) ||
      !Number.isSafeInteger(expires) ||
      expires <= Date.now() / 1000 ||
      expires >= 10_000_000_000
    ) {
      throw new EngineError('设备连接会话无效，请重新连接。', 'link_session')
    }
    return { token, expires, userId: id }
  }

  async exportUsage(params: URLSearchParams, signal: AbortSignal, progress?: (count: number) => void) {
    const send = async (key: string) => {
      check(signal)
      const raw = makeRequest('/api/log/self/export?' + params, 'GET', {
        Authorization: 'Bearer ' + key,
        Accept: 'application/x-ndjson',
      })
      const reply = await this.transport({ ...raw, stream: true }, signal)
      return readLogExport(reply, signal, progress)
    }
    return this.authenticatedRead(send, signal)
  }

  private async authenticatedRead<T>(send: (token: string) => Promise<T>, signal?: AbortSignal) {
    check(signal)
    const initial = await this.bearer()
    try {
      return await send(initial)
    } catch (error) {
      if (!(error instanceof EngineError) || error.status !== 401 || this.login.kind !== 'web') throw error
      check(signal)
      if (initial === this.access) this.expiresAt = 0
      return send(await this.bearer())
    }
  }

  async request(path: string, signal?: AbortSignal, method: HttpRequest['method'] = 'GET', body?: unknown) {
    check(signal)
    const send = async (token: string) => {
      check(signal)
      const request = makeRequest(path, method, { Authorization: 'Bearer ' + token }, body)
      const { data } = await jsonRequest(this.transport, request, signal, [token])
      return data
    }
    return method === 'GET' ? this.authenticatedRead(send, signal) : send(await this.bearer())
  }
}
