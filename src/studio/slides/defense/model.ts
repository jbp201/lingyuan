import type { Figure, SlideTheme } from '../../model'
import type { DataLayout, Grid } from '../data'

export const labels = {
  text: '原文',
  figure: '插图',
  table: '表格',
  formula: '公式',
  speaker: '原稿讲稿',
  sheet: '工作簿',
}
export type Kind = keyof typeof labels
export type PaperRef = {
  id: string
  line: number
  end: number
  size: number
  kind: Exclude<Kind, 'sheet'>
  stamp: string
}

export interface PaperItem {
  source: 'paper'
  kind: Exclude<Kind, 'sheet'>
  id: string
  line: number
  end: number
  chapter: string
  ancestors: string[]
  heading: string
  label: string
  text: string
  caption?: string
  figure?: Figure
  grid?: Grid
  problem?: string
  lost?: PaperRef
}
export interface Chapter {
  id: string
  title: string
  level: number
  line: number
  count: number
}
export interface PaperParts {
  title: string
  workTitle: string
  items: PaperItem[]
  chapters: Chapter[]
  footnotes: Map<string, string | null>
  messages: string[]
}
export interface RangeSpec {
  work: string
  sheet: number
  area: string
  firstHeader: boolean
}
export interface SheetItem {
  source: 'workbook'
  kind: 'sheet'
  title: string
  sheetName: string
  spec: RangeSpec
  revision: number
  updated: number
  created: number
  grid: Grid
  errors: number
  blanks: number
  problem?: string
  lostStamp?: string
}
export type Material = PaperItem | SheetItem
export const personalText = (item: Material) =>
  item.kind === 'text' && /^\s*\*\*我的(?:观点|归纳)\*\*/.test(item.text)
/** Text is selected directly from the source block. Offsets always refer to that block. */
export type Excerpt = { item: PaperItem; start: number; end: number }
export type Statement = Excerpt & { placement: 'title' | 'aside' }
export type Plot = { layout: DataLayout; category: number; columns: number[]; omitTotals: boolean }
export interface Card {
  id: string
  material: Material
  /** A deliberately authored title, never inferred from measurements. */
  title: string
  unit: string
  span?: { start: number; end: number }
  statement?: Statement
  plot?: Plot
  notes: string
  remarks: Excerpt[]
  textStyle: 'quote' | 'bullets'
}
export interface Project {
  title: string
  theme: SlideTheme
  coverAuthor: boolean
  includeSources: boolean
  includeNames: boolean
  minutes: number
  cards: Card[]
}
export const cardNumber = (index: number) => 'E' + String(index + 1).padStart(2, '0')
export const lineRange = (a: number, b: number) => (a === b ? `第 ${a} 行` : `第 ${a}–${b} 行`)
export const placeOf = (material: Material) =>
  material.source === 'workbook'
    ? material.sheetName + '!' + material.spec.area
    : lineRange(material.line, material.end)
export const textOf = (part: Excerpt) => part.item.text.slice(part.start, part.end)
export const excerptOf = (item: PaperItem, start = 0, end = item.text.length): Excerpt => {
  const value = item.text.slice(start, end)
  const quote = value.trim()
  if (
    !quote ||
    start < 0 ||
    end > item.text.length ||
    end <= start ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end)
  )
    throw new Error('选区已变化，请重新选择文字。')
  const left = start + value.length - value.trimStart().length
  return { item, start: left, end: left + quote.length }
}
export function textPosition(part: Excerpt) {
  const { item, start, end } = part
  const before = item.text.slice(0, start)
  const at = item.line + (before.match(/\n/g)?.length ?? 0)
  const until = at + (item.text.slice(start, end).match(/\n/g)?.length ?? 0)
  const selected = start > 0 || end < item.text.length
  return (
    lineRange(at, until) +
    (selected
      ? ` · 原段 ${Array.from(before).length + 1}–${Array.from(item.text.slice(0, end)).length} 字符`
      : '')
  )
}
export function defaultTitle(card: Card) {
  return card.material.source === 'paper'
    ? card.material.caption || card.material.heading.split(' › ').at(-1) || '文稿材料'
    : card.material.sheetName
}
export function titleOf(card: Card) {
  if (card.statement?.placement === 'title') return textOf(card.statement)
  return card.title.trim() || defaultTitle(card)
}
export function moveCard(cards: Card[], from: number, to: number) {
  if (from === to || from < 0 || from >= cards.length || to < 0 || to >= cards.length) return cards
  const next = [...cards]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
