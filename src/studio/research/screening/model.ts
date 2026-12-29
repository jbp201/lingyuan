import { uid, type CitationStyle, type Source, type ReadingLink } from '../../model'

export const limits = {
  records: 8000,
  batches: 120,
  project: 48 * 1024 * 1024,
  material: 25 * 1024 * 1024,
  name: 120,
  question: 1200,
  rule: 4800,
  reason: 180,
  note: 1600,
  study: 480,
  reviewer: 64,
}
export type Round = 'title' | 'full'
export type Choice = 'pass' | 'include' | 'exclude' | 'hold' | 'missing'
export const labels: Record<Choice, string> = {
  pass: '进入全文',
  include: '纳入',
  exclude: '排除',
  hold: '待核实',
  missing: '未获取',
}
export const roundNames: Record<Round, string> = { title: '题摘初筛', full: '全文核对' }
export const choices = (round: Round): Choice[] =>
  round === 'title' ? ['pass', 'exclude', 'hold'] : ['include', 'exclude', 'hold', 'missing']
export const reasonRequired = (choice: Choice) => choice === 'exclude' || choice === 'missing'
export interface Protocol {
  question: string
  include: string
  exclude: string
  reasons: string[]
  terms: string[]
}
export type FileKind = 'RIS' | 'BibTeX' | 'CSL JSON'
export interface Batch {
  id: string
  label: string
  date: string
  strategy: string
  raw?: { kind: FileKind; total: number; skipped: number }
}
export interface LocalOrigin {
  library: string
  key: string
  pages: { id: string; page: number }[]
}
export interface RecordItem {
  code: string
  batch: string
  source: Source
  ordinal?: number
  /** Only present in the encrypted device copy. */
  origin?: LocalOrigin
}
export interface Population {
  run: string
  name: string
  created: number
  demo: boolean
  style: CitationStyle
  protocol: Protocol
  batches: Batch[]
  records: RecordItem[]
  /** A peer task has exactly one round, its original roster and no owner decisions. */
  task?: { round: Round; digest: string }
}
export interface Vote {
  choice: Choice
  reason: string
  note: string
  at: number
}
export type Anchor = NonNullable<ReadingLink['anchors']>[number]
export interface Link {
  id: string
  title: string
  page: number
  stamp: string
  anchor?: Anchor
}
export interface Row {
  duplicate?: { keep: string; at: number }
  title?: Vote
  full?: Vote
  study?: string
  pdf?: Link
}
export interface Resolution extends Vote {
  method: 'own' | 'other' | 'discuss'
  basis: string
}
export const methods = { own: '采纳主筛', other: '采纳复核', discuss: '共同商定' }
export interface Comparison {
  reviewer: string
  received: number
  digest: string
  votes: Record<string, Vote>
  final: Record<string, Resolution>
}
export interface Decisions {
  rows: Record<string, Row>
  distinct: string[][]
  checks: Partial<Record<Round, Comparison>>
}
export interface Project {
  id: string
  pool: Population
  work: Decisions
}
export const defaults = (): Protocol => ({
  question: '',
  include: '',
  exclude: '',
  reasons: ['研究对象不符', '研究问题不符', '研究设计不符', '文献类型不符', '时间范围不符'],
  terms: [],
})
export const newProject = (pool: Population): Project => ({
  id: uid(),
  pool,
  work: { rows: {}, distinct: [], checks: {} },
})
export const empty = (name: string, style: CitationStyle): Population => ({
  run: uid(),
  name,
  style,
  created: Date.now(),
  demo: false,
  protocol: defaults(),
  batches: [],
  records: [],
})
export const codeAt = (index: number) => 'R' + String(index + 1).padStart(4, '0')
export const batchAt = (index: number) => 'S' + String(index + 1).padStart(2, '0')
export const heading = (item: RecordItem) => item.source.title || item.source.doi || item.code
export const detail = (source: Source) =>
  [
    source.authors.slice(0, 4).join('、') + (source.authors.length > 4 ? ' 等' : ''),
    source.year,
    source.publication || source.publisher,
  ]
    .filter(Boolean)
    .join(' · ')
