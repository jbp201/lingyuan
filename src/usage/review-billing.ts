import type { LogRow } from '../engine'
import type { QueryRange } from './analysis'
import type { Sample } from './review-samples'

export const billLabels = {
  notRead: '未读取站点记录',
  linked: '已核对实扣',
  noId: '本机缺少请求编号',
  duplicateLocal: '本机请求编号重复',
  outside: '晚于本次查账',
  noCharge: '期间找不到对应消费',
  duplicateSite: '站点记录或编号重复',
  disputed: '同编号有退款或错误',
  route: '模型或分组无法核实',
  missing: '站点未返回有效额度',
}
export type BillState = keyof typeof billLabels
type Bill = { group: string; model: string; actual?: string; quota?: number; at: number }
type Evidence = Bill | 'duplicateSite' | 'disputed'
export type Ledger = {
  range: QueryRange
  returned: number
  chargeCount: number
  items: Map<string, Evidence>
}
export type Observation = Sample & { bill: BillState; quota?: number; billedAt?: number; upstream?: string }
const label = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** Retain just the fields needed for one-to-one reconciliation. The
 * station's log content and token names never enter the review snapshot. */
export function billingIndex(range: QueryRange, rows: LogRow[], include?: ReadonlySet<string>): Ledger {
  const items = new Map<string, Evidence>()
  const ids = new Set<number>(),
    duplicates = new Set<number>()
  let chargeCount = 0
  for (const row of rows) {
    if (!Number.isSafeInteger(row.at) || row.at < range.from || row.at > range.to)
      throw Error('站点返回了所选期间之外的记录，请重读账单。')
    if (!Number.isSafeInteger(row.id) || row.id <= 0 || ids.has(row.id)) duplicates.add(row.id)
    ids.add(row.id)
    if (row.type === 2) chargeCount++
    const key = label(row.requestId)
    if (key && (!include || include.has(key)) && (row.type === 5 || row.type === 6))
      items.set(key, 'disputed')
  }
  for (const row of rows) {
    if (row.type !== 2) continue
    const key = label(row.requestId)
    if (!key || (include && !include.has(key)) || items.get(key) === 'disputed') continue
    if (duplicates.has(row.id) || items.has(key)) {
      items.set(key, 'duplicateSite')
      continue
    }
    items.set(key, {
      at: row.at,
      group: label(row.group),
      model: label(row.model),
      actual: label(row.actualModel) || undefined,
      quota:
        row.quotaReported === true && Number.isFinite(row.quota) && row.quota >= 0 ? row.quota : undefined,
    })
  }
  return { range, returned: rows.length, chargeCount, items }
}

export function reconcile(samples: Sample[], ledger?: Ledger): Observation[] {
  return samples.map((sample): Observation => {
    if (!ledger) return { ...sample, bill: 'notRead' }
    if (!sample.request) return { ...sample, bill: 'noId' }
    if (sample.duplicateRequest) return { ...sample, bill: 'duplicateLocal' }
    const when = Math.floor(sample.at / 1000)
    if (when < ledger.range.from || when > ledger.range.to) return { ...sample, bill: 'outside' }
    const row = ledger.items.get(sample.request)
    if (!row) return { ...sample, bill: 'noCharge' }
    if (typeof row === 'string') return { ...sample, bill: row }
    if (
      row.group !== sample.group ||
      row.model !== sample.model ||
      (row.actual &&
        sample.receiptModel &&
        sample.receiptModel !== sample.model &&
        sample.receiptModel !== row.actual)
    )
      return { ...sample, bill: 'route' }
    return {
      ...sample,
      bill: row.quota === undefined ? 'missing' : 'linked',
      quota: row.quota,
      billedAt: row.at,
      upstream: row.actual,
    }
  })
}
