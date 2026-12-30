import {
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
} from 'pdf-lib'
import type { SlideTheme } from '../studio/model'
import { slideLayout } from '../studio/slides/layout'
import { bodyLines, themes } from '../studio/slides/outline'
import { isData, parseData, type ChartData } from '../studio/slides/data'
import { cluster, plotFrame } from '../studio/slides/chart-geometry'
import { hasDesign } from '../studio/slides/themes/catalog'
import { tableRow, seriesColors, type Piece } from '../studio/slides/typography'
import { containsEquation } from '../studio/slides/math-text'
import type { PdfInput } from './contracts'
import type { Book, Surface } from './paper'
import { textBox } from './text'
import { outline, type Bookmark } from './navigation'

type Page = { theme: SlideTheme; pieces: Piece[]; equation: boolean; title: string }
const scale = 0.75
export function slidesFor(input: Extract<PdfInput, { kind: 'slides' }>) {
  if (!input.slides.length) throw new Error('没有可导出的幻灯片。')
  if (input.slides.length > 300) throw new Error('单次导出最多支持 300 张幻灯片。')
  const base = input.theme ?? 'iris'
  return input.slides.map((slide, i): Page => {
    const theme = slide.theme ?? base
    const overflow = () => {
      throw new Error('第 ' + (i + 1) + ' 张内容过多，请先使用演示编辑器的自动排版拆分。')
    }
    if (isData(slide.layout)) {
      const { grid } = parseData(slide.body, slide.layout)
      if (grid && (grid.rows.length > 24 || grid.header.length > 10)) overflow()
    }
    if ((slide.layout === 'steps' || slide.layout === 'metrics') && bodyLines(slide.body).length > 8)
      overflow()
    return {
      theme,
      title: slide.title,
      pieces: slideLayout(slide, base, i + 1, input.slides.length),
      equation: slide.layout === 'equation',
    }
  })
}
export function* slideText(pages: Page[]) {
  for (const { pieces } of pages)
    for (const piece of pieces) {
      if (piece.shape === 'text' && piece.value) yield piece.value
      if (piece.chart) {
        yield* piece.chart.labels
        yield* piece.chart.series.map((series) => series.name)
      }
      if (piece.table) {
        yield* piece.table.grid.header
        for (const row of piece.table.grid.rows) yield* row
      }
    }
}

