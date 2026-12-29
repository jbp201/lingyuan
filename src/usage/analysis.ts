import type { Receipt } from '../core/receipts'
import type { Project, Thread } from '../core/types'
import type { LogRow, StationSnapshot, TimeRange } from '../engine'
import { addDays, dateKey, dateValid, gap } from '../planner/dates'

export const categories = {
  group: '分组',
  model: '模型',
  token: '令牌',
  project: '项目',
  day: '日期',
} as const
export type Bucket = keyof typeof categories
export const allBuckets = Object.keys(categories) as Bucket[]
export const metrics = { quota: '消费额度', tokens: '总 tokens', count: '调用次数' } as const
export type Metric = keyof typeof metrics
export type Interval = { first: string; last: string }
export type QueryRange = TimeRange & Interval
export const intervals = ['今天', '近 7 天', '本月', '上月'] as const
export function pickDates(name: (typeof intervals)[number], clock = new Date()): Interval {
  const today = dateKey(clock)
  if (name === '今天') return { first: today, last: today }
  if (name === '近 7 天') return { first: addDays(today, -6), last: today }
  const month = today.slice(0, 7) + '-01'
  if (name === '本月') return { first: month, last: today }
  const last = addDays(month, -1)
  return { first: last.slice(0, 7) + '-01', last }
}
export function rangeFor(span: Interval, limit: number, at = Date.now()): QueryRange {
  const { first, last } = span
  if (!dateValid(first) || !dateValid(last) || first < '1970-01-01' || first > last)
    throw Error('请核对起止日期。')
  if (last > dateKey(new Date(at))) throw Error('结束日期不能晚于今天。')
  const from = Math.floor(new Date(first + 'T00:00:00').getTime() / 1000)
  const to = Math.min(
    Math.floor(at / 1000),
    Math.floor(new Date(addDays(last, 1) + 'T00:00:00').getTime() / 1000) - 1,
  )
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from > to)
    throw Error('本地日期无效，请重新选择。')
  if (gap(first, last) >= limit || to - from > limit * 86400)
    throw Error('站点单次最多查询 ' + limit + ' 天，请缩短时间。')
  return { ...span, from, to }
}
type Link = {
  state: 'matched' | 'no-project' | 'unresolved' | 'ambiguous' | 'missing'
  id?: string
  title: string
  thread?: string
  entry?: string
}
type Detail = Omit<LogRow, 'detail'>
export type Row = Detail & { day: string; project: Link }
export type Total = {
  count: number
  quota: number
  known: number
  tokens: number
  input: number
  output: number
  cached: number
  assigned: number
  linked: number
}
export type Breakdown = Total & { key: string; label: string }
export type Analysis = {
  range: QueryRange
  rows: Row[]
  returned: number
  faults: number
  refunds: number
  other: number
}
export type Filter = Partial<Record<Bucket, string>>
const unassigned: Link = { title: '未对应本机任务', state: 'unresolved' }
const noId: Link = { title: '缺少请求编号', state: 'missing' }
const duplicate: Link = { title: '请求编号重复', state: 'ambiguous' }

// Join a station request to a project only through a unique local receipt and
// the actual assistant run. Copies, unrelated scopes, and estimated prices are excluded.
export function analyse(
  range: QueryRange,
  logs: LogRow[],
  receipts: Receipt[],
  threads: Thread[],
  projects: Project[],
): Analysis {
  const projectNames = new Map(projects.map((p) => [p.id, p.title]))
  const runs = new Map<string, Link>()
  for (const t of threads) {
    if (t.origin) continue
    const name = t.project && projectNames.get(t.project)
    for (const entry of t.entries) {
      if (entry.role !== 'assistant') continue
      const project: Link = name
        ? { state: 'matched', id: t.project, title: name }
        : { state: 'no-project', title: '已对应 · 未归项目' }
      runs.set(entry.id, runs.has(entry.id) ? duplicate : { ...project, thread: t.id, entry: entry.id })
    }
  }
  const local = new Map<string, Link>()
  for (const r of receipts)
    if (r.provider === 'station' && r.request?.trim())
      local.set(r.request, local.has(r.request) ? duplicate : (runs.get(r.runId) ?? unassigned))
  const seen = new Set<string>()
  let faults = 0,
    refunds = 0,
    other = 0
  for (const row of logs) {
    if (row.at < range.from || row.at > range.to)
      throw Error('站点返回的记录超出本次日期范围，请刷新后再核对。')
    if (row.type === 5) faults++
    else if (row.type === 6) refunds++
    else if (row.type !== 2) other++
    else if (row.requestId) {
      if (seen.has(row.requestId)) local.set(row.requestId, duplicate)
      seen.add(row.requestId)
    }
  }
  const rows: Row[] = []
  for (const row of logs) {
    if (row.type !== 2) continue
    const { detail: _, ...fields } = row
    const project = row.requestId?.trim() ? (local.get(row.requestId) ?? unassigned) : noId
    rows.push({ ...fields, project, day: dateKey(new Date(row.at * 1000)) })
  }
  return { range, rows, returned: logs.length, faults, refunds, other }
}
export const keyOf = (r: Row, k: Bucket) =>
  k === 'project' ? (r.project.id ? 'p:' + r.project.id : r.project.state) : r[k]
export const labelOf = (r: Row, k: Bucket) =>
  k === 'project' ? r.project.title : r[k] || '未提供' + categories[k]
export const charged = (r: Row) => r.quotaReported !== false && Number.isFinite(r.quota)
export function apply(rows: Row[], filters: Filter) {
  const keys = allBuckets.filter((k) => filters[k] !== undefined)
  return keys.length ? rows.filter((row) => keys.every((k) => keyOf(row, k) === filters[k])) : rows
}
const empty = (): Total => ({
  count: 0,
  quota: 0,
  known: 0,
  tokens: 0,
  input: 0,
  output: 0,
  cached: 0,
  assigned: 0,
  linked: 0,
})
function collect(g: Total, r: Row) {
  g.count++
  g.input += r.input
  g.output += r.output
  g.tokens += r.input + r.output
  g.cached += r.cached
  if (charged(r)) {
    g.known++
    g.quota += r.quota
  }
  if (r.project.thread) g.linked++
  if (r.project.id) g.assigned++
}
export function total(rows: Row[]) {
  const group = empty()
  for (const row of rows) collect(group, row)
  return group
}
export function breakdown(rows: Row[], field: Bucket, metric: Metric = 'quota') {
  const entries = new Map<string, Breakdown>()
  for (const row of rows) {
    const key = keyOf(row, field)
    const group = entries.get(key) ?? { key, label: labelOf(row, field), ...empty() }
    collect(group, row)
    entries.set(key, group)
  }
  const list = [...entries.values()]
  if (field === 'day') return list.sort((a, b) => a.key.localeCompare(b.key))
  return list.sort((a, b) => b[metric] - a[metric] || b.count - a.count || a.label.localeCompare(b.label))
}
export function daysOf(range: Interval, rows: Row[]) {
  const days = breakdown(rows, 'day')
  const n = gap(range.first, range.last) + 1
  const existing = new Map(days.map((day) => [day.key, day]))
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(range.first, i)
    return existing.get(day) ?? { ...empty(), key: day, label: day }
  })
}
export function cost(site: StationSnapshot, quota: number) {
  return site.currency === 'TOKENS'
    ? quota
    : Number(((quota * site.exchangeRate) / site.quotaPerUnit).toFixed(8))
}
