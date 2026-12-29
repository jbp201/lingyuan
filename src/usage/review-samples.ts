import type { Receipt } from '../core/receipts'
import type { ChatEntry, Project, Thread } from '../core/types'
import type { QueryRange } from './analysis'

export const exclusions = {
  duplicate: '重复或互相冲突',
  detached: '找不到唯一的本机原任务',
  unfinished: '任务未完成或已中断',
  intermediate: '非最终答复轮',
  unverified: '缺少可核实的结束标记或轮次',
  route: '缺少模型或分组',
}
export type Exclusion = keyof typeof exclusions
export type Sample = {
  run: string
  thread: string
  round: number
  request?: string
  duplicateRequest: boolean
  at: number
  model: string
  group: string
  receiptModel: string
  task: string
  project: string
  projectName: string
  private: boolean
  noUsage: boolean
  duration?: number
  input?: number
  output?: number
  cached?: number
  cacheInvalid: boolean
}
export type LocalReview = {
  range: QueryRange
  stored: number
  station: number
  direct: number
  samples: Sample[]
  excluded: Record<Exclusion, number>
}
type Original = { thread: Thread; entry: ChatEntry }
const complete = new Set(['stop', 'end_turn', 'stop_sequence', 'completed'])
const name = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const done = (value: string) => name(value).toLowerCase()
const count = (value: number | undefined) =>
  value !== undefined && Number.isSafeInteger(value) && value > 0 ? value : undefined
const positive = (value: number | undefined) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
const signature = (receipt: Receipt) => JSON.stringify([receipt.runId, receipt.round])
function increment(table: Map<string, number>, key: string) {
  if (key) table.set(key, (table.get(key) ?? 0) + 1)
}
function taskOf(entry: ChatEntry) {
  const mode =
    entry.mode === 'execute'
      ? '执行'
      : entry.mode === 'plan'
        ? '规划'
        : entry.mode === 'chat'
          ? '对话'
          : '未标注'
  const tools = (entry.rounds?.length ?? 0) > 1 || !!entry.steps?.length
  const web = entry.web === 'links' || entry.web === 'search' || entry.rounds?.some((r) => r.web?.calls)
  return mode + ' · ' + (web ? (tools ? '联网多轮' : '联网单轮') : tools ? '工具后答复' : '普通单轮')
}
function projectOf(t: Thread, projects: Map<string, string>) {
  if (t.project) {
    const title = projects.get(t.project)
    return title
      ? { project: 'project:' + t.project, projectName: title }
      : { project: 'missing', projectName: '项目已移除' }
  }
  if (t.workspace?.id && t.workspace.name)
    return { project: 'code:' + t.workspace.id, projectName: '代码 · ' + t.workspace.name }
  return { project: 'none', projectName: '未归项目' }
}

/** A station charge alone cannot prove completion. Use one final response
 * per completed, original local task. Never use the task's wall clock or
 * inspect its messages, tool arguments, token name or estimated price. */
