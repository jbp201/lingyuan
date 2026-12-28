import {
  MB,
  type Bundle,
  type OutputRow,
  type Override,
  type Preview,
  type Rule,
  type Source,
} from './contracts'
import { localDate } from './files'
import { folderMatch, validate } from './rules'

export const indexName = '整理索引.csv'
export const keyOf = (name: string) => name.normalize('NFKC').toLowerCase()
const reserved =
  /^(?:\.|\.{2}|con|prn|aux|nul|clock\$|com[1-9¹²³]|lpt[1-9¹²³]|__proto__|prototype|constructor)(?:\.|$)/i
const unsafe = /[\p{Cc}<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/gu
const natural = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
export const sizeLabel = (n: number) =>
  n >= 1024 * MB
    ? (n / (1024 * MB)).toFixed(2) + ' GiB'
    : n >= MB
      ? (n / MB).toFixed(2) + ' MiB'
      : n >= 1024
        ? (n / 1024).toFixed(1) + ' KiB'
        : n + ' B'
export const statuses = {
  included: '纳入',
  unselected: '未勾选',
  duplicate: '内容重复',
  conflict: '同名跳过',
  invalid: '无法纳入',
}
export const limitFor = (compact: boolean) => (compact ? 48 : 128) * MB
const cut = (name: string, n: number) => {
  const text = name.slice(0, n)
  return (/[\uD800-\uDBFF]$/.test(text) ? text.slice(0, -1) : text).replace(/[ .]+$/, '')
}
function part(input: string, n: number) {
  const text = input
    .normalize('NFC')
    .replace(/[＼／﹨]/gu, '_')
    .replace(/[﹒．]/gu, '.')
    .replace(unsafe, '_')
    .trim()
    .replace(/[ .]+$/, '')
  const value = cut(text, n) || '未命名'
  return reserved.test(keyOf(value)) ? '_' + cut(value, n - 1) : value
}
function safeFolder(raw: string[]) {
  const clean = raw.filter(Boolean)
  const path = clean.length > 4 ? [...clean.slice(0, 3), clean.at(-1)!] : clean
  return path.map((name) => part(name, Math.floor(92 / path.length))).join('/')
}
function fileName(stem: string, ext: string, suffix = '') {
  const room =
    Math.min(96 - ext.length, Math.floor((238 - new TextEncoder().encode(ext).length) / 3)) - suffix.length
  return part(stem, room) + suffix + ext
}
function dateFor(source: Source, rule: Rule): Pick<OutputRow, 'date' | 'via'> {
  if (rule.date !== 'modified' && source.namedDate) return { date: source.namedDate, via: 'name' }
  if (rule.date !== 'name' && source.modified) return { date: localDate(source.modified), via: 'modified' }
  return {}
}
function destination(
  source: Source,
  day: string | undefined,
  rule: Rule,
  custom: (source: Source) => string,
) {
  const date = day || '日期未知',
    month = day?.slice(0, 7) || date
  switch (rule.layout) {
    case 'type':
      return [source.type]
    case 'typeMonth':
      return [source.type, month]
    case 'monthType':
      return [month, source.type]
    case 'month':
      return [month]
    case 'day':
      return [date]
    case 'custom':
      return [custom(source)]
    case 'source':
      return source.directory.split('/').filter(Boolean)
    case 'flat':
      return []
  }
}
export function titleFor(source: Source, folder: string, date: string | undefined, n: number, rule: Rule) {
  const original = rule.find
    ? source.stem.replaceAll(rule.find, () => rule.replace).slice(0, 240)
    : source.stem
  const data: Record<string, string> = {
    name: original,
    n: String(n).padStart(rule.digits, '0'),
    date: date ?? '日期未知',
    month: date?.slice(0, 7) ?? '日期未知',
    year: date?.slice(0, 4) ?? '日期未知',
    type: source.type,
    folder: source.directory.split('/').at(-1) || '根目录',
    group: folder.split('/').at(-1) || '未分类',
  }
  return rule.prefix + rule.pattern.replace(/\{(\w+)\}/g, (_, key) => data[key] ?? '') + rule.suffix
}
export interface Setup {
  files: Source[]
  rule: Rule
  excluded: Set<string>
  preferred: Map<string, string>
  edits: Map<string, Override>
}
export function plan(options: Setup, compact: boolean): Preview {
  const { files, rule, edits, excluded, preferred } = options
  const cap = limitFor(compact)
  const result: Preview = {
    items: [],
    selected: [],
    archive: [],
    duplicateCount: 0,
    conflictCount: 0,
    skipped: 0,
    unchecked: 0,
    indexOnly: 0,
    bytes: 0,
    saved: 0,
    cap,
  }
  try {
    validate(rule)
  } catch (reason) {
    result.problem = reason instanceof Error ? reason.message : '规则不完整。'
    return result
  }
  const custom = folderMatch(rule)
  const byGroup = new Map<string, OutputRow[]>()
  const byId = new Map<string, OutputRow>()
  for (const source of files) {
    const date = dateFor(source, rule)
    const specified = edits.get(source.id)?.folder
    const raw = specified === undefined ? destination(source, date.date, rule, custom) : [specified]
    const folder = safeFolder(raw)
    const invalid = source.invalid || (source.check === 'error' ? '无法完整读取，请重新选择此文件。' : '')
    const row: OutputRow = {
      source,
      ...date,
      folder,
      path: '',
      state: invalid ? 'invalid' : excluded.has(source.id) ? 'unselected' : 'included',
      adjusted: raw.filter(Boolean).join('/') !== folder,
      detail: invalid,
    }
    result.items.push(row)
    byId.set(source.id, row)
    if (source.check === 'skipped') result.unchecked++
  }
  if (rule.order !== 'source')
    result.items.sort((a, b) => {
      if (rule.order === 'size' && a.source.size !== b.source.size) return b.source.size - a.source.size
      if (rule.order === 'date' && a.date !== b.date)
        return (a.date ?? '9999').localeCompare(b.date ?? '9999')
      return natural.compare(a.source.name, b.source.name) || natural.compare(a.source.path, b.source.path)
    })
  for (const row of result.items)
    if (row.source.group) {
      const list = byGroup.get(row.source.group) ?? []
      list.push(row)
      byGroup.set(row.source.group, list)
    }
  for (const [key, members] of byGroup) {
    const elected = preferred.get(key)
    const leader =
      members.find((row) => row.source.id === elected && row.state === 'included') ??
      members.find((row) => row.state === 'included')
    result.duplicateCount += members.length - 1
    for (const row of members) {
      row.count = members.length
      row.duplicate = leader?.source.id
      if (leader && row !== leader && row.state === 'included' && rule.duplicates === 'one') {
        row.state = 'duplicate'
        row.detail = '与 ' + leader.source.name + ' 内容相同'
      }
    }
  }

  // Reserve all output directories before individual filenames to avoid a file/directory
  // collision when the selection came from multiple folders on different platforms.
  const occupied = new Set<string>([keyOf(indexName)])
  const canonical = new Map<string, string>()
  for (const row of result.items)
    if (row.folder && row.state === 'included') {
      const resolved: string[] = []
      for (const segment of row.folder.split('/')) {
        const key = keyOf([...resolved, segment].join('/'))
        if (!canonical.has(key)) canonical.set(key, segment)
        resolved.push(canonical.get(key)!)
        occupied.add(key)
      }
      row.folder = resolved.join('/')
    }
  const counters = new Map<string, number>()
  const nextNumber = new Map<string, number>()
  let part: Bundle | undefined
  let remaining = 0
  for (const row of result.items) {
    const source = row.source
    if (row.state === 'invalid' || row.state === 'duplicate') continue
    const counter = rule.perFolder ? keyOf(row.folder) : ''
    const n = counters.get(counter) ?? rule.start
    const raw = edits.get(source.id)?.stem || titleFor(source, row.folder, row.date, n, rule)
    const name = fileName(raw, source.extension)
    const prefix = row.folder ? row.folder + '/' : ''
    row.path = prefix + name
    row.adjusted ||= name !== raw + source.extension
    if (row.state === 'unselected') continue
    const initial = keyOf(row.path)
    if (occupied.has(initial)) {
      row.conflict = true
      result.conflictCount++
      if (rule.collision === 'skip') {
        row.state = 'conflict'
        row.detail = '目标路径已被使用，按规则跳过'
        continue
      }
      let suffix = nextNumber.get(initial) ?? 2
      do {
        row.path = prefix + fileName(raw, source.extension, ' (' + suffix + ')')
        suffix++
      } while (occupied.has(keyOf(row.path)))
      nextNumber.set(initial, suffix)
      row.detail = '同名，自动追加区分号'
    }
    row.number = n
    counters.set(counter, n + 1)
    occupied.add(keyOf(row.path))
    result.bytes += source.size
    result.selected.push(row)
    const demand = source.size + 4096 + 3 * (source.path.length + row.path.length)
    if (demand > cap - 4096) {
      result.indexOnly++
      continue
    }
    if (!part || demand > remaining) {
      part = { number: result.archive.length + 1, rows: [], bytes: 0 }
      result.archive.push(part)
      remaining = cap - 4096
    }
    row.part = part.number
    part.rows.push(row)
    part.bytes += source.size
    remaining -= demand
  }
  for (const row of result.items)
    if (row.state === 'duplicate') {
      const leader = byId.get(row.duplicate!)
      if (leader?.state === 'included') {
        row.path = leader.path
        result.saved += row.source.size
      } else {
        row.detail = '同组主文件发生命名冲突，请调整名称或改留此份'
      }
    }
  result.skipped = result.items.length - result.selected.length
  return result
}
