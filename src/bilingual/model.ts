export type Direction = 'en-zh' | 'zh-en'
export type Division = 'smart' | 'blank' | 'line'
export type Term = { en: string; zh: string }
export type Passage = {
  /** Immutable source text and coordinates in the imported copy. */
  original: string
  offset: number
  length: number
  line: number
  page?: number
  ocr?: boolean
  correction?: string
  target: string
  example?: boolean
  draft?: string
  candidate?: string
  note?: string
  reviewed?: boolean
  failure?: string
  keep?: boolean
}
export type Origin = '粘贴文字' | '本机文稿' | '办公文稿' | 'PDF' | '精读示例'
export type Reading = {
  id: string
  title: string
  direction: Direction
  origin: Origin
  itemId?: string
  skipped: number[]
  rows: Passage[]
  anchor?: number
}
export type Summary = Pick<Reading, 'id' | 'title' | 'direction' | 'origin'> & {
  count: number
  translated: number
  updated: number
}
export type Index = {
  current?: string
  items: Summary[]
  terms: Term[]
}

export const maxChars = 180_000
export const maxPassages = 1200
export const maxTarget = 10_000
export const maxTerms = 300
export const maxTermChars = 80
export const label = (dir: Direction) => (dir === 'en-zh' ? '英语 → 中文' : '中文 → 英语')
export const sourceLabel = (dir: Direction) => (dir === 'en-zh' ? '英文原文' : '中文原文')
export const targetLabel = (dir: Direction) => (dir === 'en-zh' ? '中文译文' : '英文译文')
export const sourceOf = (row: Passage) => row.correction ?? row.original
export const targetOf = (row: Passage) => (row.keep && !row.target.trim() ? sourceOf(row) : row.target)
export const pending = (row: Passage) => !row.keep && !row.target.trim()
export const locationOf = (row: Passage) => (row.page ? `第 ${row.page} 页` : `第 ${row.line} 行`)
export const positionOf = (row: Passage, index: number) =>
  `第 ${index + 1} 段 · ${locationOf(row)}${row.ocr ? ' · 识别文字' : ''}`
export function statusOf(row: Passage) {
  if (row.failure) return '需重试'
  if (row.candidate) return '有候选'
  if (row.reviewed) return '已校对'
  if (row.target.trim())
    return row.example ? '示例译文' : row.draft === row.target ? '模型初译' : '人工编辑'
  return row.keep ? '保留原文' : '待译'
}
export function summarize(book: Reading): Summary {
  const { id, title, direction, origin, rows } = book
  return {
    id,
    title,
    direction,
    origin,
    count: rows.length,
    translated: rows.filter((r) => !pending(r)).length,
    updated: Date.now(),
  }
}
export function directionOf(text: string): Direction {
  const head = text.slice(0, 5000)
  const zh = head.match(/\p{Script=Han}/gu)?.length ?? 0
  const en = head.match(/[A-Za-z]/g)?.length ?? 0
  return zh && zh * 2 >= en ? 'zh-en' : 'en-zh'
}
export function readingTitle(title: string, first: string) {
  const value = title.trim() || [...first.replace(/\s+/g, ' ').trim()].slice(0, 36).join('')
  return [...value].slice(0, 90).join('') || '未命名精读'
}
