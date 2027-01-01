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
  type Usage,
  type UsageCoverage,
} from '../engine'
import { data, scope, toast } from './app'
import { readData, writeData } from './storage'
import { remind } from './notifications'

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
  cacheReported?: boolean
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

/** Local conversations have per-round receipts. A paired device may only have a summary. */
export function usageCoverage(usage?: Usage, rounds?: readonly Round[]): UsageCoverage {
  if (rounds?.length) {
    const reported = rounds.filter((round) => round.usage != null).length
    if (reported) return reported === rounds.length ? 'complete' : 'partial'
  }
  if (usage?.coverage === 'unknown' || usage?.coverage === 'partial' || usage?.coverage === 'complete')
    return usage.coverage
  return usage?.total ? 'complete' : 'unknown'
}

/** A duration limit on a bill query does not imply only recent receipts may be looked up.
 * Center on the actual request, allowing for clock differences and a cross-midnight response. */
export function receiptWindow(at: number, maxDays: number, now = Date.now()): TimeRange {
  const half = Math.floor(Math.min(1, maxDays) * 43_200)
  const second = Math.floor(at / 1000)
  const from = Math.max(0, second - half)
  return { from, to: Math.max(from, Math.min(Math.floor(now / 1000), second + half - 1)) }
}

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
  const items = [...recent, ...result].slice(0, 1600)
  useReceipts.setState({ ready: true, items })
  if (recent.length) await writeData(storage(), items)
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
    at: r.startedAt ?? at,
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
    cacheReported: r.usage?.cacheReported,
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
  const items = [...newer, ...useReceipts.getState().items.filter((v) => !ids.has(v.id))]
    .sort((a, b) => b.at - a.at)
    .slice(0, 1600)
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
          remind('灵元 · 预算提醒', '站点消费已达提醒额度。点击查看用量。', 'usage')
        }
      })
      .catch(() => {
        if (generation === version && !ctrl.signal.aborted)
          useReceipts.setState({ budget: undefined, issue: '无法读取站点的合计费用，稍后请刷新。' })
      })
  }, delay)
}