export const lists = (raw: string) => [
  ...new Set(
    raw
      .split(/[\n,，;；、]/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
]
export const reasonsOf = (raw: string) => [
  ...new Set(
    raw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
]
export const groupsOf = (text?: string) => lists(text ?? '')
export const messageOf = (vote?: Vote) =>
  vote ? [labels[vote.choice], vote.reason].filter(Boolean).join(' · ') : '尚未判断'
export const isPrimary = (p: Project) => !p.pool.task
export const fixed = (p: Project) => !!(p.work.checks.title || p.work.checks.full)
export const locked = (p: Project, round: Round) =>
  !!p.work.checks[round] || (round === 'title' && !!p.work.checks.full)
export const active = (p: Project) => p.pool.records.filter((r) => !p.work.rows[r.code]?.duplicate)
export const titleOf = (p: Project) =>
  p.pool.name + (p.pool.task ? ' · ' + roundNames[p.pool.task.round] + '复核' : '')
export function accepted(p: Project, code: string, round: Round) {
  const own = p.work.rows[code]?.[round],
    peer = p.work.checks[round]
  const other = peer?.votes[code],
    final = peer?.final[code]
  const differs = !!own && !!other && (own.choice !== other.choice || own.reason !== other.reason)
  const conflict = !!peer && (!own || !other || differs) && !final
  return { own, other, final, differs, conflict, effective: conflict ? undefined : (final ?? own) }
}
export function roster(p: Project, round: Round) {
  if (p.pool.task) return p.pool.task.round === round ? p.pool.records : []
  const records = active(p)
  return round === 'title'
    ? records
    : records.filter((r) => accepted(p, r.code, 'title').effective?.choice === 'pass')
}
export function included(p: Project) {
  return isPrimary(p)
    ? roster(p, 'full').filter((r) => accepted(p, r.code, 'full').effective?.choice === 'include')
    : []
}
export function decision(choice: Choice, reason = '', note = '', at = Date.now()): Vote {
  const code = reasonRequired(choice) ? reason.trim() : ''
  if (reasonRequired(choice) && !code) throw new Error('请填写一个主要理由。补充情况可写在说明里。')
  if (code.length > limits.reason || note.length > limits.note)
    throw new Error('理由或说明过长，请精简后再保存。')
  return { choice, reason: code, note: note.trim(), at }
}
export function updateRow(p: Project, code: string, fields: Partial<Row>): Project {
  return {
    ...p,
    work: { ...p.work, rows: { ...p.work.rows, [code]: { ...p.work.rows[code], ...fields } } },
  }
}
export function judge(p: Project, code: string, round: Round, vote?: Vote) {
  if (locked(p, round)) throw new Error('独立复核原始判断已保留。请在「复核」中记录商定结论。')
  if (!roster(p, round).some((i) => i.code === code)) throw new Error('这条题录不在本轮待审范围。')
  if (vote && !choices(round).includes(vote.choice)) throw new Error('这项判断不适用于本轮。')
  return updateRow(p, code, {
    [round]: vote ? decision(vote.choice, vote.reason, vote.note, vote.at) : undefined,
  })
}
export function resolve(p: Project, round: Round, code: string, value?: Resolution) {
  const pair = p.work.checks[round]
  if (!pair?.votes[code]) throw new Error('请先载入相同范围的独立复核结果。')
  if (round === 'title' && p.work.checks.full)
    throw new Error('已有全文复核结果。更改初筛范围前，请先保留备份并撤回全文复核。')
  const final = { ...pair.final }
  if (value) {
    if (!value.basis.trim() || value.basis.length > limits.note) throw new Error('请记录商定依据。')
    if (!choices(round).includes(value.choice)) throw new Error('这项结论不适用于本轮。')
    final[code] = {
      ...decision(value.choice, value.reason, value.note, value.at),
      method: value.method,
      basis: value.basis.trim(),
    }
  } else delete final[code]
  return { ...p, work: { ...p.work, checks: { ...p.work.checks, [round]: { ...pair, final } } } }
}
export function dropReview(p: Project, round: Round) {
  if (round === 'title' && p.work.checks.full) throw new Error('请先撤回全文复核，避免改变已核对的范围。')
  const checks = { ...p.work.checks }
  delete checks[round]
  return { ...p, work: { ...p.work, checks } }
}
export function fork(p: Project, name: string, protocol: Protocol) {
  if (!isPrimary(p)) throw new Error('独立任务沿用主筛标准。')
  const next = newProject({ ...p.pool, name, protocol, created: Date.now(), run: uid() })
  next.work.distinct = p.work.distinct
  for (const [code, row] of Object.entries(p.work.rows)) {
    if (row.duplicate || row.pdf) next.work.rows[code] = { duplicate: row.duplicate, pdf: row.pdf }
  }
  return next
}
