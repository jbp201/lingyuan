import type {
  EngineOptions,
  LogoutResult,
  NewToken,
  Page,
  StationClient,
  StationLogin,
  StationRoute,
  StationSnapshot,
  TimeRange,
  Token,
  UsagePage,
  UsageQuery,
} from './contracts'
import { availableModels, catalog, tokenIssue } from './catalog'
import { bounded, check, EngineError, num, object, rows, str, strings } from './common'
import { account, listPage, logRow, token, trendPoint } from './station-data'
import { Session, normalizeLogin, publicData, STATION_ORIGIN, STATION_SECRET } from './station-session'

function queryPage(page = 1, size = 20): URLSearchParams {
  return new URLSearchParams({
    p: String(bounded(page, 1, 1, 1_000_000)),
    page_size: String(bounded(size, 20, 1, 100)),
  })
}
function period(input: Partial<TimeRange>): URLSearchParams {
  const end = Math.floor(input.to ?? Date.now() / 1000)
  const start = Math.floor(input.from ?? end - 7 * 86_400)
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end) {
    throw new EngineError('请选择正确的查询时间范围。', 'range')
  }
  return new URLSearchParams({ start_timestamp: String(start), end_timestamp: String(end) })
}
function positiveId(id: number): number {
  if (!Number.isSafeInteger(id) || id <= 0) throw new EngineError('令牌编号无效。', 'token')
  return id
}

function logFilters(query: UsageQuery) {
  const params = period(query)
  params.set('type', String(query.type ?? 0))
  const fields = {
    token_name: query.token,
    group: query.group,
    model_name: query.model,
    request_id: query.requestId,
  }
  for (const [key, value] of Object.entries(fields)) if (value) params.set(key, value)
  return params
}

export class Station implements StationClient {
  private restored = false
  private active?: Session
  private latest?: StationSnapshot
  private updated = 0
  private pending: Promise<void> = Promise.resolve()

  constructor(private readonly host: EngineOptions) {}

  private session(login: StationLogin, accountId?: number, id?: string): Session {
    return new Session(
      login,
      this.host.transport,
      async (session) => {
        if (session === this.active) await this.host.writeSecret(STATION_SECRET, session.encode())
      },
      accountId,
      id,
    )
  }

  private async restore(): Promise<void> {
    if (this.restored) return
    const saved = await this.host.readSecret(STATION_SECRET)
    if (saved) {
      let value
      try {
        value = object(JSON.parse(saved))
      } catch {
        throw new EngineError('已保存的登录信息无法读取，请重新登录。', 'session')
      }
      if (value.origin === STATION_ORIGIN) {
        this.active = this.session(
          normalizeLogin(value.login),
          num(value.accountId) || undefined,
          str(value.id),
        )
      }
    }
    this.restored = true
  }

  // Sequence account switches, rotating cookies and token mutations, never the paid model stream.
  private schedule<T>(work: () => Promise<T>): Promise<T> {
    const operation = this.pending.then(work)
    this.pending = operation.then(
      () => undefined,
      () => undefined,
    )
    return operation
  }
  private async clear(): Promise<void> {
    this.active?.revoke()
    this.active = undefined
    this.latest = undefined
    this.restored = true
    await this.host.writeSecret(STATION_SECRET, null)
  }

  private signed<T>(signal: AbortSignal | undefined, work: (session: Session) => Promise<T>): Promise<T> {
    return this.schedule(async () => {
      check(signal)
      await this.restore()
      const current = this.active
      if (!current) throw new EngineError('请先登录灵元账号。', 'login')
      try {
        return await work(current)
      } catch (error) {
        if (error instanceof EngineError && (error.status === 401 || error.code === 'identity'))
          await this.clear()
        throw error
      }
    })
  }

  private async getTokens(
    session: Session,
    group: string,
    page: number,
    size: number,
    signal?: AbortSignal,
  ): Promise<Page<Token>> {
    const params = queryPage(page, size)
    const response = await session.request('/api/token/?' + params, signal)
    return listPage(response.data, page, size, (row) => token(row, group))
  }

  private async collectTokens(session: Session, group: string, signal?: AbortSignal): Promise<Token[]> {
    const items = new Map<number, Token>()
    for (let page = 1; ; page++) {
      const batch = await this.getTokens(session, group, page, 100, signal)
      const before = items.size
      for (const item of batch.rows) items.set(positiveId(item.id), item)
      if (items.size >= batch.total) return [...items.values()]
      if (items.size === before) throw new EngineError('令牌列表分页不完整，请刷新后重试。', 'pagination')
    }
  }

