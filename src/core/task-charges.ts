import type { LogRow, StationSnapshot, UsagePage } from '../engine'
import { localConsult } from '../team/consult/contract'
import type { Receipt } from './receipts'
import type { Thread } from './types'

export type ScopeKey = { thread: string; plan?: string; reply?: string } | { project: string }
export type TurnCost = {
  r: Receipt
  thread: string
  title: string
  eligible: boolean
  duplicate: boolean
  member?: { reply: string; role: string }
  planSection?: { id: string; title: string }
}
export type CheckedCharge =
  | { state: 'missing' | 'ambiguous' }
  | {
      state: 'matched'
      row: Pick<LogRow, 'requestId' | 'quota' | 'model' | 'group' | 'at' | 'token' | 'actualModel'>
    }

export function taskCharges(receipts: Receipt[], threads: Thread[], target: ScopeKey): TurnCost[] {
  const mine = new Map<string, Thread>()
  const members = new Map<string, NonNullable<TurnCost['member']>>()
  const parts = new Map<string, NonNullable<TurnCost['planSection']>>()
  const plan = 'thread' in target ? target.plan : undefined
  for (const t of threads) {
    if (t.origin || ('thread' in target ? t.id !== target.thread : t.project !== target.project)) continue
    for (const m of t.entries) {
      if (m.role !== 'assistant') continue
      if ('reply' in target && m.id !== target.reply) continue
      if (plan && m.id !== plan && m.planStep?.origin !== plan) continue
      mine.set(m.id, t)
      for (const c of localConsult(t, m)?.members || []) {
        mine.set(c.id, t)
        members.set(c.id, { reply: m.id, role: c.role })
      }
      if (m.planStep)
        parts.set(m.id, {
          id: m.planStep.id,
          title: '第 ' + (m.planStep.index + 1) + ' 步 · ' + m.planStep.title,
        })
      else if (plan) parts.set(m.id, { id: 'source', title: '生成计划或原回复' })
    }
  }
  const ids = new Map<string, number>()
  for (const r of receipts)
    if (r.request && r.provider === 'station') ids.set(r.request, (ids.get(r.request) || 0) + 1)
  const list: TurnCost[] = []
  for (const r of receipts) {
    const t = mine.get(r.runId)
    if (!t) continue
    const duplicate = !!(r.request && r.provider === 'station' && (ids.get(r.request) || 0) > 1)
    const eligible = !!(r.provider === 'station' && r.request?.trim() && !duplicate)
    list.push({
      r,
      thread: t.id,
      title: t.title,
      eligible,
      duplicate,
      member: members.get(r.runId),
      planSection: parts.get(r.runId),
    })
  }
  return list
}

// A local receipt cannot establish a settled charge. Never use approximate
// timestamps or model names as a substitute for an exact account request ID.
export function resolveCharge(request: string, page: UsagePage): CheckedCharge {
  const exact = page.rows.filter((r) => r.requestId === request && r.type === 2)
  if (!exact.length) return { state: 'missing' }
  if (
    exact.length !== 1 ||
    page.total > page.rows.length ||
    exact[0].quotaReported === false ||
    !Number.isFinite(exact[0].quota)
  )
    return { state: 'ambiguous' }
  const { requestId, quota, model, group, at, token, actualModel } = exact[0]
  return { state: 'matched', row: { requestId, quota, model, group, at, token, actualModel } }
}

// A request may reach the ledger after the first lookup. Never use the
// current balance delta as the charge. Match exact request IDs separately.
export function nextChargeBatch(rows: TurnCost[], checked: ReadonlyMap<string, CheckedCharge>) {
  const fresh = rows.filter(({ eligible, r }) => eligible && !checked.has(r.id))
  if (fresh.length) return { retry: false, rows: fresh }
  const byId = new Map(rows.filter((row) => row.eligible).map((row) => [row.r.id, row]))
  const missing: TurnCost[] = []
  for (const [id, result] of checked) {
    const row = byId.get(id)
    if (row && result.state === 'missing') missing.push(row)
  }
  return { retry: !!missing.length, rows: missing }
}

