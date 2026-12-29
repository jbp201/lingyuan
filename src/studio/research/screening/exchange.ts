import type { CitationStyle } from '../../model'
import { citation, cleanText } from './material'
import { checkDuplicates, clusters } from './duplicates'
import { statuses } from './counts'
import {
  choices,
  decision,
  isPrimary,
  limits,
  methods,
  newProject,
  roster,
  type Round,
  type RecordItem,
  type Vote,
  type Row,
  type Resolution,
  type Protocol,
  type Population,
  type Project,
  type Comparison,
} from './model'

const format = 'lingyuan.screening'
const version = 1
type Dict = Record<string, unknown>
function valid(
  ok: unknown,
  message = '筛选文件格式或关联关系有误，请保留原始文件并检查版本。',
): asserts ok {
  if (!ok) throw new Error(message)
}
function object(x: unknown): Dict {
  valid(x && typeof x === 'object' && !Array.isArray(x))
  return x as Dict
}
function values(x: unknown, n: number) {
  valid(Array.isArray(x) && x.length <= n)
  return x as unknown[]
}
function choose<T extends string>(x: unknown, list: T[]) {
  valid(typeof x === 'string' && list.includes(x as T))
  return x as T
}
function nonempty(x: unknown, size: number) {
  const s = cleanText(x, size)
  valid(s.trim())
  return s
}
function date(x: unknown) {
  valid(typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x < 8640000000000000)
  return x
}
function roundOf(x: unknown): Round {
  return choose(x, ['title', 'full'])
}
function digestOf(x: unknown) {
  const s = cleanText(x, 64)
  valid(/^[a-f0-9]{64}$/.test(s))
  return s
}
function runId(x: unknown) {
  const s = cleanText(x, 40)
  valid(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s))
  return s
}
function codeOf(x: unknown) {
  const s = cleanText(x, 5)
  valid(/^R\d{4}$/.test(s) && s !== 'R0000')
  return s
}
function batchCode(x: unknown) {
  const s = cleanText(x, 4)
  valid(/^S\d{2,3}$/.test(s))
  return s
}
function unique(keys: string[]) {
  valid(keys.length === new Set(keys).size)
  return new Set(keys)
}

export function protocolOf(raw: unknown): Protocol {
  const p = object(raw)
  const list = (input: unknown, n: number, max: number) => [
    ...unique(values(input, n).map((s) => nonempty(s, max))),
  ]
  return {
    question: cleanText(p.question, limits.question),
    include: cleanText(p.include, limits.rule),
    exclude: cleanText(p.exclude, limits.rule),
    reasons: list(p.reasons, 45, limits.reason),
    terms: list(p.terms, 50, 90),
  }
}
function voteOf(raw: unknown, round: Round): Vote {
  const data = object(raw),
    choice = choose(data.choice, choices(round))
  const reason = cleanText(data.reason, limits.reason),
    note = cleanText(data.note, limits.note)
  const result = decision(choice, reason, note, date(data.at))
  valid(result.reason === reason)
  return result
}
function resultOf(raw: unknown, round: Round): Resolution {
  const row = object(raw)
  const basis = nonempty(row.basis, limits.note)
  return {
    ...voteOf(raw, round),
    basis,
    method: choose(row.method, Object.keys(methods) as Resolution['method'][]),
  }
}
function publicRecords(items: RecordItem[], task = false) {
  return items.map((r) => ({
    code: r.code,
    batch: task ? 'S01' : r.batch,
    ordinal: task ? undefined : r.ordinal,
    source: citation(r.source, r.code),
  }))
}
async function stamp(pool: Population, items: RecordItem[], round: Round) {
  // A deterministic content check for accidental version or roster mismatches.
  // The file is editable plaintext and does not authenticate a reviewer.
  const material = [
    pool.run,
    pool.name,
    pool.demo,
    pool.style,
    round,
    protocolOf(pool.protocol),
    publicRecords(items, true),
  ]
  const data = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(material)))
  return Array.from(new Uint8Array(data), (n) => n.toString(16).padStart(2, '0')).join('')
}
function document(kind: 'backup' | 'task' | 'result', fields: Dict) {
  const text = JSON.stringify({ format, version, kind, ...fields })
  if (new TextEncoder().encode(text).length > limits.project)
    throw new Error('文件超过 48 MB，请减少题录或说明后再导出。')
  return text
}
function metadata(pool: Population) {
  return {
    run: pool.run,
    name: pool.name,
    demo: pool.demo,
    style: pool.style,
    protocol: protocolOf(pool.protocol),
  }
}
export function backup(p: Project, positions = false) {
  const pool = {
    ...metadata(p.pool),
    records: publicRecords(p.pool.records),
    batches: p.pool.batches,
    task: p.pool.task,
    created: p.pool.created,
  }
  const rows = Object.fromEntries(
    Object.entries(p.work.rows).map(([id, { duplicate, title, full, study, pdf }]) => [
      id,
      {
        duplicate,
        title,
        full,
        study,
        position: positions && pdf ? { page: pdf.page, stamp: pdf.stamp, anchor: pdf.anchor } : undefined,
      },
    ]),
  )
  return document('backup', { pool, work: { rows, checks: p.work.checks, distinct: p.work.distinct } })
}
/** A review file carries a single clean round only, without source library labels,
 * original keys, project notes, existing votes, local PDF hints or previous reviews. */