  private async inspect(session?: Session, signal?: AbortSignal): Promise<StationSnapshot> {
    check(signal)
    const profile = session ? account((await session.request('/api/user/self', signal)).data) : null
    if (session && profile) {
      if (session.accountId && session.accountId !== profile.id)
        throw new EngineError('账号已发生变化，请重新登录。', 'identity')
      session.accountId = profile.id
    }
    const [status, prices, groupInfo, tokens] = await Promise.all([
      publicData(this.host.transport, '/api/status', signal),
      session
        ? session.request('/api/pricing', signal)
        : publicData(this.host.transport, '/api/pricing', signal),
      session?.request('/api/user/self/groups', signal),
      session && profile ? this.collectTokens(session, profile.group, signal) : [],
    ])
    check(signal)
    const settings = catalog(object(status.data), prices, groupInfo ? object(groupInfo.data) : undefined)
    return { ...settings, profile, sessionId: session?.id ?? null, authKind: session?.kind ?? null, tokens }
  }

  private publish(snapshot: StationSnapshot): StationSnapshot {
    for (const before of this.latest?.tokens ?? []) {
      const after = snapshot.tokens.find((row) => row.id === before.id)
      if (
        !after ||
        tokenIssue(after) ||
        before.group !== after.group ||
        before.suffix !== after.suffix ||
        JSON.stringify(before.models) !== JSON.stringify(after.models) ||
        JSON.stringify(before.autoGroups) !== JSON.stringify(after.autoGroups)
      )
        this.active?.revoke(before.id)
    }
    this.latest = snapshot
    this.updated = Date.now()
    return structuredClone(snapshot)
  }

  async login(value: StationLogin, signal?: AbortSignal): Promise<StationSnapshot> {
    const next = this.session(normalizeLogin(value))
    return this.schedule(async () => {
      const snapshot = await this.inspect(next, signal)
      check(signal)
      await this.host.writeSecret(STATION_SECRET, next.encode())
      this.active?.revoke()
      this.active = next
      this.restored = true
      this.latest = undefined
      return this.publish(snapshot)
    })
  }
  logout(): Promise<LogoutResult> {
    this.active?.revoke()
    return this.schedule<LogoutResult>(async () => {
      await this.restore().catch(() => undefined)
      const retiring = this.active
      await this.clear()
      if (!retiring || retiring.kind !== 'web') return 'local'
      try {
        await retiring.logout()
        return 'closed'
      } catch {
        return 'unconfirmed'
      }
    })
  }
  loginDevices(signal?: AbortSignal) {
    return this.signed(signal, (session) => session.loginDevices(signal))
  }
  signOutDevice(handle: string, signal?: AbortSignal) {
    return this.signed(signal, (session) => session.signOutDevice(handle, signal))
  }
  linkSession(signal?: AbortSignal) {
    return this.schedule(async () => {
      check(signal)
      await this.restore()
      if (!this.active) throw new EngineError('请先登录灵元账号。', 'login')
      return this.active.linkSession(signal)
    })
  }
  snapshot(signal?: AbortSignal): Promise<StationSnapshot> {
    return this.schedule(async () => {
      check(signal)
      await this.restore()
      try {
        return this.publish(await this.inspect(this.active, signal))
      } catch (error) {
        if (
          this.active &&
          error instanceof EngineError &&
          (error.status === 401 || error.code === 'identity')
        )
          await this.clear()
        throw error
      }
    })
  }
  private async groupModels(session: Session, group: string, signal?: AbortSignal): Promise<string[]> {
    const data = (await session.request('/api/user/models?' + new URLSearchParams({ group }), signal)).data
    if (!Array.isArray(data)) throw new EngineError('分组模型列表暂时不可用。', 'format')
    return [...new Set(strings(data))]
  }
  models(group: string, signal?: AbortSignal): Promise<string[]> {
    return this.schedule(async () => {
      check(signal)
      await this.restore()
      if (this.active) return this.groupModels(this.active, group, signal)
      const snapshot = this.latest ?? (await this.inspect(undefined, signal))
      return snapshot.models
        .filter((row) => row.groups.includes(group) || row.groups.includes('all'))
        .map((row) => row.name)
    })
  }
  tokens(page = 1, pageSize = 20, signal?: AbortSignal): Promise<Page<Token>> {
    return this.signed(signal, async (session) => {
      const profile =
        this.latest?.profile ?? account((await session.request('/api/user/self', signal)).data)
      return this.getTokens(session, profile.group, page, pageSize, signal)
    })
  }
  createToken(draft: NewToken, signal?: AbortSignal): Promise<void> {
    return this.signed(signal, async (session) => {
      const name = draft.name.trim()
      if (!name || name.length > 50) throw new EngineError('令牌名称长度应为 1 至 50 个字符。', 'token')
      if (draft.quota !== null && (!Number.isSafeInteger(draft.quota) || draft.quota <= 0))
        throw new EngineError('请填写正数额度。', 'token')
      const allowed = object((await session.request('/api/user/self/groups', signal)).data)
      if (!Object.hasOwn(allowed, draft.group)) throw new EngineError('当前账号不可使用此分组。', 'group')
      const selected = [...new Set(draft.models ?? [])]
      if (selected.length) {
        const available = await this.groupModels(session, draft.group, signal)
        if (selected.some((model) => !available.includes(model) || model.includes(',')))
          throw new EngineError('当前分组不支持所选模型。', 'model')
      }
      await session.request('/api/token/', signal, 'POST', {
        name,
        group: draft.group,
        expired_time: draft.expires ?? -1,
        remain_quota: draft.quota ?? 0,
        unlimited_quota: draft.quota === null,
        model_limits_enabled: selected.length > 0,
        model_limits: selected.join(','),
        allow_user_quota_query: false,
      })
      this.updated = 0
    })
  }
  setTokenEnabled(id: number, enabled: boolean, signal?: AbortSignal): Promise<void> {
    return this.signed(signal, async (session) => {
      await session.request('/api/token/?status_only=true', signal, 'PUT', {
        id: positiveId(id),
        status: enabled ? 1 : 2,
      })
      if (!enabled) session.revoke(id)
      this.updated = 0
    })
  }