export function reviewSamples(
  range: QueryRange,
  receipts: readonly Receipt[],
  threads: readonly Thread[],
  projects: readonly Project[],
): LocalReview {
  const report: LocalReview = {
    range,
    stored: receipts.length,
    station: 0,
    direct: 0,
    samples: [],
    excluded: { duplicate: 0, detached: 0, unfinished: 0, intermediate: 0, unverified: 0, route: 0 },
  }
  const needed = new Set<string>()
  const local = new Map<string, Original | null>()
  const requests = new Map<string, number>()
  const keys = new Map<string, number>()
  const active: Receipt[] = []
  for (const r of receipts) {
    if (r.provider === 'station') {
      // Duplicates anywhere in the retained account ledger invalidate a join,
      // including a repeated request just outside the selected date window.
      increment(requests, name(r.request))
      increment(keys, signature(r))
    }
    const at = Math.floor(r.at / 1000)
    if (!Number.isSafeInteger(at) || at < range.from || at > range.to) continue
    if (r.provider !== 'station') {
      report.direct++
      continue
    }
    report.station++
    needed.add(r.runId)
    active.push(r)
  }
  for (const thread of threads) {
    if (thread.origin) continue
    for (const entry of thread.entries) {
      if (entry.role !== 'assistant' || entry.origin || !needed.has(entry.id)) continue
      local.set(entry.id, local.has(entry.id) ? null : { thread, entry })
    }
  }
  const names = new Map(projects.map((p) => [p.id, p.title]))
  const exclude = (why: Exclusion) => report.excluded[why]++
  for (const r of active) {
    const link = local.get(r.runId)
    if (keys.get(signature(r)) !== 1 || link === null) {
      exclude('duplicate')
      continue
    }
    if (!link || !name(r.runId)) {
      exclude('detached')
      continue
    }
    const { thread, entry } = link
    if (entry.state !== 'done' || entry.interrupted || entry.error) {
      exclude('unfinished')
      continue
    }
    const rounds = entry.rounds
    if (!rounds?.length || !Number.isSafeInteger(r.round) || r.round < 1) {
      exclude('unverified')
      continue
    }
    const matches = rounds.filter((item) => item.round === r.round)
    if (matches.length > 1) {
      exclude('duplicate')
      continue
    }
    const round = matches[0]
    if (!round) {
      exclude('unverified')
      continue
    }
    if (round !== rounds.at(-1)) {
      exclude('intermediate')
      continue
    }
    if (
      rounds.some((item, index) => item.round !== index + 1) ||
      !complete.has(done(r.finish)) ||
      done(round.finish) !== done(r.finish)
    ) {
      exclude('unverified')
      continue
    }
    const request = name(r.request)
    if (
      (request && name(round.requestId) && request !== name(round.requestId)) ||
      (round.startedAt !== undefined && round.startedAt !== r.at) ||
      (name(r.model) && name(round.model) && name(r.model) !== name(round.model)) ||
      (positive(r.duration) && positive(round.elapsedMs) && r.duration !== round.elapsedMs) ||
      (['input', 'output', 'cached'] as const).some(
        (key) => r[key] != null && round.usage?.[key] != null && r[key] !== round.usage[key],
      )
    ) {
      exclude('duplicate')
      continue
    }
    const model = name(entry.model),
      group = name(r.group)
    if (!model || !group) {
      exclude('route')
      continue
    }
    // Legacy parsers turn absent counters into 0. Count positive values only;
    // zero, missing and malformed tokens never become invented observations.
    const input = count(r.input ?? round.usage?.input)
    const output = count(r.output ?? round.usage?.output)
    const cached = r.cached ?? round.usage?.cached
    const cacheInvalid =
      cached != null &&
      (!Number.isSafeInteger(cached) ||
        cached < 0 ||
        (cached > 0 && (input === undefined || cached > input)))
    report.samples.push({
      run: r.runId,
      thread: thread.id,
      round: r.round,
      request: request || undefined,
      duplicateRequest: !!request && requests.get(request) !== 1,
      at: r.at,
      model,
      group,
      receiptModel: name(r.model) || name(round.model),
      task: taskOf(entry),
      ...projectOf(thread, names),
      private: !!thread.private,
      noUsage:
        round.usage == null && r.tokens == null && r.input == null && r.output == null && r.cached == null,
      duration: positive(r.duration) ?? positive(round.elapsedMs),
      input,
      output,
      cached: cacheInvalid ? undefined : count(cached),
      cacheInvalid,
    })
  }
  report.samples.sort((a, b) => b.at - a.at)
  // Disambiguate repeated project labels locally without revealing ids.
  const aliases = new Map<string, Set<string>>()
  for (const row of report.samples) {
    const keys = aliases.get(row.projectName) ?? new Set()
    keys.add(row.project)
    aliases.set(row.projectName, keys)
  }
  const renamed = new Map<string, string>()
  for (const [label, keys] of aliases)
    if (keys.size > 1) {
      Array.from(keys)
        .sort()
        .forEach((key, i) => renamed.set(key, label + '（同名 ' + (i + 1) + '）'))
    }
  for (const row of report.samples) row.projectName = renamed.get(row.project) ?? row.projectName
  return report
}
