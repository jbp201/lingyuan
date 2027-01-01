import type { Deck, Slide, SlideLayout, SlideTheme } from '../model'
import { gridText, isData, pageData, parseData, readGrid, safeRowCount, toChart, type Grid } from './data'
import { slideLayout } from './layout'
import { plotFrame } from './chart-geometry'
import { paginate } from './paginate'
import { barSeries, bodyLines } from './format'
import { captions, pipeBlock, recoverable } from './markdown-grid'
import { builds, cellOverflow, em, metric, wrapText } from './typography'

export type Problem = { message: string; blocking?: boolean; textTable?: boolean }
const previous = new WeakMap<Slide, { theme: SlideTheme; issues: Problem[] }>()
export function inspectSlide(slide: Slide, theme: SlideTheme): Problem[] {
  const hit = previous.get(slide)
  if (hit?.theme === theme) return hit.issues
  const issues = inspectPage(slide, theme)
  previous.set(slide, { theme, issues })
  return issues
}
function inspectPage(slide: Slide, theme: SlideTheme): Problem[] {
  const issues: Problem[] = []
  const warn = (message: string, blocking = false) => issues.push({ message, blocking })
  if (!slide.title.trim()) warn('标题为空。')
  if (
    !slide.body.trim() &&
    !slide.image &&
    slide.layout !== 'cover' &&
    slide.layout !== 'section' &&
    slide.layout !== 'closing'
  )
    warn('正文为空。')
  if (slide.layout === 'equation' && !/^\s*\$\$[^\n]+\$\$/.test(slide.body))
    warn('公式页第一行请用双美元符号包围完整表达式。')
  if (slide.layout === 'image' && !slide.image) warn('缺少配图，暂按文字页显示。')
  if (!isData(slide.layout)) {
    const found = pipeBlock(slide.body)
    if (found && found.kind !== 'code')
      issues.push({
        textTable: true,
        message:
          found.kind === 'problem'
            ? found.reason + ' 当前保留为文字，请分表或调整列数。'
            : recoverable(slide)
              ? '表格仍是文字。请勾选「自动推荐版式」预览可编辑表格。'
              : '表格仍是文字，请单独安排数据表页。',
      })
  }
  if (isData(slide.layout)) {
    const parsed = parseData(slide.body, slide.layout)
    if (parsed.error) warn(parsed.error + ' 当前按原文字段展示。')
    if (parsed.grid) {
      const { grid, chart } = parsed
      if (grid.rows.length > 24 || grid.header.length > 10) warn('超出单页容量，请自动拆分后再导出。', true)
      else if (grid.rows.length > safeRowCount(slide.layout, grid.header.length) || grid.header.length > 6)
        warn('数据过于密集，建议拆成多页并保留列名。')
      if (chart) {
        const plot = plotFrame(chart, 1136, 440, slide.theme ?? theme)
        if (plot.tooLong) warn('类别标签较长，预览会缩写。请改用条形图或缩短名称。')
        if (plot.busyLegend) warn('图例较长，投影时可能显示不全。')
        if (plot.busyValues) warn('数值标签较长，建议改用表格或在原数据中统一换算单位。')
      }
    }
  } else {
    const lines = bodyLines(slide.body)
    if ((slide.layout === 'steps' || slide.layout === 'metrics') && lines.length > 8)
      warn('条目超出单页容量，请自动拆分。', true)
    else if (slide.layout === 'compare' && lines.length < 2) warn('双栏对照至少需要两行。')
    else if (slide.layout === 'metrics' && lines.some((line) => !metric(line).label))
      warn('指标使用“名称：数值｜补充说明”。')
    else if (slide.layout === 'compare') {
      if (lines.length > 8) warn('双栏对照内容较多，请确认两侧文字都能清楚投影。')
    } else if (lines.length > 6) warn('正文要点超过六条，建议拆成多页。')
  }
  if (issues.some((i) => i.blocking)) return issues
  const parts = slideLayout(slide, theme, 1, 1)
  if (parts.some((p) => p.clipped)) warn('有文字超出投影区域，预览末尾显示省略号。')
  if (parts.some((p) => p.role === 'title' && p.size && p.size < 32)) warn('标题字号偏小，请缩短标题。')
  if (
    parts.some(
      (p) => p.role && ['line', 'detail', 'value', 'metric'].includes(p.role) && p.size && p.size < 20,
    )
  )
    warn('正文需要明显缩小才能放下，请减少每页文字。')
  for (const { table } of parts) {
    if (!table) continue
    if (table.size < 18) warn('表格字号偏小。')
    if (cellOverflow(table)) warn('部分单元格过长，投影可能截断。请缩短内容或减少列。')
  }
  return issues
}

