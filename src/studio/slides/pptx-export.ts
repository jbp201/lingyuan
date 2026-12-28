import PptxGenJS from 'pptxgenjs'
import { officeOrder } from './pptx-xml'
import { containsEquation } from './math-text'
import type { Deck, SlideTheme } from '../model'
import { slideLayout } from './layout'
import { bodyLines, themes } from './outline'
import { isData, parseData, type ChartData } from './data'
import { onBrand, reveal, revealCount, seriesColors, type CellStyle, type Piece } from './typography'

const font = 'Microsoft YaHei'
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
    ink = hex(style.ink),
    line = data.kind === 'line',
    horizontal = data.kind === 'bars'
  const colors = seriesColors[theme].slice(0, data.series.length).map(hex)
  const decimal = data.series.some((series) =>
    series.values.some((v) => !Number.isInteger(Number((v * (data.percent ? 100 : 1)).toPrecision(12)))),
  )
  const format = (decimal ? '0.0###' : '0') + (data.percent ? '%' : '')
  const axisFormat = Number.isInteger(data.step * (data.percent ? 100 : 1))
    ? data.percent
      ? '0%'
      : '0'
    : data.percent
      ? '0.0###%'
      : '0.0###'
  const options: PptxGenJS.IChartOpts = {
    ...bounds(piece),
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
    catAxisLabelFontSize: 13,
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
    showValue: data.series.length === 1 && data.labels.length <= 10,
    dataLabelFormatCode: format,
    dataLabelColor: ink,
    dataLabelFontFace: font,
    dataLabelFontSize: 12,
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
    barGapWidthPct: 56,
    barOverlapPct: -8,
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
  const { grid, size, rowHeight, widths } = style
  const rows: PptxGenJS.TableRow[] = [grid.header, ...grid.rows].map((row, i) =>
    row.map((text, j) => ({
      text,
      options: {
        align: j ? 'center' : 'left',
        valign: 'middle',
        bold: !i || !j,
        color: hex(i ? palette.ink : onBrand(theme)),
        fill: { color: hex(!i ? palette.brand : i % 2 ? palette.base : palette.soft) },
      },
    })),
  )
  page.addTable(rows, {
    ...bounds(piece),
    objectName,
    autoPage: false,
    margin: [0.015, 0.115, 0.015, 0.115],
    colW: widths.map((v) => v / 96),
    rowH: rowHeight / 96,
    fontFace: font,
    fontSize: size * 0.75,
    border: { type: 'none' },
    valign: 'middle',
  })
}

export async function writeDeck(title: string, deck: Deck, stepCopies = false): Promise<Uint8Array> {
  const ppt = new PptxGenJS()
  ppt.layout = 'LAYOUT_WIDE'
  ppt.title = title
  ppt.author = '灵元'
  ppt.theme = { headFontFace: font, bodyFontFace: font }
  let emitted = 0
  const charts: ChartData[] = []
  deck.slides.forEach((slide, index) => {
    const theme = slide.theme || deck.theme
    if (isData(slide.layout)) {
      const data = parseData(slide.body, slide.layout)
      if (data.grid && (data.grid.rows.length > 24 || data.grid.header.length > 10))
        throw new Error('第 ' + (index + 1) + ' 页数据过多，请先使用自动排版拆分。')
    }
    if (['steps', 'metrics'].includes(slide.layout) && bodyLines(slide.body).length > 8)
      throw new Error('第 ' + (index + 1) + ' 页条目过多，请先使用自动排版拆分。')
    const all = slideLayout(slide, deck.theme, index + 1, deck.slides.length)
    const count = stepCopies ? revealCount(slide, all) : 1
    for (let step = 1; step <= count; step++) {
      if (++emitted > 300) throw new Error('分步后超过 300 页。请减少步骤或选择普通 PPTX。')
      const page = ppt.addSlide()
      const items = stepCopies ? reveal(all, slide, step) : all
      items.forEach((piece, item) => {
        const color = hex(piece.color),
          pos = bounds(piece)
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
        ].join('|')
        if (piece.chart) {
          charts.push(piece.chart)
          chart(ppt, page, piece, piece.chart, theme, objectName)
        } else if (piece.table) table(page, piece, piece.table, theme, objectName)
        else if (piece.shape === 'image') page.addImage({ ...pos, objectName, data: piece.value })
        else if (piece.shape === 'text')
          page.addText(piece.value ?? '', {
            ...pos,
            objectName,
            bold: !!piece.bold,
            fontFace: font,
            color,
            fontSize: (piece.size ?? 28) * 0.75,
            margin: 0,
            align: piece.align || 'left',
            valign: 'middle',
            fit: 'shrink',
            paraSpaceAfter: 0,
            paraSpaceBefore: 0,
          })
        else
          page.addShape(piece.shape === 'ellipse' ? ppt.ShapeType.ellipse : ppt.ShapeType.rect, {
            ...pos,
            objectName,
            line: { transparency: 100 },
            fill: { color },
          })
      })
      if (slide.notes && step === 1) page.addNotes(slide.notes)
    }
  })
  const formulas = deck.slides.some((slide) =>
    containsEquation([slide.title, slide.body, slide.source, slide.kicker].join('\n')),
  )
  const result = await ppt.write({ outputType: 'uint8array', compression: true })
  if (result instanceof Uint8Array) return officeOrder(result, formulas, charts)
  if (result instanceof ArrayBuffer) return officeOrder(new Uint8Array(result), formulas, charts)
  if (result instanceof Blob)
    return officeOrder(new Uint8Array(await result.arrayBuffer()), formulas, charts)
  throw new Error('演示文件打包失败，请重试。')
}
