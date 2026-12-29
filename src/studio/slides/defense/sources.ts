import type { Paper, Workbook } from '../../model'
import { flushStudioItem, loadWork, listStudioItems } from '../../library'
import { parseRange, rangeName } from '../../sheets/ranges'
import { columnName } from '../../sheets/delimited'
import { citationTokens } from '../../research/citations'
import { selectSeries, sheetGrid } from '../from-work'
import { type Grid, toChart } from '../data'
import { chartType } from '../arrange'
import {
  excerptOf,
  type Card,
  type Material,
  type Plot,
  type RangeSpec,
  type SheetItem,
  type PaperItem,
  type Project,
} from './model'

export interface Book {
  id: string
  title: string
  book: Workbook
  revision: number
  updated: number
  created: number
}
export async function loadBook(scope: string, id: string, signal: AbortSignal): Promise<Book> {
  signal.throwIfAborted()
  await flushStudioItem(id, scope)
  signal.throwIfAborted()
  const work = await loadWork(id, scope)
  signal.throwIfAborted()
  if (work.content.kind !== 'sheet') throw new Error('工作簿已移除，请重新选择。')
  return {
    id,
    title: work.title,
    book: work.content,
    revision: work.revision,
    updated: work.updatedAt,
    created: work.createdAt,
  }
}

export function makeSheet(book: Book, spec: RangeSpec): SheetItem {
  const tab = book.book.sheets[spec.sheet]
  if (!tab || spec.work !== book.id) throw new Error('该工作表已不存在，请重新选择。')
  const area = parseRange(spec.area)
  if (!area) throw new Error('请输入有效区域，例如 A1:D20。')
  const normalized = rangeName(area)
  const grid = sheetGrid(book.book, spec.sheet, normalized, spec.firstHeader)
  return {
    source: 'workbook',
    kind: 'sheet',
    spec: { ...spec, area: normalized },
    title: book.title,
    sheetName: tab.name,
    revision: book.revision,
    updated: book.updated,
    created: book.created,
    grid: { header: grid.header, rows: grid.rows },
    errors: grid.errors,
    blanks: Math.max(0, area.bottom - area.top + 1 - grid.rows.length - (spec.firstHeader ? 1 : 0)),
  }
}

export function columnOf(item: Material, index: number) {
  return item.source === 'paper'
    ? '第 ' + (index + 1) + ' 列'
    : columnName((parseRange(item.spec.area)?.left ?? 0) + index)
}
export function allColumns(grid: Grid, category = 0) {
  return grid.header.flatMap((_, i) => (i === category ? [] : [i]))
}
export const personalColumn = (name: string) =>
  /姓名|学号|工号|电话|手机|邮件|邮箱|身份证|住址|联系方式|学生编号|人员编号|成员编号|\b(?:e-?mail|name|phone|id)\b/i.test(
    name,
  )
export function defaultPlot(item: Material): Plot | undefined {
  const grid = item.grid
  if (!grid || !grid.header.length) return
  const table: Plot = { layout: 'table', category: 0, columns: allColumns(grid), omitTotals: false }
  if (item.source === 'paper') return table
  const first = selectSeries(grid, 0, undefined, true).numericColumns.find(
    (i) => !personalColumn(grid.header[i]),
  )
  if (first === undefined) return table
  const { chart, chosen } = selectSeries(grid, 0, [first], true)
  const layout = chartType(chart)
  try {
    toChart(chart, layout)
    return { layout, category: 0, columns: chosen, omitTotals: true }
  } catch {
    return table
  }
}

/** Titles, values and exclusions use exactly the previewed columns. Validate the complete
 * grid before pagination, so a mixed-unit chart cannot be made valid by splitting it. */
