import type { CardFace } from '../types'

export const limits = {
  front: 700,
  back: 3500,
  hint: 700,
  source: 220,
  quote: 1600,
  tag: 32,
  tags: 10,
  title: 80,
  import: 800,
  export: 3000,
  fileRows: 10_000,
}
export type Field = keyof CardFace
export const fieldNames: Record<Field, string> = {
  front: '正面',
  back: '反面',
  hint: '提示',
  tags: '标签',
  source: '来源',
  quote: '原句',
}
export const fields = Object.keys(fieldNames) as Field[]
export type Privacy = { source: boolean; quote: boolean }
export type Included = Privacy & { hint: boolean; tags: boolean }

const plain = (item: unknown): item is Record<string, unknown> =>
  !!item && typeof item === 'object' && !Array.isArray(item)

function text(input: unknown, label: string, max: number, required = false) {
  if (typeof input !== 'string') throw new Error(label + '需要是文字。')
  if (required && !input.trim()) throw new Error(label + '不能为空。')
  if (input.length > max) throw new Error(label + '超过 ' + max + ' 个字符。')
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\p{Cs}]/u.test(input))
    throw new Error(label + '含无法使用的特殊字符，请在原文件中修正。')
  return input
}

export const checkedTitle = (title: unknown) => text(title, '卡组标题', limits.title, true)

// Build each card from an allowlist, even if the caller supplies a richer in-memory card.
export function face(input: unknown, include: Included): CardFace {
  if (!plain(input)) throw new Error('卡片结构无效。')
  const front = text(input.front, '正面', limits.front, true)
  const back = text(input.back, '反面', limits.back, true)
  const card: CardFace = { front, back, tags: [] }
  if (include.tags) {
    if (!Array.isArray(input.tags) || input.tags.length > limits.tags)
      throw new Error('标签应该是最多 ' + limits.tags + ' 项的列表。')
    card.tags = Array.from(input.tags, (tag) => text(tag, '每个标签', limits.tag, true))
  }
  for (const key of ['hint', 'source', 'quote'] as const) {
    if (include[key] && input[key] !== undefined) card[key] = text(input[key], fieldNames[key], limits[key])
  }
  return card
}
const everything: Included = { source: true, quote: true, hint: true, tags: true }
export const checkedFace = (raw: unknown) => face(raw, everything)

export function parseCards(source: string) {
  let raw: unknown
  try {
    raw = JSON.parse(source.replace(/^\uFEFF/u, ''))
  } catch {
    throw new Error('文件不是完整的 JSON，请重新选择灵元导出的 .lycards.json。')
  }
  if (
    !plain(raw) ||
    raw.format !== 'lingyuan.study-cards' ||
    raw.version !== 1 ||
    !Array.isArray(raw.cards) ||
    Object.keys(raw).some((field) => !['format', 'version', 'title', 'cards'].includes(field))
  )
    throw new Error('卡片文件类型、版本或字段不符，请使用灵元导出的 .lycards.json。')
  const title = checkedTitle(raw.title)
  if (!raw.cards.length) throw new Error('这份文件没有卡片。')
  if (raw.cards.length > limits.fileRows) throw new Error('文件超过 1 万条，请拆分后导入。')
  const cards = raw.cards.map((item: unknown, index: number) => {
    try {
      if (!plain(item) || Object.keys(item).some((field) => !Object.hasOwn(fieldNames, field)))
        throw new Error('包含无法识别的卡片字段。')
      return checkedFace(item)
    } catch (error) {
      throw new Error('第 ' + (index + 1) + ' 张卡片有误。' + message(error))
    }
  })
  return { title, cards }
}

export const message = (e: unknown) => (e instanceof Error ? e.message : '操作未完成，请检查文件后重试。')

const norm = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
const key = (item: CardFace) => JSON.stringify([norm(item.front), norm(item.back)])

export type Candidate = {
  row: number
  card?: CardFace
  error?: string
}
export type Entry = Candidate & {
  index: number
  key: string
  existing: boolean
  duplicateOf?: number
  different: boolean
  previousAnswers?: readonly string[]
}

export function compare(cards: Candidate[], existing: CardFace[]): Entry[] {
  const here = new Set<string>()
  const previous = new Map<string, string[]>()
  const seen = new Map<string, number>()
  const answers = new Map<string, Set<string>>()
  function note(card: CardFace) {
    const front = norm(card.front)
    if (!answers.has(front)) answers.set(front, new Set())
    answers.get(front)!.add(norm(card.back))
  }
  for (const card of existing) {
    const pair = key(card)
    if (here.has(pair)) continue
    here.add(pair)
    note(card)
    const front = norm(card.front)
    if (!previous.has(front)) previous.set(front, [])
    previous.get(front)!.push(card.back)
  }
  for (const item of cards) if (item.card) note(item.card)
  return cards.map((entry, index) => {
    const card = entry.card
    const pair = card ? key(card) : ''
    const duplicateOf = seen.get(pair)
    if (card && duplicateOf === undefined) seen.set(pair, index)
    const front = card ? norm(card.front) : ''
    return {
      ...entry,
      index,
      key: pair,
      existing: here.has(pair),
      duplicateOf,
      different: !!card && answers.get(front)!.size > 1,
      previousAnswers: here.has(pair) ? undefined : previous.get(front),
    }
  })
}

export function selectedRows(rows: Entry[], includeExisting = false) {
  const unique = new Set<string>()
  const selected = new Set<number>()
  for (const row of rows) {
    if (!row.card || (row.existing && !includeExisting) || unique.has(row.key)) continue
    unique.add(row.key)
    selected.add(row.index)
  }
  return selected
}

export function selectOne(entries: Entry[], chosen: Set<number>, target: Entry) {
  const next = new Set(chosen)
  if (next.has(target.index)) next.delete(target.index)
  else if (target.card) {
    for (const i of next) if (entries[i].key === target.key) next.delete(i)
    if (next.size >= limits.import) throw new Error('一次最多导入 800 张。请先取消勾选其他卡片。')
    next.add(target.index)
  }
  return next
}

export function selection(entries: Entry[], chosen: Set<number>, include: Privacy) {
  if (!chosen.size || chosen.size > limits.import) throw new Error('请先选择 1 到 800 张卡片。')
  const values = entries.filter((row) => chosen.has(row.index))
  if (values.length !== chosen.size || selectedRows(values, true).size !== chosen.size)
    throw new Error('可用卡片已变化，请重新核对。')
  return values.map((row) => face(row.card, { ...include, hint: true, tags: true }))
}

export function exportCards(rows: CardFace[], include: Included): CardFace[] {
  if (!rows.length || rows.length > limits.export) throw new Error('每次导出 1 到 3000 张，请调整范围。')
  return Array.from(rows, (item, index) => {
    try {
      return face(item, include)
    } catch (e) {
      throw new Error('所选第 ' + (index + 1) + ' 张不符合要求。' + message(e))
    }
  })
}

export function serialize(title: string, cards: CardFace[], privacy: Privacy) {
  return JSON.stringify(
    {
      format: 'lingyuan.study-cards',
      version: 1,
      title: checkedTitle(title),
      cards: exportCards(cards, { ...privacy, tags: true, hint: true }),
    },
    null,
    2,
  )
}