export function recommend(slide: Slide): SlideLayout {
  const { body, layout } = slide
  const block = isData(layout) ? undefined : pipeBlock(body)
  if (block) return block.kind === 'table' && recoverable(slide) ? 'table' : layout
  if (
    (slide.image && layout === 'image') ||
    ['cover', 'section', 'closing', 'quote', 'equation'].includes(layout)
  )
    return layout
  if (isData(layout) || layout === 'compare' || layout === 'metrics' || layout === 'steps') return layout
  const lines = bodyLines(body)
  if (lines.length < 2) return layout
  if (body.includes('\t')) {
    try {
      const grid = readGrid(body)
      toChart(grid, 'columns')
      return chartType(grid)
    } catch {
      return 'table'
    }
  }
  if (
    lines.every((line) => !!metric(line).label) &&
    lines.length <= 4 &&
    lines.some((line) => line.includes('｜'))
  )
    return 'metrics'
  if (barSeries(body).length === lines.length) {
    try {
      const grid = readGrid(body, true)
      toChart(grid, 'bars')
      return chartType(grid)
    } catch {
      return 'bullets'
    }
  }
  if (/对比|对照|比较|区别|预期与实际|优缺点|利弊|\bvs\.?\b/i.test(slide.title) && lines.length >= 2)
    return 'compare'
  if (/步骤|操作流程|路线图|时间轴|实施计划|推进计划/.test(slide.title)) return 'steps'
  if (
    /关键指标|数据概览|数说/.test(slide.title) &&
    lines.every((l) => !!metric(l).label && /\d/.test(metric(l).value))
  )
    return 'metrics'
  if (lines.length >= 2 && lines.every((l) => l.includes('｜') || l.includes('|'))) return 'steps'
  return 'bullets'
}

export function chartType(grid: Grid): 'line' | 'columns' | 'bars' {
  if (
    grid.rows.length > 2 &&
    grid.rows.every((row) =>
      /^(?:20\d{2}|[Qq][1-4]|[一二三四]季度|\d+\s*月|第.+?[期周月天年])/.test(row[0]),
    )
  )
    return 'line'
  if (grid.rows.some((row) => em(row[0]) > 5) || grid.rows.length > 6) return 'bars'
  return 'columns'
}

function cut(line: string, budget: number) {
  if (em(line) <= budget) return [line]
  const parts: string[] = []
  let acc = ''
  const sentences = line.match(/[^。！？!?；;]+[。！？!?；;]*|[。！？!?；;]+/gu) || []
  for (const phrase of sentences) {
    if (acc && em(acc + phrase) > budget) {
      parts.push(acc)
      acc = ''
    }
    if (em(phrase) > budget) {
      const rows = wrapText(phrase, budget)
      parts.push(...rows.slice(0, -1))
      acc = rows.at(-1) || ''
    } else acc += phrase
  }
  if (acc) parts.push(acc)
  return parts
}
export function textGroups(text: string, items = 5, measure = 146) {
  const groups: string[][] = []
  let current: string[] = [],
    used = 0
  for (const line of text
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .flatMap((s) => cut(s, Math.min(92, measure)))) {
    const width = em(line)
    if (current.length && (current.length >= items || used + width > measure)) {
      groups.push(current)
      current = []
      used = 0
    }
    current.push(line)
    used += width
  }
  if (current.length) groups.push(current)
  return groups.map((block) => block.join('\n'))
}