export function projectGrid(grid: Grid, plot: Plot) {
  const { layout, category, columns, omitTotals } = plot
  const order = [category, ...columns]
  if (
    order.some((n) => !Number.isInteger(n) || n < 0 || n >= grid.header.length) ||
    new Set(order).size !== order.length
  )
    throw new Error('列选择已失效，请重新选择类别和数据列。')
  if (columns.length < 1) throw new Error('请选择至少一列数据。')
  const { chart } = selectSeries(grid, category, columns, omitTotals)
  if (!chart.rows.length) throw new Error('筛选后没有可展示的记录，请检查合计行。')
  if (layout !== 'table') toChart(chart, layout)
  return { shown: chart, omitted: grid.rows.length - chart.rows.length }
}
export function cardOf(material: Material): Card {
  if (material.problem) throw new Error(material.problem)
  if (material.kind === 'speaker') throw new Error('稿中讲稿只能加入演讲备注。')
  return {
    id: crypto.randomUUID(),
    material,
    title: '',
    unit: '',
    plot: defaultPlot(material),
    notes: '',
    remarks: [],
    textStyle: 'quote',
  }
}
export function quoteFor(item: PaperItem, span?: { start: number; end: number }) {
  if (item.problem) throw new Error(item.problem)
  if (item.kind !== 'text' && item.kind !== 'speaker') throw new Error('请选择完整文字或原文中的一段。')
  const part = excerptOf(item, span?.start ?? 0, span?.end ?? item.text.length)
  if (span)
    for (const token of [citationTokens(), /\[\^([^\]\n]+)\]/g]) {
      for (const hit of item.text.matchAll(token)) {
        if (!hit[1]) continue
        const inside = (at: number) => at > hit.index && at < hit.index + hit[0].length
        if (inside(part.start) || inside(part.end))
          throw new Error('选区截断了引文或脚注标记。请保留完整标记，或避开它。')
      }
    }
  return part
}

export async function digest(value: unknown) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
}

export async function paperStamp(paper: Paper) {
  const refs = paper.references.map(
    ({
      key,
      title,
      type,
      authors,
      year,
      publication,
      publisher,
      place,
      volume,
      issue,
      pages,
      doi,
      url,
      flag,
    }) => [
      key,
      title,
      type,
      authors,
      year,
      publication,
      publisher,
      place,
      volume,
      issue,
      pages,
      doi,
      url,
      flag,
    ],
  )
  return digest([
    paper.text,
    paper.author,
    paper.citationStyle,
    refs,
    paper.layout?.thesis,
    Object.entries(paper.figures ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  ])
}
export async function bookStamp(item: SheetItem) {
  return digest([item.sheetName, item.spec, item.grid, item.errors, item.blanks])
}
export class ChangedRange extends Error {
  constructor(readonly card: number) {
    super(`第 ${card + 1} 张证据页的工作簿已变更或移除。请重新选择数据并核对标题与讲稿。`)
  }
}
export async function checkMaterials(
  scope: string,
  paperId: string | undefined,
  title: string,
  stamp: string,
  project: Project,
  signal: AbortSignal,
  step: (label: string) => void,
) {
  const grouped = new Map<string, SheetItem[]>()
  for (const { material } of project.cards) {
    if (material.source !== 'workbook') continue
    if (!grouped.has(material.spec.work)) grouped.set(material.spec.work, [])
    const items = grouped.get(material.spec.work)!
    if (!items.includes(material)) items.push(material)
  }
  const origins = new Set(grouped.keys())
  if (paperId) origins.add(paperId)
  const versions = async () =>
    JSON.stringify(
      (await listStudioItems(scope))
        .filter((work) => origins.has(work.id))
        .map((work) => [
          work.id,
          work.kind,
          work.createdAt,
          work.updatedAt,
          work.title,
          'revision' in work ? work.revision : null,
        ])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    )
  for (const key of origins) {
    signal.throwIfAborted()
    await flushStudioItem(key, scope)
  }
  const before = await versions()
  let n = 0
  for (const [key, items] of grouped) {
    signal.throwIfAborted()
    step(`复核工作簿 ${++n}/${grouped.size}`)
    const book = await loadBook(scope, key, signal).catch(() => undefined)
    signal.throwIfAborted()
    for (const item of items) {
      let unchanged =
        !!book &&
        item.updated === book.updated &&
        item.created === book.created &&
        item.revision === book.revision &&
        item.title === book.title
      if (unchanged && book) {
        try {
          unchanged = (await bookStamp(item)) === (await bookStamp(makeSheet(book, item.spec)))
        } catch {
          unchanged = false
        }
      }
      signal.throwIfAborted()
      if (!unchanged) {
        const card = project.cards.findIndex((c) => c.material === item)
        throw new ChangedRange(card)
      }
    }
  }
  if (paperId) {
    step('复核论文原文、题录与插图')
    const work = await loadWork(paperId, scope).catch(() => undefined)
    signal.throwIfAborted()
    if (
      !work ||
      work.title !== title ||
      work.content.kind !== 'document' ||
      (await paperStamp(work.content)) !== stamp
    )
      throw new Error('原稿与编排时不一致。请先保存编排草稿，重新打开最新文稿后核对材料。')
  }
  if (before !== (await versions())) throw new Error('复核期间来源发生变化，请重新核对。')
  signal.throwIfAborted()
}
