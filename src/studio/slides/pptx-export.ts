import PptxGenJS from 'pptxgenjs'
import { officeOrder, type ChartSpec } from './pptx-xml'
import type { PageSpec } from './pptx-native'
import { containsEquation } from './math-text'
import type { Deck, SlideTheme } from '../model'
import { slideLayout } from './layout'
import { bodyLines, themes, layouts } from './format'
import { chartFormat, isData, parseData, type ChartData } from './data'
import { tableRow, reveal, revealCount, seriesColors, type CellStyle, type Piece } from './typography'

import { fontFace, hasDesign } from './themes/catalog'
import { columnGap, overlap, plotFrame } from './chart-geometry'
import { unitRun } from './themes/readability'
const hex = (color: string) => color.slice(1)
const bounds = (piece: Piece) => ({ x: piece.x / 96, y: piece.y / 96, w: piece.w / 96, h: piece.h / 96 })

function chart(
  ppt: PptxGenJS,
  page: PptxGenJS.Slide,
  piece: Piece,
  data: ChartData,
  theme: SlideTheme,
  objectName: string,
) {
  const style = themes[theme],
    font = fontFace(theme),
    ink = hex(style.ink),
    line = data.kind === 'line',
    horizontal = data.kind === 'bars'
  const colors = seriesColors[theme].slice(0, data.series.length).map(hex)
  const format = chartFormat(data)
  const axisFormat = chartFormat(data, true)
  const plot = plotFrame(data, piece.w, piece.h, theme)
  const modern = hasDesign(theme)
  const options: PptxGenJS.IChartOpts = {
    ...bounds(piece),
    layout: modern
      ? {
          x: plot.left / piece.w,
          y: plot.top / piece.h,
          w: (plot.right - plot.left) / piece.w,
          h: (plot.bottom - plot.top) / piece.h,
        }
      : undefined,
    objectName,
    lang: 'zh-CN',
    showTitle: false,
    chartColors: colors,
    invertedColors: colors,
    showLegend: true,
    legendPos: 't',
    legendFontFace: font,
    legendFontSize: 14,
    legendColor: ink,
    catAxisLabelFontFace: font,
    catAxisLabelFontSize: modern ? plot.catSize * 0.75 : 13,
    catAxisLabelColor: ink,
    catAxisLabelPos: 'low',
    valAxisLabelFontFace: font,
    valAxisLabelFontSize: 12,
    valAxisLabelColor: ink,
    valAxisLabelPos: 'low',
    valAxisLabelFormatCode: axisFormat,
    valLabelFormatCode: format,
    valAxisMinVal: data.min,
    valAxisMaxVal: data.max,
    valAxisMajorUnit: data.step,
    catAxisLineShow: true,
    catAxisLineColor: hex(style.soft),
    valAxisLineShow: false,
    catAxisMajorTickMark: 'none',
    valAxisMajorTickMark: 'none',
    catGridLine: { style: 'none' },
    valGridLine: { color: hex(style.soft), size: 0.9, style: 'solid' },
    showValue: plot.labels,
    dataLabelFormatCode: format,
    dataLabelColor: ink,
    dataLabelFontFace: font,
    dataLabelFontSize: modern ? plot.valueSize * 0.75 : 12,
    dataLabelFontBold: modern,
    dataLabelPosition: line ? 't' : 'outEnd',
    showLabel: false,
    showCatAxisTitle: false,
    lineDataSymbol: 'circle',
    lineDataSymbolSize: 7,
    lineSize: 2.8,
    lineSmooth: false,
    chartArea: { fill: { color: hex(style.base) } },
    plotArea: { fill: { color: hex(style.base) } },
    barGrouping: 'clustered',
    barDir: horizontal ? 'bar' : 'col',
    barGapWidthPct: columnGap,
    barOverlapPct: overlap,
  }
  // Office defines maxMin for a top-to-bottom category axis. The upstream TS union only lists minMax.
  if (horizontal) Object.assign(options, { catAxisOrientation: 'maxMin' })
  const series = data.series.map((s) => ({
    name: s.name,
    labels: data.labels.slice(),
    values: s.values.slice(),
  }))
  page.addChart(line ? ppt.ChartType.line : ppt.ChartType.bar, series, options)
}
function table(
  page: PptxGenJS.Slide,
  piece: Piece,
  style: CellStyle,
  theme: SlideTheme,
  objectName: string,
) {
  const palette = themes[theme]
  const font = fontFace(theme)
  const { grid, size, rowHeight, widths } = style
  const border = (px: number): PptxGenJS.BorderProps =>
    px ? { type: 'solid', pt: px * 0.75, color: hex(palette.brand) } : { type: 'none' }
  const rows: PptxGenJS.TableRow[] = [grid.header, ...grid.rows].map((row, i) => {
    const paint = tableRow(style, i, theme)
    const lines: PptxGenJS.TableCellProps['border'] = paint.academic
      ? [border(paint.top), border(0), border(paint.bottom), border(0)]
      : undefined
    return row.map((text, j) => ({
      text,
      options: {
        align: style.align[j],
        valign: 'middle',
        bold: !i || !j,
        color: hex(paint.ink),
        fill: { color: hex(paint.fill) },
        border: lines,
      },
    }))
  })
  page.addTable(rows, {
    ...bounds(piece),
    objectName,
    autoPage: false,
    margin: [0.015, 0.115, 0.015, 0.115],
    colW: widths.map((v) => v / 96),
    rowH: style.rowHeights?.map((v) => v / 96) ?? rowHeight / 96,
    fontFace: font,
    fontSize: Math.round(size * 1.5) / 2,
    border: { type: 'none' },
    valign: 'middle',
  })
}

