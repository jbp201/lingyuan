import { create } from 'zustand'
import {
  createEngine,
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
      if (request.route.kind === 'station') updateBudget(base.station, snapshot, 1800)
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
type AccountState = { snapshot?: StationSnapshot; busy: boolean; error: string; online: boolean }
export const useAccount = create<AccountState>(() => ({ busy: false, error: '', online: false }))
export const account = useAccount.getState
const change = useAccount.setState
export function getBinding(id = data().activeBinding) {
  return data().bindings.find((item) => item.id === id)
}
export function useBinding() {
  return useData((s) => s.bindings.find((b) => b.id === s.activeBinding))
}
export const providerName = (route: Route) =>
  route.kind === 'station' ? route.group : route.kind === 'deepseek' ? 'DeepSeek' : '自定义'
export function activate(name: string, route: Route) {
  const same = data().bindings.find((b) => JSON.stringify(b.route) === JSON.stringify(route))
  const entry: Binding = {
    id: same?.id || id(),
    route,
    name: name.trim() || providerName(route) + ' · ' + route.model,
    created: same?.created ?? Date.now(),
  }
  update((s) => ({
    bindings: [entry, ...s.bindings.filter((v) => v.id !== entry.id)],
    activeBinding: entry.id,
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
    show({ activeDialog: account().snapshot?.profile || data().bindings.length ? 'route' : 'login' })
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
  change({ snapshot, error: '', online: true })
  updateBudget(base.station, snapshot, 600)
  void writeData('directory/' + scope(), snapshot).catch(() => {})
}
let revision = 0
let refreshing: AbortController | undefined
export async function refreshAccount(quiet = false) {
  if (account().busy && quiet) return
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
    const message = ctl.signal.aborted ? '连接超时，暂时使用本机资料。' : safeError(e)
    change({ error: message, online: false })
    if (!quiet) toast(message, 'alert')
  } finally {
    clearTimeout(timer)
    if (now === revision) change({ busy: false })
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
export async function login(value: StationLogin | 'web') {
  refreshing?.abort()
  ++revision
  change({ busy: true, error: '' })
  const original = ui()
  try {
    const args = value === 'web' ? { kind: 'web' as const, ...(await platform.login()) } : value
    const snapshot = await engine.station.login(args)
    await apply(snapshot)
    show({ activeDialog: undefined })
    if (!getBinding()) {
      if (original.draft || original.page === 'link') {
        show({ activeDialog: 'route' })
      } else go('models')
    }
    toast('已登录 ' + (snapshot.profile?.displayName || snapshot.profile?.username || '灵元'))
    return true
  } catch (e) {
    change({ error: safeError(e) })
    warn(e)
    return false
  } finally {
    change({ busy: false })
  }
}
export async function logout() {
  refreshing?.abort()
  ++revision
  change({ busy: true })
  try {
    window.dispatchEvent(new Event('lingyuan:sign-out'))
    await engine.station.logout()
    await openScope('guest')
    change({ snapshot: undefined, online: false, error: '' })
    toast('已退出账号。本机资料在重新登录后可用。')
    void refreshAccount()
  } catch (e) {
    warn(e)
  } finally {
    change({ busy: false })
  }
}
export async function removeBinding(binding: Binding) {
  const rest = data().bindings.filter((v) => v.id !== binding.id)
  const { route } = binding
  if (route.kind === 'deepseek' && !rest.some((v) => v.route.kind === 'deepseek'))
    await engine.setApiKey(route, null)
  if (
    route.kind === 'custom' &&
    !rest.some((v) => v.route.kind === 'custom' && v.route.secretId === route.secretId)
  )
    await engine.setApiKey(route, null)
  update((s) => ({ bindings: rest, activeBinding: s.activeBinding === binding.id ? '' : s.activeBinding }))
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
