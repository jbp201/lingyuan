import { create } from 'zustand'
import {
  createEngine,
  EngineError,
  DEEPSEEK_MODEL,
  availableModels,
  tokenIssue,
  type Protocol,
  type Route,
  type StationLogin,
  type DirectRoute,
  type StationSnapshot,
  type Token,
} from '../engine'
import { platform } from '../platform'
import { data, go, id, openScope, safeError, scope, show, toast, ui, update, useData, warn } from './app'
import { deviceScope, readData, writeData } from './storage'
import type { Binding } from './types'
import { capture, updateBudget } from './receipts'
import { usageRefresh } from './usage-refresh'
import { providerRows } from './provider-models'

const slot = (key: string) => (key === 'ly.station' ? key : scope() + '.' + key)
const base = createEngine({
  transport: platform.transport,
  readSecret: (key) => platform.readSecret(slot(key)),
  writeSecret: (key, value) => platform.writeSecret(slot(key), value),
})
export const engine: typeof base = {
  ...base,
  async run(request, options) {
    const at = Date.now(),
      owner = scope(),
      snapshot = account().snapshot
    const result = await base.run(request, options)
    if (scope() === owner) {
      void capture(result, at, request.route, snapshot).catch(() =>
        toast('本次用量回执未能写入本机。', 'alert'),
      )
      if (request.route.kind === 'station' && snapshot?.profile && snapshot.sessionId) {
        const issue = result.failure?.kind
        if (!['tokenRate', 'rate'].includes(issue ?? ''))
          balances.queue(
            { accountId: snapshot.profile.id, sessionId: snapshot.sessionId },
            !result.rounds.length || issue === 'login' || issue === 'key' || issue === 'quota',
          )
      }
    }
    return result
  },
}
export const directFlash = { kind: 'deepseek', model: DEEPSEEK_MODEL, protocol: 'chat' } as const
export async function inspectModels(route: DirectRoute, value: string, signal?: AbortSignal) {
  let temporary: string | null = null
  const probe = createEngine({
    transport: platform.transport,
    readSecret: async () => temporary,
    writeSecret: async (_, key) => {
      temporary = key
    },
  })
  try {
    await probe.setApiKey(route, value)
    return await probe.listModels(route, signal)
  } finally {
    temporary = null
  }
}
type AccountState = {
  snapshot?: StationSnapshot
  reauth?: boolean
  busy: boolean
  authBusy?: boolean
  signingOut?: boolean
  pendingRemoteLogout?: boolean
  balancePending?: boolean
  balanceRefreshedAt?: number
  error: string
  online: boolean
}
export const useAccount = create<AccountState>(() => ({ busy: false, error: '', online: false }))
export const account = useAccount.getState
const change = useAccount.setState
const balances = usageRefresh(
  ({ accountId, sessionId }) => {
    const { snapshot, reauth, signingOut, authBusy, busy } = account()
    if (
      reauth ||
      signingOut ||
      scope() !== 'account-' + accountId ||
      snapshot?.profile?.id !== accountId ||
      snapshot.sessionId !== sessionId
    )
      return 'retired'
    return busy || authBusy || document.hidden ? 'paused' : 'ready'
  },
  async ({ sessionId }) => {
    const result = await refreshAccount(true)
    return !!result && result === account().snapshot && result.sessionId === sessionId
  },
  (balancePending, refreshed) =>
    change({
      balancePending,
      ...(refreshed ? { balanceRefreshedAt: Date.now() } : {}),
    }),
)
window.addEventListener('lingyuan:scope-leave', () => {
  balances.clear()
  change({ balanceRefreshedAt: undefined })
})
document.addEventListener('visibilitychange', balances.resume)
export function bindingProblem(binding: Binding, s = account().snapshot) {
  const route = binding.route
  if (route.kind !== 'station') return ''
  if (account().reauth && s === account().snapshot) return '登录已过期，请重新登录'
  if (!s?.profile || route.accountId !== s.profile.id) return '请重新登录原账号'
  const token = s.tokens.find((t) => t.id === route.tokenId && t.group === route.group)
  if (!token) return '令牌或分组已变更'
  return (
    tokenIssue(token) ||
    (availableModels(s, token, route.protocol).some((m) => m.name === route.model)
      ? ''
      : '令牌不支持此模型')
  )
}
export function getBinding(id = data().activeBinding) {
  const binding = data().bindings.find((item) => item.id === id)
  return binding && !bindingProblem(binding) ? binding : undefined
}
export function useBinding() {
  return useData((s) => s.bindings.find((b) => b.id === s.activeBinding))
}
export const providerName = (route: Route) =>
  route.kind === 'station' ? route.group : route.kind === 'deepseek' ? 'DeepSeek' : '自定义'