function continuation(slide: Slide, index: number, layout: SlideLayout, body: string): Slide {
  return {
    ...slide,
    title: slide.title + (index ? '（续 ' + (index + 1) + '）' : ''),
    body,
    layout,
    image: index ? undefined : slide.image,
    notes: index ? '' : slide.notes,
    build: builds.includes(layout) ? slide.build : undefined,
  }
}

// Explicit auto-layout can repair a previously saved steps/text page.
// Recovery is opt-in and leaves the input slide and all notes intact.
function restoreTable(slide: Slide, smart: boolean): Slide {
  if (!smart || !recoverable(slide) || slide.body.split('\n', 1)[0].includes('\t')) return slide
  const match = pipeBlock(slide.body)
  if (match?.kind !== 'table') return slide
  return {
    ...slide,
    ...captions(slide, match),
    layout: 'table',
    body: gridText(match.grid),
    build: undefined,
  }
}

export function splitSlide(input: Slide, smart = true): Slide[] {
  const slide = restoreTable(input, smart)
  let layout = smart ? recommend(slide) : slide.layout
  if (isData(layout)) {
    try {
      const model = readGrid(slide.body, layout !== 'table')
      const pages = pageData(model, layout)
      if (layout !== 'table') for (const page of pages) toChart(page, layout)
      if (!pages.length) return [slide]
      if (pages.length === 1 && layout === slide.layout) return [slide]
      return pages.map((page, i) => continuation(slide, i, layout, gridText(page)))
    } catch {
      if (!smart) return [slide]
      try {
        const grid = readGrid(slide.body, true)
        return pageData(grid, 'table').map((page, i) => continuation(slide, i, 'table', gridText(page)))
      } catch {
        layout = 'bullets'
      }
    }
  }
  if (!slide.body.trim() || layout === 'equation') return [slide]
  const original = slide.body.split('\n').filter((line) => line.trim())
  if (layout === 'metrics' || layout === 'steps') {
    const limit = layout === 'metrics' ? 3 : 4
    const pages: Slide[] = []
    for (let n = 0; n < original.length; n += limit)
      pages.push(continuation(slide, pages.length, layout, original.slice(n, n + limit).join('\n')))
    return pages
  }
  if (layout === 'compare' && (original.length > 6 || em(slide.body) > 190)) layout = 'bullets'
  if (layout === 'compare') return [slide]
  const chunks =
    layout === 'image'
      ? textGroups(slide.body, 4, 108)
      : layout === 'closing'
        ? textGroups(slide.body, 4, 130)
        : layout === 'quote'
          ? textGroups(slide.body, 3, 96)
          : layout === 'cover' || layout === 'section'
            ? textGroups(slide.body, 3, 72)
            : textGroups(slide.body)
  return chunks.map((chunk, i) =>
    continuation(slide, i, i && ['cover', 'image', 'section'].includes(layout) ? 'bullets' : layout, chunk),
  )
}

export function arrangeDeck(deck: Deck, all: boolean, smart: boolean) {
  const slides: Slide[] = []
  let active = 0
  deck.slides.forEach((slide, i) => {
    if (i === deck.active) active = slides.length
    if (all || i === deck.active) {
      slide = restoreTable(slide, smart)
      const layout = smart ? recommend(slide) : slide.layout
      let model: Grid | undefined
      if (isData(layout)) {
        try {
          model = readGrid(slide.body, layout !== 'table')
        } catch {
          if (!smart) {
            slides.push(slide)
            return
          }
        }
      }
      const chosen = isData(layout) && !model ? 'bullets' : layout
      slides.push(...paginate({ ...slide, layout: chosen }, deck.theme, model))
    } else slides.push(slide)
  })
  if (slides.length > 300) throw new Error('拆分后超过 300 页，请先减少数据量。')
  return { ...deck, slides, active }
}
