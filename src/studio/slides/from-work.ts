import { budget } from '../media'
import type { Deck, Paper, Slide, SlideTheme, Workbook } from '../model'
import { compileCitations } from '../research/citations'
import { address, splitTableRow, widthOf } from '../sheets/delimited'
import { calculator, snapshotCell } from '../sheets/formula'
import { cellsIn, parseRange, rangeName } from '../sheets/ranges'
import { chartType, splitSlide, textGroups } from './arrange'
import { gridText, pageData, numeric, printNumber, toChart, type DataLayout, type Grid } from './data'

export interface DraftDeck {
  deck: Deck
  warnings: string[]
}
export interface Chapter {
  name: string
  lines: string[]
  index: number
}
const titleOf = (text: string) =>
  text
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/\*\*/g, '')
function ready(slides: Slide[], theme: SlideTheme, warnings: string[]): DraftDeck {
  if (!slides.length) throw new Error('没有可用于演示的内容。')
  if (slides.length > 300) throw new Error('预计超过 300 页，请减少章节或缩小表格范围。')
  return { deck: { kind: 'slides', active: 0, theme, slides }, warnings }
}
export function chaptersOf(title: string, paper: Paper) {
  let heading = title
  const chapters: Chapter[] = []
  const notes: string[] = []
  let current: Chapter = { name: '研究概述', lines: [], index: 0 },
    first = true,
    code = false
  const flush = () => {
    if (current.lines.some((line) => line.trim())) chapters.push(current)
  }
  for (const line of paper.text.replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(line)) {
      code = !code
      continue
    }
    if (!code && /^#{1,4}\s+/.test(line)) {
      if (first && /^#\s+/.test(line)) heading = titleOf(line)
      else {
        flush()
        current = { name: titleOf(line), lines: [], index: chapters.length }
      }
      first = false
      continue
    }
    if (!code && /^\[\^[^\]]+\]:/.test(line)) {
      notes.push(line)
      continue
    }
    if (!line.trim() || line.trim() === '---' || line.trim() === '<!-- page -->') continue
    current.lines.push(line.trim())
    first = false
  }
  flush()
  return { title: heading, chapters, notes }
}