export function chargeSummary(rows: TurnCost[], checked: ReadonlyMap<string, CheckedCharge>) {
  const groups = new Map<
    string,
    {
      name: string
      model: string
      count: number
      tokens: number
      known: number
      quota: number
      matched: number
    }
  >()
  let usage = 0,
    known = 0,
    quote = 0,
    estimated = 0,
    quota = 0,
    matched = 0,
    station = 0
  for (const { r } of rows) {
    const name =
      r.provider === 'station' ? r.group || '灵元' : r.provider === 'deepseek' ? 'DeepSeek' : '自定义'
    const key = JSON.stringify([r.provider, name, r.model])
    const item = groups.get(key) || {
      name,
      model: r.model,
      count: 0,
      tokens: 0,
      known: 0,
      quota: 0,
      matched: 0,
    }
    item.count++
    if (r.tokens !== undefined) {
      usage += r.tokens
      known++
      item.tokens += r.tokens
      item.known++
    }
    if (r.provider === 'station') station++
    if (r.estimate !== undefined && r.provider === 'station') {
      quote += r.estimate
      estimated++
    }
    const result = checked.get(r.id)
    if (result?.state === 'matched') {
      matched++
      quota += result.row.quota
      item.quota += result.row.quota
      item.matched++
    }
    groups.set(key, item)
  }
  return {
    usage,
    known,
    quota,
    matched,
    quote,
    estimated,
    station,
    groups: [...groups.values()].sort((a, b) => b.count - a.count),
  }
}

export function chargeStatus(line: TurnCost, found?: CheckedCharge) {
  if (line.r.provider !== 'station') return '服务商结算'
  if (line.duplicate) return '本机编号重复'
  if (!line.eligible) return '缺少请求编号'
  if (!found) return '未核对'
  return found.state === 'matched' ? '已匹配' : found.state === 'missing' ? '未查到消费' : '需人工复核'
}
function units(s: StationSnapshot | undefined, n?: number) {
  if (!s || n === undefined) return ''
  return s.currency === 'TOKENS' ? n : Number(((n * s.exchangeRate) / s.quotaPerUnit).toFixed(8))
}
export function chargeTable(
  rows: TurnCost[],
  checked: ReadonlyMap<string, CheckedCharge>,
  snapshot?: StationSnapshot,
  detail = false,
) {
  const unit = snapshot?.currency || '未换算'
  const hasTeam = rows.some((r) => r.member)
  const hasParts = detail && rows.some((r) => r.planSection)
  return [
    [
      '时间（本机）',
      ...(detail ? ['任务标题', '令牌名称', '请求编号'] : []),
      ...(hasParts ? ['计划步骤'] : []),
      ...(hasTeam ? ['调用来源'] : []),
      '本机方案来源',
      '分组',
      '模型',
      '轮次',
      '输入 Token',
      '输出 Token',
      '缓存 Token',
      '总 Token',
      '用时（毫秒）',
      '核对状态',
      '本机估算（' + unit + '）',
      '站点消费（' + unit + '）',
      '站点原始额度',
      '站点分组',
      '站点模型',
      '站点报告的实际模型',
      '思考 Token',
    ],
    ...rows.map((line) => {
      const { r } = line
      const found = checked.get(r.id)
      const actual = found?.state === 'matched' ? found.row : undefined
      const source = r.provider === 'station' ? '灵元' : r.provider === 'deepseek' ? 'DeepSeek' : '自定义'
      return [
        new Date(r.at).toLocaleString('zh-CN', { hour12: false }),
        ...(detail ? [line.title, r.token || '', r.request || ''] : []),
        ...(hasParts ? [line.planSection?.title || ''] : []),
        ...(hasTeam ? [line.member ? '协作 · ' + line.member.role : '主对话'] : []),
        source,
        r.group || '',
        r.model,
        r.round,
        r.input ?? '',
        r.output ?? '',
        r.cached ?? '',
        r.tokens ?? '',
        r.duration,
        chargeStatus(line, found),
        units(snapshot, r.estimate),
        units(snapshot, actual?.quota),
        actual?.quota ?? '',
        actual?.group || '',
        actual?.model || '',
        actual?.actualModel || '',
        r.thinking ?? '',
      ]
    }),
  ]
}
