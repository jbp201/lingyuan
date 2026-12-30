import type { Paper } from '../../model'
import { captionTargets, captionsOf, outlineOf, pictureLine, planFor } from '../thesis/plan'
import { newRules, validThesis } from '../thesis/schema'
import { labelOf, mentionsOf, type Kind, type Label, type Mention, type Span } from './numbers'

export interface Target extends Span {
  kind: Kind
  block: { image?: string; at: number; end: number }
  title: string
  printed?: Label
  source?: Label & Span
  prior?: Label
  outside: boolean
  untitled: boolean
  problem?: string
  repeated: boolean
  uses: number
}
export interface Reference extends Mention {
  current: Target[]
  alternatives: Target[]
  problem?: string
}
export type Line =
  | { type: 'reference'; value: Reference }
  | { type: 'object'; value: Target }
  | { type: 'orphan'; value: Span & { title: string; problem: string } }
export interface Report {
  mode: string
  entries: Target[]
  refs: Reference[]
  lines: Line[]
  chapter: boolean
  history?: string
}

class Unavailable extends Error {}
const modes = { keep: '保留手写编号', chapter: '按章编号', continuous: '全文连续编号' }
function group<T>(items: T[], get: (v: T) => string | undefined) {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const key = get(item)
    if (!key) continue
    const list = map.get(key)
    if (list) list.push(item)
    else map.set(key, [item])
  }
  return map
}

function build(paper: Paper, text: string) {
  if (text.length > 2_000_000)
    throw new Unavailable('正文超过 200 万字符。请先按章节拆分副本，再核对图表引用。')
  const rows = text.split('\n')
  if (rows.length > 75000 || rows.some((s) => s.length > 50000))
    throw new Unavailable('正文超过 75,000 行或有单行超过 5 万字符。请分段后再核对。')
  const starts: number[] = []
  let cursor = 0
  for (const row of rows) {
    starts.push(cursor)
    cursor += row.length + 1
  }
  const layout = paper.layout?.thesis ?? { version: 1, rules: newRules() }
  if (!validThesis(layout)) throw new Unavailable('论文排版方案已失效。请在「排版」中重新选择。')
  const plan = planFor(outlineOf(text), layout)
  if (plan.error) throw new Unavailable(plan.error)
  const mode = layout.rules.captions
  const objects = captionTargets(text)
  if (objects.length > 999) throw new Unavailable('正文超过 999 个图表对象。请分章核对。')
  // This is the exact source-to-caption plan used by the preview and Word.
  const placed = new Map(
    [...captionsOf(text, plan, layout.rules, paper.figures).values()].map((c) => [c.block, c]),
  )
  const excluded = new Set<number>(),
    chapter = new Set<Kind>()
  const identities = new Map<Target, string>()
  let heading = 0,
    section = 0,
    missingImage = false
  const entries = objects.map((item): Target => {
    while (heading < plan.headings.length && plan.headings[heading].line < item.line) {
      const row = plan.headings[heading++]
      if (row.level === 2) section = row.chapter
    }
    const outside = mode === 'chapter' && (!section || item.line < plan.start || item.line >= plan.end)
    const kind = item.figure ? '图' : '表'
    const c = placed.get(item.line)
    const line = c?.line ?? item.line
    for (let n = line; n <= rows.length && starts[n - 1] <= item.blockEnd; n++) excluded.add(n)
    const raw = rows[item.line - 1]
    const image = item.figure ? pictureLine(raw)?.[2] : undefined
    const missing = item.figure && (!image || !paper.figures?.[image])
    if (missing && item.title.trim()) missingImage = true
    const title = item.title.trim()
    const typed = labelOf(title)
    const automatic = !!c?.serial
    const printed = automatic ? labelOf(c.prefix.trim()) : c && typed?.kind === kind ? typed : undefined
    const entry: Target = {
      kind,
      block: { image, at: starts[item.line - 1], end: item.blockEnd },
      line,
      at: item.at,
      end: item.end > item.at ? item.end : starts[item.line - 1] + raw.length,
      title:
        (!automatic && typed?.kind === kind
          ? title.slice(typed.raw.length).replace(/^[\s、:：]+/, '')
          : (c?.text ?? title)) || (title ? '仅有编号' : item.label || '未填写题注'),
      printed,
      outside,
      untitled: !title,
      repeated: false,
      uses: 0,
    }
    if (missing) entry.problem = '本机图片缺失'
    else if (automatic && !printed) throw new Unavailable('当前题号超出可核对范围，请分章检查。')
    else if (c && typed && typed.kind !== kind) entry.problem = '题注类型与对象不符'
    else if (automatic && labelOf(c.text)) entry.problem = '排版后可能出现两个题号'
    if (c?.removed && printed && typed?.kind === kind && printed.key !== typed.key) {
      const start =
        item.at +
        (item.figure
          ? item.title.length - item.title.trimStart().length
          : (rows[line - 1].match(/^\s*表题[：:]\s*/)?.[0].length ?? 0))
      if (text.startsWith(typed.raw, start))
        entry.source = { ...typed, line, at: start, end: start + typed.raw.length }
    }
    if (image) identities.set(entry, '图:' + image)
    if (!item.figure) identities.set(entry, '表:' + text.slice(starts[item.line - 1], item.blockEnd))
    if (printed?.key.includes('-') || typed?.key.includes('-')) chapter.add(kind)
    return entry
  })
  if (mode === 'chapter') {
    chapter.add('图')
    chapter.add('表')
  }
  const printed = group(entries, (e) => e.printed?.key)
  for (const values of printed.values())
    if (values.length > 1) {
      for (const item of values) {
        item.repeated = true
        item.problem = '多条题注使用同一编号'
      }
    }
  const { mentions, unattached } = mentionsOf(text, excluded, chapter)
  const numberedKinds = new Set<Kind>([
    ...entries.filter((e) => e.printed).map((e) => e.kind),
    ...mentions.map((r) => r.kind),
  ])
  const last = new Map<Kind, Target>()
  for (const entry of entries) {
    const { printed: n, kind } = entry
    if (!n && !entry.problem && !entry.outside && (mode !== 'keep' || numberedKinds.has(kind)))
      entry.problem = entry.untitled ? '缺少题注' : '未识别到题号'
    if (mode !== 'keep' || !n || entry.repeated) continue
    const before = last.get(kind)?.printed?.key
    last.set(kind, entry)
    if (!before || entry.problem) continue
    const label = n.key.match(/^(.*?)([1-9]\d*)$/)
    if (!label || label[1].endsWith('0')) continue
    const [, stem, num] = label
    const gap = stem + (+num - 1)
    if (before === stem + (+num - 2) && !printed.has(gap))
      entry.problem = '前一条之后未见' + gap + '，请核对是否留号'
  }
  const unique = group(entries, (e) => identities.get(e))
  return { entries, mentions, unattached, rows, unique, printed, missingImage, mode }
}
type Index = ReturnType<typeof build>

