import type { CardFace } from '../types'
import { columnName, delimited, readDelimited } from '../../studio/sheets/delimited'
import {
  checkedFace,
  fields,
  fieldNames,
  message,
  type Candidate,
  type Field,
  type Included,
} from './cards'

export type Line = { row: number; values: string[]; problems?: Map<number, string> }
export type Grid = { rows: Line[]; columns: number[]; notes: string[] }
export type Mapping = Record<Field, number>
export type SheetReader = {
  names: string[]
  load: (sheet: number, delimiter: string) => Grid
  encoding?: string
}

export function grid(rows: Line[], notes: string[] = []): Grid {
  const cols = new Set<number>()
  const available = rows.filter(({ values, problems }) => {
    let keep = false
    values.forEach((v, i) => {
      if (!v?.trim()) return
      cols.add(i)
      keep = true
    })
    for (const i of problems?.keys() ?? []) {
      cols.add(i)
      keep = true
    }
    return keep
  })
  if (!available.length) throw new Error('没有找到可读取的表格内容，请选择其他工作表或文件。')
  return { rows: available, columns: [...cols].sort((a, b) => a - b), notes }
}

export function textReader(text: string, encoding: string): SheetReader {
  return {
    names: ['表格'],
    encoding,
    load: (_, delimiter) =>
      grid(readDelimited(text, delimiter || undefined).map((values, i) => ({ values, row: i + 1 }))),
  }
}

const aliases: Record<Field, string[]> = {
  front: [
    '正面',
    '正面文本',
    '卡片正面',
    '正面(问题)',
    '正面问题',
    '问题',
    '题目',
    '题干',
    '术语',
    '单词',
    '问',
    'front',
    'question',
    'term',
    'q',
    'prompt',
  ],
  back: [
    '反面',
    '背面',
    '反面文本',
    '背面文本',
    '卡片反面',
    '反面(答案)',
    '背面(答案)',
    '反面答案',
    '背面答案',
    '答案',
    '解答',
    '解析',
    '释义',
    '解释',
    '定义',
    '答',
    'back',
    'answer',
    'meaning',
    'definition',
    'a',
  ],
  hint: ['提示', '线索', '提示词', '助记', 'hint', 'clue'],
  tags: ['标签', '分类', 'tags', 'tag'],
  source: ['来源', '出处', '资料来源', 'source', 'reference'],
  quote: ['原句', '原文', '引文', '例句', 'quote', 'example'],
}
export function suggest(sheet: Grid, header?: boolean) {
  const first = sheet.rows[0].values
  const map: Mapping = { front: -1, back: -1, hint: -1, tags: -1, source: -1, quote: -1 }
  const headings = sheet.columns.map((i) => first[i]?.normalize('NFKC').trim().toLowerCase() ?? '')
  for (const key of fields) {
    const position = headings.findIndex((label) => aliases[key].includes(label))
    map[key] = position < 0 ? -1 : sheet.columns[position]
  }
  const hasHeader = header ?? (map.front >= 0 && map.back >= 0)
  if (!hasHeader) for (const key of fields) map[key] = -1
  const spare = sheet.columns.filter((col) => !Object.values(map).includes(col))
  if (map.front < 0) map.front = spare.shift() ?? -1
  if (map.back < 0) map.back = spare.shift() ?? -1
  return { map, header: hasHeader }
}

function tags(text: string) {
  if (!text.trim()) return []
  if (text.trimStart().startsWith('[')) {
    try {
      return JSON.parse(text) as string[]
    } catch {
      throw new Error('标签列表有误，可改用中文分号分隔。')
    }
  }
  return text
    .split(/[,，;；、|\r\n]+/u)
    .map((v) => v.trim())
    .filter(Boolean)
}

export function candidates(table: Grid, map: Mapping, header: boolean): Candidate[] {
  if (map.front < 0 || map.back < 0) throw new Error('至少需要正面和反面两列。请核对分隔符或重新指定列。')
  const used = new Set<number>()
  for (const key of fields) {
    const index = map[key]
    if (index < 0) continue
    if (!table.columns.includes(index)) throw new Error('所选列不存在，请重新指定。')
    if (used.has(index)) throw new Error(columnName(index) + ' 列重复使用，请为每个字段选择不同的列。')
    used.add(index)
  }
  const rows = header ? table.rows.slice(1) : table.rows
  if (!rows.length) throw new Error('表头后没有内容。若第一行就是卡片，请取消「首行为列名」。')
  return rows.map(({ row, values, problems }) => {
    try {
      const pick = (key: Field) => {
        const i = map[key]
        const problem = problems?.get(i)
        if (problem) throw new Error(columnName(i) + row + ' ' + problem)
        return i < 0 ? '' : (values[i] ?? '')
      }
      const card = checkedFace({
        front: pick('front'),
        back: pick('back'),
        tags: tags(pick('tags')),
        hint: pick('hint') || undefined,
        source: pick('source') || undefined,
        quote: pick('quote') || undefined,
      })
      return { row, card }
    } catch (error) {
      return { row, error: message(error) }
    }
  })
}

export function tableFields(include: Included) {
  return fields.filter((key) => key === 'front' || key === 'back' || include[key])
}

export function cellValue(row: CardFace, field: Field): string {
  if (field !== 'tags') return row[field] ?? ''
  const complex = row.tags.some(
    (tag) => /[,，;；、|\n\r]/.test(tag) || tag.trim() !== tag || tag.startsWith('['),
  )
  return complex ? JSON.stringify(row.tags) : row.tags.join('；')
}

// Delimited text files carry no cell type. Protect expression-like starts, including full-width
// input and starts inside a multiline field. A plain signed decimal stays human readable.
export function literal(text: string) {
  return text.replace(/[^\n\r\t]+/gu, (part) => {
    const start = part
      .normalize('NFKC')
      .replace(/^[\s\p{Cc}\p{Cf}]+/u, '')
      .trimEnd()
    return /^[=+@-]/.test(start) && !/^[+-](?:\d+(?:\.\d*)?|\.\d+)%?$/.test(start) ? "'" + part : part
  })
}

export function asText(cards: CardFace[], include: Included, delimiter: '\t' | ',') {
  const keys = tableFields(include)
  const rows = cards.map((item) => keys.map((field) => literal(cellValue(item, field))))
  return '\uFEFF' + delimited([keys.map((field) => fieldNames[field]), ...rows], delimiter)
}