  usage(query: UsageQuery = {}, signal?: AbortSignal): Promise<UsagePage> {
    return this.signed(signal, async (session) => {
      const params = logFilters(query)
      const page = queryPage(query.page, query.pageSize)
      page.forEach((value, key) => params.set(key, value))
      const result = await session.request('/api/log/self?' + params, signal)
      const list = listPage(result.data, Number(page.get('p')), Number(page.get('page_size')), logRow)
      let stats: UsagePage['stats'] = null
      if (!query.requestId) {
        try {
          const totals = object((await session.request('/api/log/self/stat?' + params, signal)).data)
          if (totals.quota !== undefined)
            stats = { quota: num(totals.quota), rpm: num(totals.rpm), tpm: num(totals.tpm) }
        } catch (error) {
          check(signal)
          if (error instanceof EngineError && error.status === 401) throw error
        }
      }
      return { ...list, stats }
    })
  }
  exportUsage(query: UsageQuery, signal: AbortSignal, progress?: (count: number) => void) {
    return this.signed(signal, (session) => session.exportUsage(logFilters(query), signal, progress))
  }

  spent(range: TimeRange, signal?: AbortSignal) {
    return this.signed(signal, async (session) => {
      const raw = object((await session.request('/api/log/self/stat?' + period(range), signal)).data)
      if (raw.quota == null || !Number.isFinite(Number(raw.quota)))
        throw new EngineError('站点暂时没有返回合计费用。', 'format')
      return Number(raw.quota)
    })
  }

  trend(range: TimeRange, signal?: AbortSignal) {
    return this.signed(signal, async (session) =>
      rows((await session.request('/api/data/self?' + period(range), signal)).data).map(trendPoint),
    )
  }

  /** This method is internal. The public station facade deliberately omits credential access. */
  acquire(route: StationRoute, signal: AbortSignal) {
    return this.signed(signal, async (session) => {
      if (!this.latest || Date.now() - this.updated >= 45_000)
        this.publish(await this.inspect(session, signal))
      const snapshot = this.latest!
      if (
        (route.sessionId && route.sessionId !== session.id) ||
        (route.accountId && session.accountId !== route.accountId)
      ) {
        throw new EngineError('路由属于其他登录会话，请重新选择。', 'identity_changed')
      }
      const token = snapshot.tokens.find((row) => row.id === route.tokenId)
      if (!token || token.group !== route.group) throw new EngineError('所选令牌和分组不匹配。', 'token')
      const issue = tokenIssue(token)
      if (issue) throw new EngineError(issue, 'token')
      const matched = availableModels(snapshot, token, route.protocol).some(
        (model) => model.name === route.model,
      )
      if (!matched || !(await this.groupModels(session, route.group, signal)).includes(route.model)) {
        throw new EngineError('当前分组、令牌或协议不支持此模型。', 'model')
      }
      const key = str(
        object((await session.request('/api/token/' + token.id + '/key', signal, 'POST')).data).key,
      )
      if (!key || /[\s*•]/u.test(key)) throw new EngineError('无法取得令牌，请核对账号权限。', 'token')
      return { key: key.startsWith('sk-') ? key : 'sk-' + key, signal: session.lease(token.id) }
    })
  }
}