// A saved review version contains text only. Never infer an object from its
// caption alone. Both the old and current reference lines must also be unique.
function compare(current: Index, previous: Index) {
  const oldLines = new Map<string, number>(),
    newLines = new Map<string, number>()
  for (const v of previous.rows) oldLines.set(v, (oldLines.get(v) ?? 0) + 1)
  for (const v of current.rows) newLines.set(v, (newLines.get(v) ?? 0) + 1)
  const same = new Set(
    previous.mentions
      .map((r) => previous.rows[r.line - 1])
      .filter((s) => oldLines.get(s) === 1 && newLines.get(s) === 1),
  )
  let moved = 0
  for (const [key, items] of current.unique) {
    const before = previous.unique.get(key)
    if (items.length !== 1 || before?.length !== 1) continue
    const v = items[0],
      old = before[0]
    if (!old.printed || !v.printed || old.repeated || v.repeated || old.printed.key === v.printed.key)
      continue
    if (v.kind === '图' && (previous.missingImage || current.missingImage)) continue
    if (v.kind === '表' && old.title !== v.title) continue
    v.prior = old.printed
    moved++
  }
  return { same, moved }
}

function analyze(paper: Paper, reference?: string): Report {
  const idx = build(paper, paper.text)
  let history: string | undefined
  let stable: Set<string> | undefined
  if (reference !== undefined) {
    try {
      const old = build(paper, reference)
      const { same, moved } = compare(idx, old)
      stable = same
      history =
        '按当前排版重算旧稿，确认 ' + moved + ' 个图表的编号有变。仅提示两版均唯一且未改写的正文行。'
      if (idx.missingImage || old.missingImage) history += ' 有图片缺失，已跳过图片比对。'
    } catch {
      history = '旧稿无法按当前排版完整核对。只检查当前文稿。'
    }
  }
  const written = group(idx.entries, (v) => v.source?.key)
  const prior = group(idx.entries, (v) => v.prior?.key)
  const refs = idx.mentions.map((m): Reference => {
    const current = idx.printed.get(m.key) ?? []
    if (current.length === 1) current[0].uses++
    const before = stable?.has(idx.rows[m.line - 1]) ? prior.get(m.key) : undefined
    const alternatives = [...new Set([...(written.get(m.key) ?? []), ...(before ?? [])])]
    const problem =
      current.length > 1
        ? '题号对应多个对象'
        : alternatives.length
          ? current.length
            ? '相同题号可能已换对象'
            : '题号可能已变'
          : !current.length
            ? '未匹配到已编号题注'
            : undefined
    return { ...m, current, alternatives, problem }
  })
  const lines: Line[] = [
    ...refs.map((value) => ({ type: 'reference' as const, value })),
    ...idx.entries.map((value) => ({ type: 'object' as const, value })),
    ...idx.unattached.map((place) => ({
      type: 'orphan' as const,
      value: { ...place, title: idx.rows[place.line - 1], problem: '表题未紧邻可识别的表格' },
    })),
  ]
  lines.sort((a, b) => a.value.at - b.value.at)
  return {
    mode: modes[idx.mode],
    entries: idx.entries,
    refs,
    lines,
    history,
    chapter: idx.mode === 'chapter',
  }
}

export function audit(paper: Paper, versionId?: string): Report | string {
  try {
    return analyze(
      paper,
      versionId ? paper.review?.versions.find((v) => v.id === versionId)?.text : undefined,
    )
  } catch (e) {
    return e instanceof Unavailable
      ? e.message
      : e instanceof RangeError
        ? '正文引用或独立表题数量过多，请分章核对。'
        : '本次未能完整核对。请检查排版方案或分章核对。'
  }
}
