import { transcriptLimits, type Cue, type Transcript } from './model'
import { privacy } from './privacy'
import { milliseconds, rangeTime, timecode } from './time'
import { field } from './validate'
import { inspectSubtitle } from './subtitle'

export const products = {
  srt: { label: 'SRT 字幕', title: '字幕', ext: 'srt', mime: 'application/x-subrip' },
  vtt: { label: 'WebVTT 字幕', title: '字幕', ext: 'vtt', mime: 'text/vtt' },
  txt: { label: '纯文字稿', title: '文字稿', ext: 'txt', mime: 'text/plain' },
  interview: {
    label: 'Word 访谈稿',
    title: '访谈文字稿',
    ext: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  minutes: {
    label: 'Word 会议纪要',
    title: '会议纪要',
    ext: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  actions: {
    label: 'Excel 行动表',
    title: '行动清单',
    ext: 'xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  review: {
    label: 'Excel 校对表',
    title: '逐段校对',
    ext: 'xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  copy: {
    label: 'JSON 工作副本',
    title: '灵元文字稿副本',
    ext: 'lytranscript.json',
    mime: 'application/json',
  },
} as const
export type Product = keyof typeof products
export type Scope = 'all' | 'selected' | 'pinned' | 'marked' | 'pending'
export type Speakers = 'none' | 'alias' | 'original'
export interface Options {
  product: Product
  scope: Scope
  onlyVerified: boolean
  byTime: boolean
  from: string
  to: string
  names: Speakers
  aliases: ReadonlyMap<string, string>
  replaceNames: boolean
  title: string
  note: boolean
  owner: boolean
  due: boolean
  status: boolean
  score: boolean
  showTime: boolean
  appendix: boolean
  zero: boolean
  wrap: number
  hideTerms: boolean
  terms: string
}
export const markNames = { decision: '决议', action: '行动项', question: '待确认问题' }
export const category = (p: Product) =>
  p === 'srt' || p === 'vtt'
    ? 'subtitle'
    : p === 'interview' || p === 'minutes'
      ? 'word'
      : p === 'actions' || p === 'review'
        ? 'excel'
        : p === 'txt'
          ? 'plain'
          : 'copy'
export const canAnnotate = (p: Product) => !['srt', 'vtt', 'copy'].includes(p)
export const canAssign = (p: Product) => ['actions', 'review', 'minutes'].includes(p)
export const optionalTime = (p: Product) => p === 'txt' || p === 'interview'
export const initialOptions = (record: Transcript, selected?: string[]): Options => ({
  product: 'srt',
  scope: selected?.length ? 'selected' : 'all',
  onlyVerified: false,
  byTime: false,
  from: '00:00:00.000',
  to: timecode(record.duration),
  names: 'none',
  aliases: new Map(),
  replaceNames: false,
  title: '',
  note: false,
  owner: false,
  due: false,
  status: false,
  score: false,
  showTime: true,
  appendix: false,
  zero: false,
  wrap: 0,
  hideTerms: false,
  terms: '',
})

export interface PublicRow {
  start: number
  end: number
  text: string
  speaker?: string
  note?: string
  owner?: string
  due?: string
  mark?: Cue['mark']
  score?: number
  verified?: boolean
  pinned?: boolean
}
export interface Warning {
  message: string
  count?: number
  lines?: number[]
  positions?: number[]
}
interface Core {
  title: string
  filename: string
  count: number
  matching: number
  warnings: Warning[]
  start: number
  end: number
}
export interface Delivery extends Core {
  kind: 'delivery'
  product: Exclude<Product, 'copy'>
  rows: PublicRow[]
  showTime: boolean
  wrap: number
  offset: number
  replaced: number
  swapped: number
  include: { speaker: boolean; note: boolean; owner: boolean; due: boolean; state: boolean; score: boolean }
}
export interface Copy extends Core {
  kind: 'copy'
  product: 'copy'
  record: Transcript
}
export type Plan = Delivery | Copy
export const stateName = (r: PublicRow) => (r.verified ? '已核对' : r.text.trim() ? '待核对' : '待补文字')
export const titleOf = (settings: Options) => settings.title.trim() || products[settings.product].title

export function safeName(title: string, product: Product) {
  const suffix = '.' + products[product].ext
  const stem = title.toLowerCase().endsWith(suffix) ? title.slice(0, -suffix.length) : title
  // Keep a full extension and enough room for multibyte titles on mobile file systems.
  const clean =
    stem
      .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '-')
      .trim()
      .slice(0, 72)
      .replace(/[\ud800-\udbff]$/, '')
      .replace(/^[. ]+|[. ]+$/g, '') || products[product].title
  const prefix = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? '灵元-' : ''
  return prefix + clean + suffix
}
function times(record: Transcript, o: Options) {
  const a = o.byTime ? rangeTime(o.from) : 0
  const b = o.byTime ? rangeTime(o.to) : record.duration
  milliseconds(b, '结束时间')
  if (o.byTime && (a >= b || b > record.duration))
    throw new Error('时间段的起点要早于终点，并处于整份文字稿的时长内。')
  return { a, b }
}
function sample(record: Transcript, selected: string[] | undefined, opts: Options) {
  const { scope, onlyVerified, product } = opts
  const { a, b } = times(record, opts)
  const ids = new Set(selected ?? [])
  if (scope === 'selected' && !ids.size) throw new Error('还没有选中片段，请更换导出范围。')
  const rows: { cue: Cue; line: number }[] = []
  const empty: number[] = [],
    boundary: number[] = []
  let matching = 0,
    other = 0
  for (const [n, cue] of record.cues.entries()) {
    const i = n + 1
    if (scope === 'selected' && !ids.has(cue.id)) continue
    if (scope === 'pinned' && !cue.pinned) continue
    if (scope === 'marked' && !cue.mark) continue
    if (scope === 'pending' && cue.verified) continue
    if (onlyVerified && !cue.verified) continue
    if (opts.byTime && (cue.start < a || cue.end > b || cue.start >= b)) {
      if (cue.start < b && cue.end > a) boundary.push(i)
      continue
    }
    matching++
    if (
      (product === 'minutes' && !opts.appendix && !cue.mark) ||
      (product === 'actions' && cue.mark !== 'action')
    ) {
      other++
      continue
    }
    if (!cue.text.trim() && product !== 'copy' && product !== 'review') {
      empty.push(i)
      continue
    }
    rows.push({ cue, line: i })
  }
  if (scope === 'selected') {
    const found = record.cues.filter((r) => ids.has(r.id))
    if (found.length !== ids.size || new Set(found.map((r) => r.id)).size !== ids.size)
      throw new Error('已选片段发生变化，请重新选择后导出。')
  }
  const warnings: Warning[] = []
  if (boundary.length)
    warnings.push({
      message: '段跨越时间边界，整段未收录',
      count: boundary.length,
      lines: boundary.slice(0, 5),
    })
  if (other)
    warnings.push({
      message: product === 'actions' ? '段没有行动标记，未写入行动表' : '段未标记，未写入纪要',
      count: other,
    })
  if (empty.length)
    warnings.push({
      message: '个空段已跳过，剩余片段连续编号',
      count: empty.length,
      lines: empty.slice(0, 5),
    })
  if (!rows.length && !(product === 'copy' && !record.cues.length && scope === 'all' && !onlyVerified)) {
    if (!matching && boundary.length)
      throw new Error('只有跨界片段。请扩大时间段，或在编辑器中先拆分原文。')
    if (!matching) throw new Error('这个范围没有符合条件的片段，请更换范围。')
    if (empty.length) throw new Error('符合条件的片段都没有正文。可保留到工作副本或逐段校对表。')
    if (product === 'minutes')
      throw new Error('没有会议标记。请先标记决议、行动或问题，也可勾选附讨论原文。')
    if (product === 'actions') throw new Error('本范围没有标为行动的片段。请先标记，或改用逐段校对表。')
    throw new Error('没有可导出的片段。')
  }
  return { rows, warnings, matching }
}

/** The unredacted source never reaches a public formatter. The only exception
 * is an explicitly named, separately confirmed work copy. */
export function plan(record: Transcript, selected: string[] | undefined, opts: Options): Plan {
  const { product } = opts
  const { rows: subset, warnings, matching } = sample(record, selected, opts)
  const count = subset.length
  const title = field(titleOf(opts), transcriptLimits.title, '交付标题')
  let start = count ? Infinity : 0,
    end = 0
  for (const { cue } of subset) {
    start = Math.min(start, cue.start)
    end = Math.max(end, cue.end)
  }
  if (product === 'copy') {
    return {
      kind: 'copy',
      product,
      title,
      filename: safeName(title, product),
      matching,
      count,
      warnings,
      start,
      end,
      record: { ...record, cues: subset.map(({ cue }) => cue) },
    }
  }
  const { content: mask, speaker, hits, swapped } = privacy(record, opts)
  const filteredTitle = mask(title)
  const captions = category(product) === 'subtitle'
  const offset = captions && opts.zero ? start : 0
  const showTime = optionalTime(product) ? opts.showTime : true
  const include = {
    speaker: opts.names !== 'none',
    note: canAnnotate(product) && opts.note,
    owner: canAssign(product) && opts.owner,
    due: canAssign(product) && opts.due,
    state: canAnnotate(product) && opts.status,
    score: product === 'review' && opts.score,
  }
  const rows: PublicRow[] = []
  const issues = new Map<string, { count: number; lines: number[]; positions: number[] }>()
  function warn(message: string, n: number) {
    const hit = issues.get(message) ?? { count: 0, lines: [], positions: [] }
    hit.count++
    if (captions) hit.positions.push(rows.length)
    if (hit.lines.length < 5) hit.lines.push(n)
    issues.set(message, hit)
  }
  let lastEnd = -1
  let size = 0,
    subtitleSize = 0
  for (const { cue, line } of subset.sort((a, b) => a.cue.start - b.cue.start)) {
    const row: PublicRow = { start: cue.start - offset, end: cue.end - offset, text: mask(cue.text) }
    if (cue.verified !== true) warn('段还没有核对', line)
    if (include.speaker && cue.speaker?.trim()) row.speaker = speaker(cue.speaker)
    if (include.note && cue.note?.trim()) row.note = mask(cue.note)
    if (cue.mark === 'action') {
      if (include.owner && cue.owner?.trim()) row.owner = mask(cue.owner)
      if (include.due && cue.due?.trim()) row.due = mask(cue.due)
    }
    if (include.state) {
      row.verified = !!cue.verified
      row.pinned = !!cue.pinned
    }
    if (include.score && cue.score !== undefined) row.score = cue.score
    if (cue.mark && (include.state || product === 'minutes' || product === 'actions')) row.mark = cue.mark
    if (opts.hideTerms || opts.replaceNames) {
      size +=
        row.text.length +
        (row.speaker?.length ?? 0) +
        (row.note?.length ?? 0) +
        (row.owner?.length ?? 0) +
        (row.due?.length ?? 0)
      if (size > transcriptLimits.characters)
        throw new Error('替换后超过 300 万字符，请缩小范围或改用较短的代号。')
    }
    if (captions) {
      if (cue.end <= cue.start) throw new Error(`原稿第 ${line} 段时长为 0。请延长结束时间后再导出字幕。`)
      if (cue.start < lastEnd) warn('段与前文重叠，保留原时间', line)
      lastEnd = Math.max(lastEnd, cue.end)
      const detail = inspectSubtitle(row, product === 'vtt', opts.wrap)
      const voice = product === 'vtt' ? (row.speaker?.length ?? 0) : 0
      subtitleSize += detail.characters + voice
      if (detail.characters > transcriptLimits.text || voice > transcriptLimits.speaker)
        warn('段超过再导入长度，建议另存工作副本', line)
      if (detail.emptyLines) warn('段含空行，字幕中已合并空行', line)
      if (detail.wide) warn('段超过两行或单行较长，请检查画面', line)
      if (detail.fast) warn('段文字较密，建议复听后拆分', line)
    }
    rows.push(row)
  }
  for (const [message, data] of issues) warnings.push({ message, ...data })
  if (captions && subtitleSize > transcriptLimits.characters)
    warnings.push({ message: '折行后超过再导入的 300 万字符，请另存工作副本。' })
  return {
    kind: 'delivery',
    product,
    title: filteredTitle,
    filename: safeName(filteredTitle, product),
    count,
    matching,
    warnings,
    start,
    end,
    rows,
    showTime,
    wrap: captions ? opts.wrap : 0,
    offset,
    replaced: hits(),
    swapped: swapped(),
    include,
  }
}