export async function assignment(p: Project, round: Round) {
  const reason = taskProblem(p, round)
  if (reason) throw new Error(reason)
  const items = roster(p, round)
  const digest = await stamp(p.pool, items, round)
  const pool = {
    ...metadata(p.pool),
    created: Date.now(),
    task: { round, digest },
    records: publicRecords(items, true),
    batches: [{ id: 'S01', label: '复核范围', date: '', strategy: '' }],
  }
  return document('task', { pool })
}
export function taskProblem(p: Project, round: Round) {
  if (!isPrimary(p)) return '请在主筛项目中分发任务。'
  if (p.work.checks[round]) return '本轮已载入独立复核。'
  if (round === 'title' && p.work.checks.full) return '已载入全文复核，请先处理该轮结果。'
  if (!p.pool.protocol.include.trim() || !p.pool.protocol.exclude.trim())
    return '为便于独立判断，请在项目标准中写明纳入和排除条件。'
  if (clusters(p).some((c) => !c.kept)) return '请先确认重复候选，固定本轮记录范围。'
  if (round === 'full') {
    const title = statuses(p, 'title')
    if (title.pending.length + title.hold.length + title.conflicts.length)
      return '请先完成题摘初筛并解决待核实项与分歧。'
  }
  if (!roster(p, round).length) return '本轮没有可分发的记录。'
  return ''
}
export function reply(p: Project, reviewer: string, shareNotes: boolean) {
  const task = p.pool.task
  if (!task) throw new Error('请从独立复核任务导出结果。')
  const votes: Record<string, Vote> = {}
  for (const row of p.pool.records) {
    const vote = p.work.rows[row.code]?.[task.round]
    if (!vote) throw new Error('还有尚未判断的记录，请先独立筛完。无法确定时可标记待核实。')
    votes[row.code] = { ...vote, note: shareNotes ? vote.note : '' }
  }
  return document('result', {
    run: p.pool.run,
    round: task.round,
    digest: task.digest,
    reviewer: nonempty(reviewer.trim(), limits.reviewer),
    votes,
  })
}
async function fileOf(file: File) {
  if (file.size > limits.project) throw new Error('筛选文件不能超过 48 MB。')
  let data: Dict
  try {
    data = object(JSON.parse((await file.text()).replace(/^\uFEFF/, '')))
  } catch {
    throw new Error('无法读取此 JSON 文件。请检查文件是否完整。')
  }
  valid(
    data.format === format && data.version === version,
    '请选择灵元导出的筛选项目、复核任务或结果文件。',
  )
  return data
}
export async function compare(file: File, p: Project, round: Round) {
  const reason = taskProblem(p, round)
  if (reason) throw new Error(reason)
  const remaining = statuses(p, round).pending.length
  if (remaining) throw new Error(`你还有 ${remaining} 条未判断。请先完成本轮，再查看复核者的选择。`)
  const data = await fileOf(file)
  valid(data.kind === 'result', '请选择复核者返回的结果文件。')
  valid(data.run === p.pool.run && data.round === round, '项目或轮次不一致，请核对返回的复核结果。')
  return receive(p, round, { ...data, received: Date.now(), final: {} })
}
async function receive(p: Project, round: Round, data: Dict): Promise<Comparison> {
  const rows = roster(p, round)
  const digest = await stamp(p.pool, rows, round)
  valid(data.digest === digest, '范围或筛选标准已变化，未混入这份结果。请复查后重新分发任务。')
  const raw = object(data.votes),
    decisions = object(data.final)
  const votes: Record<string, Vote> = {},
    final: Record<string, Resolution> = {}
  valid(Object.keys(raw).length === rows.length, '复核结果条数不一致，未覆盖当前判断。')
  for (const { code } of rows) {
    const owner = p.work.rows[code]?.[round]
    valid(owner && Object.hasOwn(raw, code))
    votes[code] = voteOf(raw[code], round)
    if (Object.hasOwn(decisions, code)) {
      const resolution = resultOf(decisions[code], round)
      const source =
        resolution.method === 'own' ? owner : resolution.method === 'other' ? votes[code] : undefined
      if (source) valid(source.choice === resolution.choice && source.reason === resolution.reason)
      final[code] = resolution
    }
  }
  valid(Object.keys(final).length === Object.keys(decisions).length)
  return {
    reviewer: nonempty(data.reviewer, limits.reviewer),
    received: date(data.received),
    digest,
    votes,
    final,
  }
}