interface PaperOptions {
  selected: Set<number>
  references: boolean
  images: boolean
  includeAuthor: boolean
  theme: SlideTheme
}
export function paperDeck(title: string, paper: Paper, options: PaperOptions): DraftDeck {
  const source = chaptersOf(title, paper)
  const pages: Slide[] = [
    { title: source.title, layout: 'cover', body: options.includeAuthor ? paper.author : '', notes: '' },
  ]
  const warnings: string[] = []
  if (!options.selected.size) throw new Error('请至少选择一个章节。')
  const included = source.chapters.filter((chapter) => options.selected.has(chapter.index))
  let separator = '\n\ue000\ue001\n'
  while (paper.text.includes(separator)) separator += '\ue002'
  const fragment = included.map((chapter) => chapter.lines.join('\n')).join(separator)
  const compiled = compileCitations(fragment, paper.references, paper.citationStyle)
  const bodies = compiled.body.split(separator)
  const notes = source.notes.filter((note) => fragment.includes(note.slice(0, note.indexOf(':'))))
  if (compiled.unresolved.length)
    warnings.push('原文有 ' + compiled.unresolved.length + ' 个未解析的引文标记。')
  if (/\$|\\[([]|\\begin/.test(fragment))
    warnings.push('常见公式可导出为 Office 数学对象。表格、复杂表达式和不兼容软件保留源码。')
  for (const [index, chosen] of included.entries()) {
    const normalized = bodies[index].replace(
      /\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]|\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/g,
      (_all, a, b, c) =>
        '$$' +
        String(a || b || c || '')
          .trim()
          .replace(/\s*\n\s*/g, ' ') +
        '$$',
    )
    const chapter = { ...chosen, lines: normalized.split('\n') }
    const base = { title: chapter.name, kicker: '第 ' + (chapter.index + 1) + ' 节', notes: '' }
    let text: string[] = []
    const flush = () => {
      if (!text.length) return
      const slide = { ...base, body: text.join('\n'), layout: 'bullets' as const }
      pages.push(...splitSlide(slide, true))
      text = []
    }
    for (let i = 0; i < chapter.lines.length; i++) {
      const line = chapter.lines[i]
      if (/^\$\$.*\$\$$/.test(line)) {
        const description = text.length && text.at(-1)!.length <= 105 ? text.pop() : ''
        flush()
        pages.push({ ...base, body: line + (description ? '\n' + description : ''), layout: 'equation' })
        continue
      }
      const image = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)
      if (image && options.images) {
        const figure = paper.figures?.[image[2]]
        if (figure) {
          flush()
          budget(
            pages.map((p) => p.image),
            figure,
          )
          pages.push({ ...base, title: image[1] || chapter.name, body: '', layout: 'image', image: figure })
          continue
        }
        warnings.push('「' + (image[1] || chapter.name) + '」没有可用的本机图片，仅保留图题。')
      }
      if (image) {
        if (image[1]) text.push(image[1])
        continue
      }
      const rule = chapter.lines[i + 1]
      if (
        line.includes('|') &&
        rule?.includes('|') &&
        splitTableRow(rule).every((value) => /^:?-{3,}:?$/.test(value))
      ) {
        const header = splitTableRow(line)
        const rows: string[][] = []
        i++
        while (chapter.lines[i + 1]?.includes('|')) rows.push(splitTableRow(chapter.lines[++i]))
        if (header.length >= 2 && rows.length && rows.every((row) => row.length === header.length)) {
          flush()
          const pagesOfTable = pageData({ header, rows }, 'table')
          pagesOfTable.forEach((grid, index) =>
            pages.push({
              ...base,
              body: gridText(grid),
              layout: 'table',
              source: pagesOfTable.length > 1 ? '表格 ' + (index + 1) + ' / ' + pagesOfTable.length : '',
            }),
          )
        } else text.push(header.join(' · '), ...rows.map((row) => row.join(' · ')))
        continue
      }
      text.push(line.replace(/^>\s*/, '').replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1'))
    }
    flush()
    if (pages.length > 300) throw new Error('章节内容过多，请分主题生成。')
  }
  if (options.references && compiled.references.length) {
    const chunks = textGroups(compiled.references.join('\n'), 3, 146)
    chunks.forEach((body, i) =>
      pages.push({
        title: '参考文献' + (i ? '（续）' : ''),
        body,
        notes: '',
        layout: 'bullets',
        kicker: '附录',
      }),
    )
  }
  if (notes.length) {
    warnings.push(notes.length + ' 条脚注已整理到独立说明页。')
    for (const body of textGroups(notes.join('\n')))
      pages.push({ title: '脚注与说明', body, notes: '', layout: 'bullets', kicker: '附录' })
  }
  return ready(pages, options.theme, warnings)
}

export function usedArea(book: Workbook, index: number) {
  const { rows } = book.sheets[index]
  let last = rows.length - 1
  while (last > 0 && !rows[last].some((value) => value.trim())) last--
  return rangeName({ top: 0, left: 0, bottom: last, right: Math.max(0, widthOf(rows) - 1) })
}

export function sheetGrid(book: Workbook, index: number, area: string, firstHeader = true) {
  const range = parseRange(area)
  if (!range || cellsIn(range) > 50000) throw new Error('请输入有效表格范围，一次最多 5 万格。')
  if (range.left === range.right) throw new Error('请选择至少两列，第一列通常为类别。')
  if (range.right - range.left >= 60 || range.bottom - range.top > 1500)
    throw new Error('一次最多 60 列、1,500 行，请缩小区域。')
  const sheet = book.sheets[index]
  const evaluate = calculator(book)
  const rows: string[][] = []
  let errors = 0
  for (let at = range.top; at <= range.bottom; at++) {
    const row: string[] = []
    for (let col = range.left; col <= range.right; col++) {
      const raw = sheet.rows[at]?.[col] || ''
      if (raw.startsWith('=') || sheet.percentFormats?.[address(at, col)]) {
        const cell = evaluate(at, col, index)
        if (cell.error) errors++
        row.push(snapshotCell(sheet, at, col, cell.value))
      } else row.push(raw.replace(/^'/, ''))
    }
    if (row.some((v) => v.trim())) rows.push(row)
  }
  if (rows.length < Number(firstHeader) + 1) throw new Error('请保留至少一行有效记录。')
  const header = firstHeader ? rows.shift()! : rows[0].map((_, i) => '列 ' + (i + 1))
  return { header: header.map((name, i) => name || '列 ' + (i + 1)), rows, errors }
}

export interface WorkbookOptions {
  theme: SlideTheme
  sheet: number
  area: string
  firstHeader: boolean
  category: number
  columns?: number[]
  graph: 'auto' | 'line' | 'columns' | 'bars' | 'none'
  table: boolean
  stats: boolean
  omitTotals: boolean
}
export function selectSeries(grid: Grid, column: number, columns?: number[], omitTotals = true) {
  const compact = grid.rows.filter(
    (row) => !omitTotals || !/^(?:总计|合计|小计|总数|总和|sum|total)$/i.test(row[column]?.trim()),
  )
  const numericColumns = grid.header.flatMap((_, i) =>
    i !== column && compact.length && compact.every((row) => numeric(row[i])) ? [i] : [],
  )
  const chosen = columns ?? numericColumns.slice(0, Math.min(3, numericColumns.length))
  const order = [column, ...chosen]
  return {
    numericColumns,
    chosen,
    chart: {
      header: order.map((i) => grid.header[i]),
      rows: compact.map((row) => order.map((i) => row[i])),
    },
  }
}

export function workbookDeck(title: string, book: Workbook, opts: WorkbookOptions): DraftDeck {
  const grid = sheetGrid(book, opts.sheet, opts.area, opts.firstHeader)
  const { chart, chosen } = selectSeries(grid, opts.category, opts.columns, opts.omitTotals)
  const name = book.sheets[opts.sheet].name
  const source = name + ' · ' + opts.area
  const warnings: string[] = []
  const slides: Slide[] = [{ title, layout: 'cover', body: name, source: opts.area, notes: '' }]
  const { table, stats, graph } = opts
  if (grid.errors) warnings.push('有 ' + grid.errors + ' 个公式返回错误，已按原错误值保留。')
  if (!chart.rows.length && !table) throw new Error('没有可用数据，请检查所选范围。')
  if (chart.rows.length !== grid.rows.length) warnings.push('图表和统计不含合计行，数据表保留全部记录。')
  if ((stats || graph !== 'none') && !chosen.length && !table) throw new Error('请选择一列完整的数值数据。')
  if (!chosen.length && (stats || graph !== 'none')) warnings.push('没有选择完整的数值列，仅生成数据表。')
  if (chosen.length && stats) {
    const data = toChart(
      { header: chart.header.slice(0, 2), rows: chart.rows.map((r) => r.slice(0, 2)) },
      'columns',
    )
    const { values } = data.series[0]
    const format = (n: number) => printNumber(Number(n.toPrecision(5)), data.percent)
    slides.push({
      title: chart.header[1] + ' · 数值概览',
      kicker: '描述统计',
      source,
      layout: 'metrics',
      notes: '',
      body: [
        '最小值：' + format(Math.min(...values)),
        '平均值：' + format(values.reduce((a, b) => a + b, 0) / values.length),
        '最大值：' + format(Math.max(...values)),
      ].join('\n'),
    })
  }
  function add(grid: Grid, layout: DataLayout, title: string) {
    const pages = pageData(grid, layout)
    if (slides.length + pages.length > 300) throw new Error('拆分后超过 300 页，请调整区域。')
    pages.forEach((page, index) => {
      if (layout !== 'table') toChart(page, layout)
      slides.push({
        title: title + (pages.length > 1 ? '（' + (index + 1) + ' / ' + pages.length + '）' : ''),
        kicker: layout === 'table' ? '数据明细' : '指标对照',
        notes: '',
        layout,
        source,
        body: gridText(page),
      })
    })
  }
  if (chosen.length && graph !== 'none')
    add(chart, graph === 'auto' ? chartType(chart) : graph, chart.header.slice(1).join('、'))
  if (table) add(grid, 'table', name)
  if (slides.length === 1) throw new Error('请至少生成一页图表、概览或数据表。')
  return ready(slides, opts.theme, warnings)
}