export function modelChip(binding: Binding) {
  const { route, name } = binding
  if (!name) return route.model
  const prefix = providerName(route) + ' · '
  return name.startsWith(prefix) ? name.slice(prefix.length) || route.model : name
}
export function saveProviderModels(
  route: DirectRoute,
  name: string,
  other: string[],
  makeDefault: boolean,
) {
  const { primary, bindings, count } = providerRows(data().bindings, route, name, other, id)
  update((s) => ({ bindings, activeBinding: makeDefault ? primary.id : s.activeBinding }))
  show({ activeDialog: undefined })
  toast(
    count > 1
      ? '已保存 ' + count + ' 个模型，当前为 ' + primary.route.model
      : '已切换到 ' + modelChip(primary),
  )
  return primary
}
export function activate(name: string, route: Route, makeDefault = true) {
  const same = data().bindings.find((b) => JSON.stringify(b.route) === JSON.stringify(route))
  const entry: Binding = {
    id: same?.id || id(),
    route,
    name: name.trim() || same?.name || providerName(route) + ' · ' + route.model,
    created: same?.created ?? Date.now(),
    limits: same?.limits,
  }
  update((s) => ({
    bindings: [entry, ...s.bindings.filter((v) => v.id !== entry.id)],
    activeBinding: makeDefault ? entry.id : s.activeBinding,
  }))
  show({ activeDialog: undefined })
  toast('已启用 ' + entry.name)
  return entry
}
export function stationBinding(s: StationSnapshot, token: Token, model: string, protocol: Protocol): Route {
  if (!s.profile || !s.sessionId) throw new Error('请先登录灵元')
  const issue = tokenIssue(token)
  if (issue) throw new Error(issue)
  if (!availableModels(s, token, protocol).some((m) => m.name === model))
    throw new Error('当前令牌不能使用此模型和协议')
  return {
    kind: 'station',
    model,
    protocol,
    tokenId: token.id,
    group: token.group,
    accountId: s.profile.id,
    sessionId: s.sessionId,
  }
}
export function chooseRoute() {
  const bind = getBinding()
  if (!bind) {
    show({ activeDialog: account().snapshot?.profile || data().bindings.length ? 'route' : 'api' })
    return
  }
  return bind
}
async function apply(snapshot: StationSnapshot) {
  const next = snapshot.profile ? 'account-' + snapshot.profile.id : 'guest'
  if (next !== scope()) await openScope(next)
  if (snapshot.profile) {
    const restored = data().bindings.map((binding) => {
      const r = binding.route
      if (
        r.kind !== 'station' ||
        r.accountId !== snapshot.profile!.id ||
        r.sessionId === snapshot.sessionId
      )
        return binding
      return { ...binding, route: { ...r, sessionId: snapshot.sessionId || undefined } }
    })
    const active = restored.find((item) => item.id === data().activeBinding)?.route
    const valid =
      !active ||
      active.kind !== 'station' ||
      snapshot.tokens.some(
        (t) =>
          t.id === active.tokenId &&
          t.group === active.group &&
          availableModels(snapshot, t, active.protocol).some((m) => m.name === active.model),
      )
    update({ bindings: restored, activeBinding: valid ? data().activeBinding : '' })
  }
  change({ snapshot, error: '', online: true, reauth: false })
  updateBudget(base.station, snapshot, 600)
  void writeData('directory/' + scope(), snapshot).catch(() => {})
}
let revision = 0
let refreshing: AbortController | undefined
export async function refreshAccount(quiet = false) {
  if (account().authBusy || (account().busy && quiet)) return
  const now = ++revision
  refreshing?.abort()
  const ctl = (refreshing = new AbortController())
  const timer = setTimeout(() => ctl.abort(), 35000)
  change({ busy: true, error: '' })
  try {
    const next = await engine.station.snapshot(ctl.signal)
    if (now === revision) await apply(next)
    return next
  } catch (e) {
    if (now !== revision) return
    if (
      !ctl.signal.aborted &&
      e instanceof EngineError &&
      (e.status === 401 || e.code === 'identity' || e.code === 'session')
    ) {
      const previous = account().snapshot
      change({
        reauth: true,
        online: false,
        error: '登录状态已过期，请重新登录灵元。',
        snapshot: previous ? { ...previous } : undefined,
      })
      if (!quiet) toast('登录状态已过期，重新登录后可继续当前任务。', 'alert')
      return
    }
    const message = ctl.signal.aborted ? '连接超时，暂时使用本机资料。' : safeError(e)
    change({ error: message, online: false })
    if (!quiet) toast(message, 'alert')
  } finally {
    clearTimeout(timer)
    if (now === revision) change({ busy: false })
    balances.resume()
  }
}
export async function init() {
  await openScope(deviceScope())
  const cached = await readData<StationSnapshot | undefined>('directory/' + scope(), undefined).catch(
    () => undefined,
  )
  if (cached) change({ snapshot: cached })
  if (platform.kind !== 'browser') void refreshAccount(true)
}
export async function login(value: StationLogin | 'web', signal?: AbortSignal) {
  if (account().signingOut) return false
  refreshing?.abort()
  const attempt = ++revision
  change({ busy: true, authBusy: true, error: '' })
  const original = ui()
  try {
    const args = value === 'web' ? { kind: 'web' as const, ...(await platform.login()) } : value
    signal?.throwIfAborted()
    if (attempt !== revision) return false
    const snapshot = await engine.station.login(args, signal)
    if (attempt !== revision) return false
    await apply(snapshot)
    if (attempt !== revision) return false
    show({ activeDialog: undefined })
    if (!getBinding()) {
      if (original.draft || original.page === 'link') {
        show({ activeDialog: 'route' })
      } else go('models')
    }
    toast('已登录 ' + (snapshot.profile?.displayName || snapshot.profile?.username || '灵元'))
    return true
  } catch (e) {
    if (signal?.aborted || attempt !== revision) return false
    change({ error: safeError(e) })
    warn(e)
    return false
  } finally {
    if (attempt === revision) change({ busy: false, authBusy: false })
    balances.resume()
  }
}
export async function logout() {
  if (account().signingOut) return
  balances.clear()
  refreshing?.abort()
  ++revision
  change({
    busy: true,
    authBusy: true,
    signingOut: true,
    snapshot: undefined,
    online: false,
    reauth: false,
    error: '',
  })
  try {
    window.dispatchEvent(new Event('lingyuan:sign-out'))
    const [result] = await Promise.all([engine.station.logout(), openScope('guest')])
    if (result === 'unconfirmed') {
      change({ pendingRemoteLogout: true })
      toast('本机已退出，站点未确认。可重新登录，在设置的「登录设备」中核对旧记录。', 'alert')
    } else if (result === 'local') toast('本机已退出。个人访问令牌仍由站点管理。')
    else toast('站点已确认退出。本机资料在重新登录后可用。')
  } catch (e) {
    warn(e)
  } finally {
    change({ busy: false, authBusy: false, signingOut: false })
    if (scope() === 'guest') void refreshAccount(true)
  }
}
export async function removeBinding(binding: Binding) {
  const owner = scope()
  const rest = data().bindings.filter((v) => v.id !== binding.id)
  const { route } = binding
  if (route.kind === 'deepseek' && !rest.some((v) => v.route.kind === 'deepseek'))
    await engine.setApiKey(route, null)
  if (
    route.kind === 'custom' &&
    !rest.some((v) => v.route.kind === 'custom' && v.route.secretId === route.secretId)
  )
    await engine.setApiKey(route, null)
  if (scope() === owner)
    update((s) => ({
      bindings: s.bindings.filter((v) => v.id !== binding.id),
      activeBinding: s.activeBinding === binding.id ? '' : s.activeBinding,
    }))
}
export async function generate(prompt: string, signal: AbortSignal) {
  const binding = chooseRoute()
  if (!binding) throw new Error('请先连接模型')
  const result = await engine.run(
    {
      route: binding.route,
      mode: 'chat',
      thinking: data().thinking,
      messages: [{ role: 'user', content: prompt }],
      instructions: data().instructions,
    },
    { signal },
  )
  if (result.status === 'completed') return result.text
  throw new Error(result.error || '生成已停止')
}
