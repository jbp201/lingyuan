import PptxGenJS from 'pptxgenjs'
import { officeOrder } from '../slides/pptx-xml'
import type { ChartData } from '../slides/data'
import type { Box, Chart, Code, Group, Matrix, Plan } from './drawing'
import { ready } from './layout'

const font = 'Microsoft YaHei'
const hex = (color: string) => color.slice(1)
const place = (g: Group, box: Box) => ({
  x: (g.x + box.x) / 72,
  y: (g.y + box.y) / 72,
  w: box.w / 72,
  h: box.h / 72,
})

function addTable(page: PptxGenJS.Slide, plan: Plan, g: Group, item: Matrix, objectName: string) {
  const { grid, size, widths, heights } = item
  const { palette: p } = plan
  const rows: PptxGenJS.TableRow[] = [grid.header, ...grid.rows].map((row, i) =>
    row.map((text, j) => ({
      text,
      options: {
        align: j ? 'center' : 'left',
        valign: 'middle',
        bold: !i || !j,
        color: hex(i ? p.ink : '#FFFFFF'),
        fill: { color: hex(!i ? p.dark : i % 2 ? '#FFFFFF' : p.light) },
      },
    })),
  )
  page.addTable(rows, {
    ...place(g, item),
    objectName,
    autoPage: false,
    margin: [0, (size * 0.4) / 72, 0, (size * 0.4) / 72],
    colW: widths.map((n) => n / 72),
    rowH: heights.map((n) => n / 72),
    fontFace: font,
    fontSize: size,
    border: { type: 'none' },
    valign: 'middle',
  })
}
function decimals(values: number[], percent: boolean) {
  let places = 0
  for (const value of values) {
    const shown = Number((value * (percent ? 100 : 1)).toPrecision(12))
    let n = 0
    while (n < 12 && Number(shown.toFixed(n)) !== shown) n++
    places = Math.max(places, n)
  }
  return (places ? '0.' + '0'.repeat(places) : '0') + (percent ? '%' : '')
}
function addChart(
  ppt: PptxGenJS,
  page: PptxGenJS.Slide,
  plan: Plan,
  g: Group,
  item: Chart,
  objectName: string,
) {
  const { data, size, valueLabels } = item
  const p = plan.palette,
    ink = hex(p.ink)
  const colors = p.series.slice(0, data.series.length).map(hex)
  const rule = hex(p.rule)
  const line = data.kind === 'line',
    bars = data.kind === 'bars'
  const format = decimals(
    data.series.flatMap((s) => s.values),
    data.percent,
  )
  const opts: PptxGenJS.IChartOpts = {
    ...place(g, item),
    objectName,
    lang: 'zh-CN',
    showTitle: false,
    chartColors: colors,
    invertedColors: colors,
    showLegend: true,
    legendPos: 't',
    legendFontFace: font,
    legendFontSize: size,
    legendColor: ink,
    catAxisLabelFontFace: font,
    catAxisLabelFontSize: size,
    catAxisLabelColor: ink,
    catAxisLabelPos: 'low',
    valAxisLabelFontFace: font,
    valAxisLabelFontSize: size,
    valAxisLabelColor: ink,
    valAxisLabelPos: 'low',
    valAxisLabelFormatCode: decimals([data.step], data.percent),
    valLabelFormatCode: format,
    valAxisMinVal: data.min,
    valAxisMaxVal: data.max,
    valAxisMajorUnit: data.step,
    catAxisLineShow: true,
    catAxisLineColor: rule,
    valAxisLineShow: false,
    catAxisMajorTickMark: 'none',
    valAxisMajorTickMark: 'none',
    catGridLine: { style: 'none' },
    valGridLine: { color: rule, size: size * 0.047, style: 'solid' },
    showValue: valueLabels,
    dataLabelFormatCode: format,
    dataLabelColor: ink,
    dataLabelFontFace: font,
    dataLabelFontSize: size,
    dataLabelPosition: line ? 't' : 'outEnd',
    showLabel: false,
    showCatAxisTitle: !!data.category,
    catAxisTitle: data.category,
    catAxisTitleColor: ink,
    catAxisTitleFontFace: font,
    catAxisTitleFontSize: size,
    lineDataSymbol: 'circle',
    lineDataSymbolSize: Math.round(size * 0.52),
    lineSize: size * 0.18,
    lineSmooth: false,
    chartArea: { fill: { color: 'FFFFFF' } },
    plotArea: { fill: { color: 'FFFFFF' } },
    barGrouping: 'clustered',
    barDir: bars ? 'bar' : 'col',
    barGapWidthPct: 46,
    barOverlapPct: -8,
  }
  if (bars) Object.assign(opts, { catAxisOrientation: 'maxMin' })
  const series = data.series.map((s) => ({
    name: s.name,
    labels: data.labels.slice(),
    values: s.values.slice(),
  }))
  page.addChart(line ? ppt.ChartType.line : ppt.ChartType.bar, series, opts)
}

