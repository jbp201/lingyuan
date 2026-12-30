import type { ChatEntry } from '../core/types'
import type { AuditEntry, Round } from '../engine'
import { actionLabel, states } from './labels'

export type Phase = 'model' | 'decision' | 'action' | 'gap' | 'concurrent'
export const phaseNames: Record<Phase, string> = {
  model: '请求模型',
  decision: '准备与确认',
  action: '执行工具',
  gap: '其他间隔',
  concurrent: '重叠时间',
}
export const phaseOrder: Phase[] = ['model', 'decision', 'action', 'gap', 'concurrent']
export function elapsed(span?: number) {
  if (span === undefined) return '耗时未知'
  if (!span) return '0 秒'
  if (span < 1000) return Math.max(1, Math.round(span)) + ' 毫秒'
  if (span < 60_000) return (span / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' 秒'
  const seconds = Math.round(span / 1000)
  const mins = Math.floor(seconds / 60)
  return (mins >= 60 ? Math.floor(mins / 60) + ' 时 ' : '') + (mins % 60) + ' 分 ' + (seconds % 60) + ' 秒'
}
const finite = (v: number | undefined): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
type Common = { id: number; round: number; start?: number; span?: number; label: string; issue: boolean }
export type RecordRow = Common &
  (
    | { kind: 'model'; request: Round }
    | { kind: 'action'; order: number; entry: AuditEntry; decision?: number }
  )
export type Piece = { kind: Phase; start: number; end: number; id?: number }

// Use the union of recorded wall-clock intervals. A clock change, missing
// timestamp, interrupted step or old receipt must never imply a measured gap.
function account(pieces: Piece[], wall: number) {
  const points = new Map<number, { open: Piece[]; close: Piece[] }>()
  function endpoint(ms: number) {
    const row = points.get(ms) ?? { open: [], close: [] }
    points.set(ms, row)
    return row
  }
  endpoint(0)
  endpoint(wall)
  for (const part of pieces) {
    if (part.end <= part.start) continue
    endpoint(part.start).open.push(part)
    endpoint(part.end).close.push(part)
  }
  const active = new Set<Piece>()
  const slices: Piece[] = []
  const totals: Record<Phase, number> = { model: 0, decision: 0, action: 0, gap: 0, concurrent: 0 }
  let prev = 0
  for (const [at, edge] of [...points].sort((a, b) => a[0] - b[0])) {
    if (at > prev) {
      const solo = active.size === 1 ? active.values().next().value : undefined
      const kind = solo?.kind ?? (active.size ? 'concurrent' : 'gap')
      slices.push({ start: prev, end: at, id: solo?.id, kind })
      totals[kind] += at - prev
    }
    for (const part of edge.close) active.delete(part)
    for (const part of edge.open) active.add(part)
    prev = at
  }
  return { wall, slices, totals }
}

export function timeline(entry: ChatEntry) {
  const records: RecordRow[] = []
  const pieces: Piece[] = []
  const base = entry.at
  const wall = entry.duration
  let exact = finite(base) && finite(wall) && wall > 0
  const add = (row: RecordRow) => {
    records.push(row)
    if (
      !finite(base) ||
      !finite(wall) ||
      !finite(row.start) ||
      !finite(row.span) ||
      row.start < base ||
      row.start - base + row.span > wall
    ) {
      exact = false
      return
    }
    const start = row.start - base
    const end = start + row.span
    const id = row.id
    if (row.kind === 'model') {
      pieces.push({ kind: 'model', start, end, id })
      return
    }
    if (row.entry.interrupted || row.entry.status === 'pending' || row.entry.status === 'running') {
      exact = false
      return
    }
    if (row.entry.decision && row.decision === undefined) {
      exact = false
      return
    }
    if (row.entry.decision === 'denied') {
      pieces.push({ kind: 'decision', start, end, id })
    } else {
      const ready = start + (row.decision ?? 0)
      if (ready > start) pieces.push({ kind: 'decision', start, end: ready, id })
      if (end > ready) pieces.push({ kind: 'action', start: ready, end, id })
    }
  }
  const rounds = entry.rounds ?? []
  const steps = entry.steps ?? []
  for (const request of rounds) {
    add({
      id: records.length,
      kind: 'model',
      request,
      round: request.round,
      label: '第 ' + request.round + ' 次请求',
      start: finite(request.startedAt) ? request.startedAt : undefined,
      span: finite(request.elapsedMs) ? request.elapsedMs : undefined,
      issue: [
        'interrupted',
        'cancelled',
        'incomplete',
        'error',
        'length',
        'content_filter',
        'max_tokens',
        'max_output_tokens',
        'failed',
        'refusal',
        'model_context_window_exceeded',
      ].includes(request.finish),
    })
  }
  for (const [order, step] of steps.entries()) {
    const start = finite(step.startedAt) ? step.startedAt : undefined
    const span =
      start !== undefined && finite(step.endedAt) && step.endedAt >= start
        ? step.endedAt - start
        : undefined
    const decision =
      start !== undefined &&
      span !== undefined &&
      finite(step.decisionAt) &&
      step.decisionAt >= start &&
      step.decisionAt - start <= span
        ? step.decisionAt - start
        : undefined
    add({
      id: records.length,
      kind: 'action',
      round: step.round,
      order,
      entry: step,
      start,
      span,
      decision,
      label: actionLabel(step.name),
      issue: step.status !== 'success' || !!step.interrupted,
    })
  }
  records.sort((a, b) => a.round - b.round || a.id - b.id)
  const timed = records.filter((row) => row.span !== undefined).sort((a, b) => b.span! - a.span!)
  const overview = exact && wall && records.length ? account(pieces, wall) : undefined
  const outstanding = records.filter((r) => r.issue).length
  return {
    records,
    overview,
    outstanding,
    longest: timed[0],
    duration: finite(wall) ? wall : undefined,
    models: rounds.length,
    tools: steps.length,
    team: steps.some((s) => s.name === 'consult_team'),
  }
}

export type Detail = ReturnType<typeof timeline>
export function plainReport(info: Detail) {
  const lines = [
    '灵元 · 本次任务用时',
    elapsed(info.duration) + ' · ' + info.models + ' 次请求 · ' + info.tools + ' 次工具调用',
  ]
  const aggregate = info.overview
  if (aggregate) {
    for (const k of phaseOrder)
      if (aggregate.totals[k] > 0) lines.push(phaseNames[k] + ' ' + elapsed(aggregate.totals[k]))
  } else lines.push('时间记录不完整，未计算占比。')
  if (info.team) lines.push('团队分工按一次工具调用记录，成员用量需单独核对。')
  lines.push('')
  for (const row of info.records) {
    const parts = [row.label, elapsed(row.span)]
    if (row.kind === 'model') {
      const u = row.request.usage
      parts.push(u ? u.total.toLocaleString('zh-CN') + ' tokens' : '用量未知')
      if (row.issue) parts.push('请核对')
    } else {
      parts.unshift('第 ' + row.round + ' 轮')
      parts.push(row.entry.interrupted ? '曾中断' : states[row.entry.status] || '未知')
      if (row.decision !== undefined) parts.push('含准备与确认 ' + elapsed(row.decision))
    }
    lines.push(parts.join(' · '))
  }
  return lines.join('\n')
}