async function parsePopulation(raw: unknown): Promise<Population> {
  const row = object(raw)
  valid(typeof row.demo === 'boolean')
  const batches = values(row.batches, limits.batches).map((data) => {
    const b = object(data)
    let source: Population['batches'][number]['raw']
    if (b.raw !== undefined) {
      const info = object(b.raw)
      valid(typeof info.total === 'number' && Number.isSafeInteger(info.total) && info.total > 0)
      valid(
        typeof info.skipped === 'number' &&
          Number.isSafeInteger(info.skipped) &&
          info.skipped >= 0 &&
          info.skipped < info.total,
      )
      source = {
        kind: choose(info.kind, ['RIS', 'BibTeX', 'CSL JSON']),
        total: info.total,
        skipped: info.skipped,
      }
    }
    return {
      id: batchCode(b.id),
      label: nonempty(b.label, limits.name),
      date: cleanText(b.date, 30),
      strategy: cleanText(b.strategy, limits.rule),
      raw: source,
    }
  })
  const origins = unique(batches.map((b) => b.id))
  const rawFiles = new Map(batches.map((b) => [b.id, b.raw]))
  const positions = new Set<string>()
  const records = values(row.records, limits.records).map((value): RecordItem => {
    const v = object(value),
      code = codeOf(v.code),
      batch = batchCode(v.batch)
    valid(origins.has(batch))
    const file = rawFiles.get(batch)
    let ordinal: number | undefined
    if (file) {
      valid(
        typeof v.ordinal === 'number' &&
          Number.isSafeInteger(v.ordinal) &&
          v.ordinal >= 1 &&
          v.ordinal <= file.total,
      )
      ordinal = v.ordinal
      const tag = batch + '/' + ordinal
      valid(!positions.has(tag))
      positions.add(tag)
    }
    return { code, batch, source: citation(v.source, code), ordinal }
  })
  unique(records.map((r) => r.code))
  for (const b of batches)
    if (b.raw) valid(records.filter((r) => r.batch === b.id).length <= b.raw.total - b.raw.skipped)
  valid(records.length && origins.size === new Set(records.map((r) => r.batch)).size)
  const p: Population = {
    run: runId(row.run),
    name: nonempty(row.name, limits.name),
    demo: row.demo,
    style: choose<CitationStyle>(row.style, ['gb', 'ieee', 'apa']),
    created: date(row.created),
    protocol: protocolOf(row.protocol),
    records,
    batches,
  }
  if (row.task !== undefined) {
    const task = object(row.task)
    const round = roundOf(task.round),
      digest = digestOf(task.digest)
    valid(
      digest === (await stamp(p, records, round)),
      '复核任务的记录或标准与分发时不一致。请索取原始任务文件。',
    )
    p.task = { round, digest }
  } else {
    valid(records.every((r, i) => r.code === 'R' + String(i + 1).padStart(4, '0')))
    valid(batches.every((b, i) => b.id === 'S' + String(i + 1).padStart(2, '0')))
  }
  return p
}
export async function importProject(file: File) {
  const data = await fileOf(file)
  if (data.kind === 'result') throw new Error('请打开原主筛项目，在对应轮次的「复核」中载入结果。')
  valid(data.kind === 'backup' || data.kind === 'task')
  const pool = await parsePopulation(data.pool)
  const p = newProject(pool)
  if (data.kind === 'task') {
    valid(pool.task)
    return p
  }
  const work = object(data.work),
    rows = object(work.rows)
  const ids = new Set(pool.records.map((i) => i.code))
  for (const [id, v] of Object.entries(rows)) {
    valid(ids.has(id))
    const entry = object(v),
      row: Row = {}
    if (entry.duplicate !== undefined) {
      valid(!pool.task)
      const dup = object(entry.duplicate)
      row.duplicate = { keep: codeOf(dup.keep), at: date(dup.at) }
    }
    if (entry.study !== undefined) row.study = cleanText(entry.study, limits.study)
    if (entry.position !== undefined) {
      const pos = object(entry.position)
      valid(typeof pos.page === 'number' && Number.isSafeInteger(pos.page) && pos.page > 0)
      row.pdf = { id: '', title: '待重新关联的原件', page: pos.page, stamp: digestOf(pos.stamp) }
      if (pos.anchor !== undefined) {
        const a = object(pos.anchor)
        valid(a.fileStamp === row.pdf.stamp)
        valid(typeof a.offset === 'number' && Number.isSafeInteger(a.offset) && a.offset >= 0)
        valid(
          typeof a.length === 'number' &&
            Number.isSafeInteger(a.length) &&
            a.length > 0 &&
            a.length <= 6000,
        )
        row.pdf.anchor = {
          layer: choose(a.layer, ['pdf', 'ocr']),
          fileStamp: row.pdf.stamp,
          pageStamp: digestOf(a.pageStamp),
          offset: a.offset,
          length: a.length,
        }
      }
    }
    for (const stage of ['title', 'full'] as const) {
      if (entry[stage] === undefined) continue
      valid(!pool.task || pool.task.round === stage)
      row[stage] = voteOf(entry[stage], stage)
    }
    p.work.rows[id] = row
  }
  p.work.distinct = values(work.distinct, limits.records * 2).map((group) => {
    const members = values(group, limits.records).map(codeOf)
    valid(!pool.task && members.length >= 2 && members.every((id) => ids.has(id)))
    unique(members)
    return members
  })
  checkDuplicates(p.work, ids)
  const checks = object(work.checks)
  for (const stage of ['title', 'full'] as const) {
    if (checks[stage] === undefined) continue
    valid(!taskProblem(p, stage))
    p.work.checks[stage] = await receive(p, stage, object(checks[stage]))
  }
  return p
}