/** Construct a single, portable QR bitmap directly from integer modules. */
function qrImage(item: Code) {
  const canvas = document.createElement('canvas')
  const scale = 12
  canvas.width = canvas.height = item.side * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法在此设备生成二维码。')
  const r = canvas.width / item.w
  for (const part of item.parts) {
    ctx.fillStyle = part.color
    ctx.fillRect(
      Math.round((part.x - item.x) * r),
      Math.round((part.y - item.y) * r),
      Math.round(part.w * r),
      Math.round(part.h * r),
    )
  }
  return canvas.toDataURL('image/png')
}
export async function editablePoster(
  title: string,
  plan: Plan,
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  ready(plan)
  signal.throwIfAborted()
  const ppt = new PptxGenJS()
  ppt.defineLayout({ name: 'LY_ACADEMIC_POSTER', width: plan.w / 72, height: plan.h / 72 })
  ppt.layout = 'LY_ACADEMIC_POSTER'
  ppt.author = '灵元'
  ppt.title = title
  ppt.theme = { headFontFace: font, bodyFontFace: font }
  const page = ppt.addSlide()
  const charts: ChartData[] = []
  for (const [index, g] of plan.groups.entries()) {
    signal.throwIfAborted()
    for (const [n, item] of g.items.entries()) {
      const objectName = `海报 ${index + 1} · ${item.kind} ${n + 1}`
      if (item.kind === 'chart') {
        addChart(ppt, page, plan, g, item, objectName)
        charts.push(item.data)
      } else if (item.kind === 'table') {
        addTable(page, plan, g, item, objectName)
      } else if (item.kind === 'image' || item.kind === 'qr') {
        page.addImage({
          ...place(g, item),
          objectName,
          data: item.kind === 'image' ? item.image.data : qrImage(item),
        })
      } else if (item.kind === 'text') {
        page.addText(item.rows.join('\n'), {
          ...place(g, item),
          objectName,
          color: hex(item.color),
          bold: item.bold,
          fontFace: font,
          fontSize: item.size,
          align: item.align,
          valign: 'middle',
          lineSpacing: item.step,
          margin: 0,
          wrap: false,
          fit: 'shrink',
          paraSpaceAfter: 0,
          paraSpaceBefore: 0,
          lang: 'zh-CN',
        })
      } else if (item.kind === 'line') {
        page.addShape(ppt.ShapeType.line, {
          objectName,
          x: (g.x + Math.min(item.x, item.x2)) / 72,
          y: (g.y + Math.min(item.y, item.y2)) / 72,
          w: Math.abs(item.x2 - item.x) / 72,
          h: Math.abs(item.y2 - item.y) / 72,
          flipV: (item.x2 - item.x) * (item.y2 - item.y) < 0,
          line: { width: item.weight, color: hex(item.color) },
        })
      } else
        page.addShape(item.kind === 'rect' ? ppt.ShapeType.rect : ppt.ShapeType.ellipse, {
          ...place(g, item),
          objectName,
          line: { transparency: 100 },
          fill: { color: hex(item.color) },
        })
    }
  }
  progress('封装可编辑对象和数据表')
  const result = await ppt.write({ outputType: 'uint8array', compression: true })
  signal.throwIfAborted()
  const bytes =
    result instanceof Uint8Array
      ? result
      : result instanceof ArrayBuffer
        ? new Uint8Array(result)
        : result instanceof Blob
          ? new Uint8Array(await result.arrayBuffer())
          : null
  if (!bytes) throw new Error('演示文件生成失败，请重试。')
  const out = await officeOrder(bytes, false, charts)
  signal.throwIfAborted()
  return out
}