export async function writeDeck(title: string, deck: Deck, stepCopies = false): Promise<Uint8Array> {
  const ppt = new PptxGenJS()
  ppt.layout = 'LAYOUT_WIDE'
  ppt.title = title
  ppt.author = '灵元'
  ppt.theme = { headFontFace: fontFace(deck.theme), bodyFontFace: fontFace(deck.theme) }
  let emitted = 0
  const charts: ChartSpec[] = []
  const pages: PageSpec[] = []
  const layoutsUsed = new Set<string>()
  deck.slides.forEach((slide, index) => {
    const theme = slide.theme || deck.theme
    const font = fontFace(theme)
    if (isData(slide.layout)) {
      const data = parseData(slide.body, slide.layout)
      if (data.grid && (data.grid.rows.length > 24 || data.grid.header.length > 10))
        throw new Error('第 ' + (index + 1) + ' 页数据过多，请先使用自动排版拆分。')
    }
    if (['steps', 'metrics'].includes(slide.layout) && bodyLines(slide.body).length > 8)
      throw new Error('第 ' + (index + 1) + ' 页条目过多，请先使用自动排版拆分。')
    const all = slideLayout(slide, deck.theme, index + 1, deck.slides.length)
    const heading = all.find((piece) => piece.role === 'title')
    const masterName = [
      themes[theme].label,
      layouts[slide.layout],
      heading?.align === 'center' ? '居中' : heading && heading.w < 445 ? '侧题' : '',
      slide.layout === 'cover' && slide.image
        ? { fit: '全图', split: '分栏', backdrop: '底图' }[slide.coverArt || 'fit']
        : '',
      slide.subtitle ? '含副标题' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    if (!layoutsUsed.has(masterName)) {
      ppt.defineSlideMaster({ title: masterName, objects: [] })
      layoutsUsed.add(masterName)
    }
    const count = stepCopies ? revealCount(slide, all) : 1
    for (let step = 1; step <= count; step++) {
      if (++emitted > 300) throw new Error('分步后超过 300 页。请减少步骤或选择普通 PPTX。')
      const page = ppt.addSlide({ masterName })
      const items = stepCopies ? reveal(all, slide, step) : all
      pages.push({ items, ink: themes[theme].brand, number: emitted, font, theme, deckTheme: deck.theme })
      let bg = 0
      while (bg < items.length - 1) {
        const p = items[bg]
        if (p.shape !== 'rect' || p.opacity !== undefined || p.x || p.y || p.w !== 1280 || p.h !== 720)
          break
        page.background = { color: hex(p.color) }
        bg++
      }
      items.forEach((piece, item) => {
        if (item < bg || piece.marker) return
        const color = hex(piece.color),
          pos = bounds(piece)
        if (piece.bullet) {
          pos.x -= 38 / 96
          pos.w += 38 / 96
        }
        const label = piece.chart?.category || ''
        const objectName = [
          'Lingyuan',
          piece.role ?? 'art',
          slide.layout,
          theme,
          item,
          stepCopies ? '' : slide.build || '',
          deck.theme,
          encodeURIComponent(label),
          piece.column ?? '',
          encodeURIComponent(piece.joiner ?? ''),
          slide.coverArt ?? '',
          slide.layout === 'compare' && /\n\s*\n/.test(slide.body) ? 'two' : '',
        ].join('|')
        if (piece.chart) {
          charts.push({ ...piece.chart, source: slide.source, font })
          chart(ppt, page, piece, piece.chart, theme, objectName)
        } else if (piece.table) table(page, piece, piece.table, theme, objectName)
        else if (piece.shape === 'image') page.addImage({ ...pos, objectName, data: piece.value })
        else if (piece.shape === 'text') {
          const measure = unitRun(piece, theme)
          const value = measure
            ? [
                { text: measure.number },
                {
                  text: measure.unit,
                  options: { bold: false, fontSize: Math.round(measure.px * 1.5) / 2 },
                },
              ]
            : (piece.value ?? '')
          page.addText(value, {
            ...pos,
            objectName,
            bold: !!piece.bold,
            fontFace: font,
            color,
            fontSize: Math.round((piece.size ?? 28) * 1.5) / 2,
            lang: 'zh-CN',
            lineSpacing: (piece.size ?? 28) * 0.75 * (piece.leading ?? 1.27),
            margin: 0,
            align: piece.align || 'left',
            valign: 'middle',
            fit: piece.clipped ? 'shrink' : 'none',
            paraSpaceAfter: 0,
            paraSpaceBefore: 0,
          })
        } else
          page.addShape(piece.shape === 'ellipse' ? ppt.ShapeType.ellipse : ppt.ShapeType.rect, {
            ...pos,
            objectName,
            line: { transparency: 100 },
            fill: {
              color,
              transparency: piece.opacity === undefined ? 0 : Math.round(100 * (1 - piece.opacity)),
            },
          })
      })
      if (slide.notes && step === 1) page.addNotes(slide.notes)
    }
  })
  const formulas = deck.slides.some((slide) =>
    containsEquation([slide.title, slide.subtitle, slide.body, slide.source, slide.kicker].join('\n')),
  )
  const result = await ppt.write({ outputType: 'uint8array', compression: true })
  if (result instanceof Uint8Array) return officeOrder(result, formulas, charts, pages)
  if (result instanceof ArrayBuffer) return officeOrder(new Uint8Array(result), formulas, charts, pages)
  if (result instanceof Blob)
    return officeOrder(new Uint8Array(await result.arrayBuffer()), formulas, charts, pages)
  throw new Error('演示文件打包失败，请重试。')
}
