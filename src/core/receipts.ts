import { create } from 'zustand'
import {
  estimateQuota,
  formatQuota,
  type Route,
  type Round,
  type RunResult,
  type StationClient,
  type StationSnapshot,
  type TimeRange,
} from '../engine'
import { data, scope, toast } from './app'
import { readData, writeData } from './storage'
import { platform } from '../platform'

export type Receipt = {
  id: string
  runId: string
  at: number
  provider: Route['kind']
  group?: string
  token?: string
  model: string
  request?: string
  duration: number
  round: number
  finish: string
  tokens?: number
  input?: number
  output?: number
  cached?: number
  thinking?: number
  estimate?: number
}
export type BudgetPeriod = 'day' | 'month'
type Status = {
  items: Receipt[]
  ready: boolean
  budget?: { from: number; to: number; value: number; limit: number }
  issue?: string
}
export const useReceipts = create<Status>(() => ({ items: [], ready: false }))
export function localStart(days: number, at = Date.now()) {
  const now = new Date(at)
  now.setHours(0, 0, 0, 0)
  now.setDate(now.getDate() - days + 1)
  return Math.floor(now.getTime() / 1000)
}
export function budgetRange(period: BudgetPeriod): TimeRange {
  const day = new Date()
  if (period === 'month') day.setDate(1)
  day.setHours(0, 0, 0, 0)
  return { from: Math.floor(day.getTime() / 1000), to: Math.floor(Date.now() / 1000) }
}
let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined
let alertKey = ''
let owner = ''
let working: AbortController | undefined
const storage = () => owner + '.local-receipts-v1'
function reset() {
  clearTimeout(timer)
  working?.abort()
  working = undefined
  owner = ''
  alertKey = ''
  generation++
  useReceipts.setState({ items: [], ready: false, budget: undefined, issue: undefined })
}
window.addEventListener('lingyuan:scope-leave', reset)
export async function restoreReceipts() {
  reset()
  const revision = generation
  owner = scope()
  const result = await readData<Receipt[]>(storage(), [])
  if (revision !== generation) return
  const recent = useReceipts.getState().items
  useReceipts.setState({ ready: true, items: [...recent, ...result].slice(0, 1600) })
}
export async function clearReceipts() {
  if (owner !== scope()) return
  await writeData(storage(), [])
  useReceipts.setState({ items: [] })
}
function toReceipt(r: Round, result: RunResult, at: number, route: Route, s?: StationSnapshot): Receipt {
  const entry: Receipt = {
    id: result.id + '-' + r.round,
    runId: result.id,
    at,
    provider: route.kind,
    model: r.model || route.model,
    request: r.requestId,
    round: r.round,
    duration: r.elapsedMs,
    finish: r.finish,
    tokens: r.usage?.total,
    input: r.usage?.input,
    output: r.usage?.output,
    cached: r.usage?.cached,
    thinking: r.usage?.reasoning,
  }
  if (s && route.kind === 'station' && s.profile && s.profile.id === route.accountId) {
    entry.group = route.group
    entry.token = s.tokens.find((t) => t.id === route.tokenId)?.name
    const m = s.models.find((x) => x.name === route.model),
      g = s.groups.find((x) => x.name === route.group)
    if (m && g && r.usage) entry.estimate = estimateQuota(s, m, g, r.usage) ?? undefined
  }
  return entry
}
export async function capture(result: RunResult, at: number, route: Route, s?: StationSnapshot) {
  if (owner !== scope() || !result.rounds.length) return
  const newer = result.rounds.map((round) => toReceipt(round, result, at, route, s)).reverse()
  const ids = new Set(newer.map((r) => r.id))
  const items = [...newer, ...useReceipts.getState().items.filter((v) => !ids.has(v.id))].slice(0, 1600)
  useReceipts.setState({ items })
  if (useReceipts.getState().ready) await writeData(storage(), items)
}
export function updateBudget(client: StationClient, snapshot?: StationSnapshot, delay = 0) {
  const { budget, budgetPeriod } = data()
  clearTimeout(timer)
  working?.abort()
  if (!snapshot?.profile || !budget || budget <= 0) {
    useReceipts.setState({ budget: undefined, issue: undefined })
    alertKey = ''
    return
  }
  const version = generation
  const range = budgetRange(budgetPeriod)
  if (range.to - range.from > snapshot.maxLogDays * 86400) {
    useReceipts.setState({ issue: '超出账号可查时间，请改用每日提醒。', budget: undefined })
    return
  }
  const ctrl = (working = new AbortController())
  timer = setTimeout(() => {
    void client
      .spent(range, ctrl.signal)
      .then((amount) => {
        if (generation !== version || ctrl.signal.aborted || budget !== data().budget) return
        useReceipts.setState({ budget: { ...range, value: amount, limit: budget }, issue: undefined })
        const threshold = amount >= budget ? 100 : amount / budget >= 0.8 ? 80 : 0
        const key = [owner, range.from, budget, threshold].join(':')
        if (threshold && alertKey !== key) {
          alertKey = key
          const text =
            '本' +
            (budgetPeriod === 'day' ? '日' : '月') +
            '的站点消费已达预算的 ' +
            threshold +
            '%，当前累计 ' +
            formatQuota(snapshot, amount)
          toast(text, threshold === 100 ? 'alert' : 'ok')
          if (data().notify) void platform.notify?.('灵元 · 预算提醒', text)
        }
      })
      .catch(() => {
        if (generation === version && !ctrl.signal.aborted)
          useReceipts.setState({ budget: undefined, issue: '无法读取站点的合计费用，稍后请刷新。' })
      })
  }, delay)
}