async function plot(sheet: Surface, piece: Piece, data: ChartData, theme: SlideTheme) {
  const palette = themes[theme]
  const colors = seriesColors[theme]
  const x = piece.x * scale,
    y = piece.y * scale,
    w = piece.w * scale,
    h = piece.h * scale
  const side = data.kind === 'bars'
  const plot = plotFrame(data, piece.w, piece.h, theme)
  const modern = hasDesign(theme)
  const start = x + (modern ? plot.left * scale : side ? 142 : 75),
    end = x + (modern ? plot.right * scale : w - (side ? 61 : 26))
  const top = y + (modern ? plot.top * scale : 42),
    bottom = y + (modern ? plot.bottom * scale : h - 37)
  const length = data.labels.length
  const stride = (side ? bottom - top : end - start) / length
  const band = cluster(stride, data.series.length, modern)
  const span = data.max - data.min
  const sx = (n: number) => start + ((n - data.min) / span) * (end - start)
  const sy = (n: number) => bottom - ((n - data.min) / span) * (bottom - top)
  const text = async (
    value: string,
    left: number,
    above: number,
    width: number,
    height: number,
    align: 'left' | 'right' | 'center' = 'center',
    size = 12,
  ) => {
    const fits = await textBox(sheet, value, left, above, width, height, size, {
      color: palette.ink,
      align,
      minSize: 7,
      spacing: 1.2,
    })
    if (!fits) throw new Error('图表标签较长，请缩短名称或减少单页数据。')
  }
  for (const { value, text: title } of plot.ticks) {
    if (side) {
      sheet.line(sx(value), top, sx(value), bottom, value ? palette.soft : '#a0a9b8', value ? 0.9 : 1.3)
      await text(title, sx(value) - 37, bottom + 7, 74, 21)
    } else {
      sheet.line(start, sy(value), end, sy(value), value ? palette.soft : '#a0a9b8', value ? 0.9 : 1.3)
      await text(title, x, sy(value) - 9, start - x - 10, 18, 'right')
    }
  }
  for (const [i, value] of data.labels.entries()) {
    const size = modern ? plot.catSize * scale : 13
    if (side) await text(value, x, top + i * stride, start - x - 11, stride, 'right', size)
    else await text(value, start + i * stride, bottom + 3, stride, 26, 'center', size)
  }
  for (const [j, series] of data.series.entries()) {
    const ink = colors[j % colors.length]
    const legend = w / data.series.length
    const keyX = modern ? x + plot.legends[j].x * scale : x + j * legend + 7
    if (data.kind === 'line' && modern) {
      sheet.line(keyX, y + 14, keyX + 17, y + 14, ink, 2.7)
      sheet.ellipse(keyX + 4.5, y + 10, 8, 8, ink)
    } else sheet.rect(keyX, y + 10, 17, 9, ink)
    await text(
      series.name,
      keyX + 24,
      y,
      modern ? (plot.legends[j].w - 28) * scale : legend - 39,
      29,
      'left',
      13,
    )
    for (const [i, value] of series.values.entries()) {
      const offset = stride * (i + 0.5)
      const center = offset + band.shift(j)
      const pos = center - band.width / 2
      if (data.kind === 'line') {
        if (i)
          sheet.line(start + offset - stride, sy(series.values[i - 1]), start + offset, sy(value), ink, 2.7)
        sheet.ellipse(start + offset - 4, sy(value) - 4, 8, 8, ink)
      } else if (side)
        sheet.rect(Math.min(sx(value), sx(0)), top + pos, Math.abs(sx(value) - sx(0)), band.width, ink)
      else sheet.rect(start + pos, Math.min(sy(value), sy(0)), band.width, Math.abs(sy(value) - sy(0)), ink)
      if (plot.labels) {
        const valueText = plot.values[j][i]
        const width = data.series.length === 1 ? stride : band.width
        const room = modern ? x + w - end - 6 : 55
        const labelPx = modern ? plot.valueSize * scale : 11
        if (side)
          await text(
            valueText,
            sx(value) + (value >= 0 ? 6 : -room - 6),
            top + center - 9,
            room,
            18,
            value >= 0 ? 'left' : 'right',
            labelPx,
          )
        else
          await text(
            valueText,
            start + center - width / 2,
            sy(value) + (data.kind === 'line' || value >= 0 ? -24 : 4),
            width,
            19,
            'center',
            labelPx,
          )
      }
    }
  }
}
async function draw(sheet: Surface, record: Page, piece: Piece) {
  const { theme } = record
  const x = piece.x * scale,
    y = piece.y * scale,
    w = piece.w * scale,
    h = piece.h * scale
  const palette = themes[theme]
  if (piece.shape === 'rect' && piece.opacity !== undefined) {
    sheet.flush()
    const color = Number.parseInt(piece.color.slice(1), 16)
    const red = color >> 16,
      green = (color >> 8) & 255,
      blue = color & 255
    const bottom = sheet.height - y - h
    if (piece.fade === undefined) {
      sheet.page.drawRectangle({
        x,
        y: bottom,
        width: w,
        height: h,
        color: rgb(red / 255, green / 255, blue / 255),
        opacity: piece.opacity,
      })
      return
    }
    // A single soft mask avoids seams between adjacent translucent bands
    // and repeated colour rounding. The picture and all text remain separate.
    const ctx = sheet.book.pdf.context
    const width = Math.ceil(piece.w)
    const mask = new Uint8Array(width)
    const paint = new Uint8Array(width * 3)
    for (let i = 0; i < width; i++) {
      mask[i] = Math.round(255 * piece.opacity * Math.min(1, (1 - (i + 0.5) / width) / (1 - piece.fade)))
      paint.set([red, green, blue], i * 3)
    }
    const image = {
      Type: 'XObject',
      Subtype: 'Image',
      Width: width,
      Height: 1,
      BitsPerComponent: 8,
      Interpolate: true,
    }
    const alpha = ctx.register(ctx.flateStream(mask, { ...image, ColorSpace: 'DeviceGray' }))
    const strip = ctx.register(ctx.flateStream(paint, { ...image, ColorSpace: 'DeviceRGB', SMask: alpha }))
    const key = sheet.page.node.newXObject('LYWash', strip)
    sheet.page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(w, 0, 0, h, x, bottom),
      drawObject(key),
      popGraphicsState(),
    )
    return
  }
  if (piece.shape === 'rect') return sheet.rect(x, y, w, h, piece.color)
  if (piece.shape === 'ellipse') return sheet.ellipse(x, y, w, h, piece.color)
  if (piece.chart) return plot(sheet, piece, piece.chart, theme)
  if (piece.table) {
    const { grid, widths, size } = piece.table
    for (const [i, row] of [grid.header, ...grid.rows].entries()) {
      const paint = tableRow(piece.table, i, theme)
      const height = paint.height * scale
      const top = y + paint.y * scale
      let left = x
      for (const [j, widthPX] of widths.entries()) {
        const width = widthPX * scale
        sheet.rect(left, top, width, height, paint.fill)
        const shown = await textBox(
          sheet,
          row[j] ?? '',
          left + 6,
          top + 1,
          width - 12,
          height - 2,
          size * scale,
          {
            bold: !i || !j,
            align: piece.table.align[j],
            color: paint.ink,
            minSize: 7,
            spacing: 1.15,
          },
        )
        if (!shown) throw new Error('表格单元格内容过长，请缩短或拆分表格。')
        left += width
      }
      if (paint.top) sheet.rect(x, top, w, paint.top * scale, palette.brand)
      if (paint.bottom)
        sheet.rect(x, top + height - paint.bottom * scale, w, paint.bottom * scale, palette.brand)
    }
    return
  }
  if (piece.shape === 'image' && piece.value) {
    const image = await sheet.book.image(piece.value)
    if (piece.crop) {
      const ratio = Math.max(w / image.width, h / image.height)
      const width = image.width * ratio,
        height = image.height * ratio
      const bottom = sheet.height - y - h
      sheet.flush()
      sheet.page.pushOperators(pushGraphicsState(), rectangle(x, bottom, w, h), clip(), endPath())
      sheet.page.drawImage(image, { x: x + (w - width) / 2, y: bottom + (h - height) / 2, width, height })
      sheet.page.pushOperators(popGraphicsState())
      return
    }
    const factor = Math.min(w / image.width, h / image.height)
    const width = image.width * factor,
      height = image.height * factor
    sheet.image(image, x + (w - width) / 2, y + (h - height) / 2, width, height)
    return
  }
  if (piece.shape === 'text' && piece.value) {
    const display =
      record.equation && piece.align === 'center' && piece.role === 'line' && !containsEquation(piece.value)
    const literal = !display && !containsEquation(piece.value)
    const value =
      literal && !piece.clipped && piece.rows?.length && !piece.value.includes('\n')
        ? piece.rows.join('\n')
        : piece.value
    const shown = await textBox(sheet, value, x, y, w, h, (piece.size ?? 24) * scale, {
      color: piece.color,
      bold: !!piece.bold,
      align: piece.align,
      display,
      minSize: 7.5,
      literal,
    })
    if (!shown) throw new Error('文字放不下，请缩短内容或使用自动排版。')
  }
}
export async function renderSlides(book: Book, pages: Page[]) {
  const marks: Bookmark[] = []
  for (const [i, record] of pages.entries()) {
    const page = book.newPage(960, 540)
    marks.push({ page, top: 0, title: record.title, level: 1 })
    await book.job.step('排版演示', i + 1, pages.length)
    for (const part of record.pieces) {
      book.job.check()
      try {
        await draw(page, record, part)
      } catch (error) {
        book.job.check()
        throw new Error(
          '第 ' +
            (i + 1) +
            ' 张幻灯片 · ' +
            (error instanceof Error ? error.message : '请检查此页的图表和插图。'),
        )
      }
    }
    page.flush()
  }
  outline(book, marks)
}
