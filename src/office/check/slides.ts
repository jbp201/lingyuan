import type { Deck } from '../../studio/model'
import { isData, type ChartData } from '../../studio/slides/data'
import { pipeBlock, recoverable } from '../../studio/slides/markdown-grid'
import type { CellStyle, Piece } from '../../studio/slides/typography'
import { inspectSlide } from '../../studio/slides/arrange'
import { slideLayout } from '../../studio/slides/layout'
import { containsEquation } from '../../studio/slides/math-text'
import { writeDeck } from '../../studio/slides/pptx-export'
import {
  all,
  attribute,
  child,
  children,
  first,
  Invalid,
  normalized,
  Package,
  textRuns,
  type Checkpoint,
} from './parts'
import { BookCells, percentCell, sameValue } from './cells'
import { Findings, slideAt } from './report'

type Rect = { x: number; y: number; w: number; h: number }
function bounds(el: Element): Rect | undefined {
  const transform = first(el, 'xfrm')
  const off = child(transform, 'off'),
    ext = child(transform, 'ext')
  if (!off || !ext) return
  const x = Number(attribute(off, 'x')),
    y = Number(attribute(off, 'y'))
  const w = Number(attribute(ext, 'cx')),
    h = Number(attribute(ext, 'cy'))
  if (!Number.isFinite(x + y + w + h)) throw new Invalid()
  return { x, y, w, h }
}
function overlap(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 19050 && h > 19050 && w * h > Math.min(a.w * a.h, b.w * b.h) * 0.12
}
function alternate(el: Element) {
  for (let root = el.parentElement; root; root = root.parentElement)
    if (root.localName === 'Fallback') return true
  return false
}

function tableMatches(tbl: Element, frame: Rect, style: CellStyle) {
  const rows = children(tbl, 'tr')
  const expected = [style.grid.header, ...style.grid.rows]
  if (rows.length !== expected.length) return false
  let height = 0
  for (const [i, row] of rows.entries()) {
    const cells = children(row, 'tc')
    const size = Number(attribute(row, 'h'))
    if (cells.length !== expected[i].length || !(size > 0)) return false
    height += size
    if (Math.abs(size - (style.rowHeights?.[i] ?? style.rowHeight) * 9525) > 9525) return false
    if (
      cells.some(
        (cell, j) =>
          normalized(
            children(first(cell, 'txBody') ?? cell, 'p')
              .map(textRuns)
              .join('\n'),
          ) !== normalized(expected[i][j]),
      )
    )
      return false
  }
  const cols = all(tbl, 'gridCol')
  return (
    cols.length === style.widths.length &&
    cols.every((c, i) => Math.abs(Number(attribute(c, 'w')) - style.widths[i] * 9525) < 9525) &&
    Math.abs(frame.h - height) < 9525
  )
}

function cache(parent: Element | undefined, column: string, count: number) {
  if (!parent) throw new Invalid()
  const ref = first(parent, 'f')?.textContent?.split('!').at(-1)?.replaceAll('$', '')
  const points = all(parent, 'pt')
  if (ref !== column + '2:' + column + (count + 1) || points.length !== count) return []
  const values: string[] = []
  for (const point of points) {
    const n = Number(attribute(point, 'idx'))
    if (!Number.isInteger(n) || n < 0 || n >= count || values[n] !== undefined) return []
    values[n] = first(point, 'v')?.textContent ?? ''
  }
  return values
}

/** Cross-check all three representations: the local series, the chart's
 * point caches and the literal Excel workbook behind Edit Data. */
function chartMatches(pkg: Package, path: string | undefined, chart: ChartData) {
  if (!path || !path.startsWith('ppt/charts/')) return false
  const xml = pkg.xml(path)
  const graph = first(xml, chart.kind === 'line' ? 'lineChart' : 'barChart')
  if (!graph) return false
  if (
    chart.kind !== 'line' &&
    attribute(child(graph, 'barDir'), 'val') !== (chart.kind === 'bars' ? 'bar' : 'col')
  )
    return false
  const ref = attribute(first(xml, 'externalData'), 'id')
  const link = ref && pkg.links(path).get(ref)
  if (!link || !link.startsWith('ppt/embeddings/') || !link.endsWith('.xlsx')) return false
  const embedded = new BookCells(new Package(pkg.raw(link)))
  if (embedded.names.length !== 1) return false
  const { cells } = embedded.sheet(0)
  const series = children(graph, 'ser'),
    n = chart.labels.length
  if (series.length !== chart.series.length) return false
  if (chart.category && !sameValue(cells.get('A1')?.value, chart.category)) return false
  const axis = first(xml, 'valAx')
  if (!axis || !!attribute(first(axis, 'numFmt'), 'formatCode')?.includes('%') !== chart.percent)
    return false
  const lo = Number(attribute(first(axis, 'min'), 'val') ?? -Infinity)
  const hi = Number(attribute(first(axis, 'max'), 'val') ?? Infinity)
  if (!(hi > lo)) return false
  const tolerance = Math.max(Math.abs(chart.max), Math.abs(chart.min)) * 1e-12
  for (const [i, s] of series.entries()) {
    const col = String.fromCharCode(66 + i),
      expected = chart.series[i]
    const categories = cache(child(s, 'cat'), 'A', n),
      values = cache(child(s, 'val'), col, n)
    if (
      categories.length !== n ||
      values.length !== n ||
      first(child(s, 'tx'), 'v')?.textContent !== expected.name ||
      cells.get(col + '1')?.value !== expected.name
    )
      return false
    for (let row = 0; row < n; row++) {
      const cell = cells.get(col + (row + 2)),
        raw = values[row]
      if (expected.values[row] < lo - tolerance || expected.values[row] > hi + tolerance) return false
      if (
        !cell ||
        cell.formula !== undefined ||
        cell.error ||
        !raw?.trim() ||
        Number(raw) !== expected.values[row] ||
        !sameValue(cell.value, expected.values[row]) ||
        percentCell(cell) !== chart.percent
      )
        return false
      if (
        categories[row] !== chart.labels[row] ||
        !sameValue(cells.get('A' + (row + 2))?.value, chart.labels[row])
      )
        return false
    }
  }
  return true
}

export async function inspectSlides(title: string, deck: Deck, out: Findings, step: Checkpoint) {
  for (const [i, s] of deck.slides.entries()) {
    if (i % 8 === 0) await step()
    const where = slideAt(i + 1)
    for (const issue of inspectSlide(s, deck.theme)) {
      if (issue.textTable) continue // Check for an actual native object in the package below.
      // No part of an editor message is forwarded. It may quote column names.
      const code = issue.blocking
        ? 'editor'
        : /截断|超出投影/.test(issue.message)
          ? 'clipped'
          : /字号|缩小/.test(issue.message)
            ? 'small'
            : /图例|标签|密集|条目/.test(issue.message)
              ? 'packed'
              : /缺少配图/.test(issue.message)
                ? 'picture'
                : /原文|公式页/.test(issue.message)
                  ? 'fallback'
                  : 'page'
      out.flag(code, where)
    }
  }
  await step()
  const bytes = await writeDeck(title, deck)
  out.bytes = bytes.byteLength
  await step()
  await readSlides(deck, bytes, out, step)
}

function imageMatches(data: string, actual: Uint8Array) {
  let offset = 0
  const start = data.indexOf(',') + 1
  if (!start || !actual.length) return false
  // Decode a multiple of four at a time, without a second full-size buffer.
  for (let i = start; i < data.length; i += 65536) {
    const part = atob(data.slice(i, i + 65536))
    for (let j = 0; j < part.length; j++) if (part.charCodeAt(j) !== actual[offset++]) return false
  }
  return offset === actual.length
}

export async function readSlides(deck: Deck, bytes: Uint8Array, out: Findings, step: Checkpoint) {
  const pkg = new Package(bytes, true)
  const main = 'ppt/presentation.xml'
  const root = pkg.main(main),
    links = pkg.links(main)
  const size = first(root, 'sldSz')
  const w = Number(attribute(size, 'cx')),
    h = Number(attribute(size, 'cy'))
  if (!(w > 0 && h > 0)) throw new Invalid()
  const ids = all(root, 'sldId')
  if (!ids.length || ids.length !== deck.slides.length) out.flag('count')
  let tables = 0,
    charts = 0,
    verified = 0,
    notes = 0,
    drawings = 0,
    images = 0,
    sources = 0,
    math = 0,
    matched = 0
  const used = new Set<string>()
  for (const [i, id] of ids.entries()) {
    await step()
    const source = deck.slides[i]
    if (!source) break
    const where = slideAt(i + 1)
    const rid = Array.from(id.attributes).find((a) => a.localName === 'id' && a.namespaceURI)?.value
    const file = rid && links.get(rid)
    if (!file || used.has(file)) {
      out.flag('relationship', where)
      continue
    }
    used.add(file)
    const xml = pkg.xml(file),
      rels = pkg.links(file)
    const pieces = slideLayout(source, deck.theme, i + 1, ids.length)
    const citation = source.source?.replace(/\s/g, '')
    const hasSource = (p: Piece) => p.role === 'source' && p.value?.replace(/\s/g, '') === citation
    if (citation && !pieces.some(hasSource)) out.flag('omittedSource', where)
    if (source.image && !pieces.some((p) => p.shape === 'image')) out.flag('unusedPicture', where)
    const textBoxes: Rect[] = [],
      dataBoxes: Rect[] = []
    const actual = new Set<number>()
    let outside = false
    for (const shape of all(xml, 'sp')) {
      if (alternate(shape)) continue
      const parts = attribute(first(shape, 'cNvPr'), 'name')?.split('|')
      const number = Number(parts?.[4])
      const piece = pieces[number]
      if (parts?.[0] !== 'Lingyuan' || piece?.shape !== 'text' || !piece.value) continue
      actual.add(number)
      const box = bounds(shape)
      if (box) textBoxes.push(box)
      if (piece.folio || containsEquation(piece.value)) continue
      const body = first(shape, 'txBody')
      if (!body || textRuns(body).replace(/\s/g, '') !== piece.value.replace(/\s/g, ''))
        out.flag('changed', where)
      else {
        matched++
        if (citation && hasSource(piece)) sources++
      }
    }
    if (pieces.some((p, i) => p.shape === 'text' && p.value && !p.marker && !actual.has(i)))
      out.flag('missing', where)
    const pics = all(xml, 'pic')
    if (pics.length < pieces.filter((p) => p.shape === 'image').length) out.flag('missing', where)
    for (const pic of pics) {
      const image = rels.get(attribute(first(pic, 'blip'), 'embed') ?? '')
      if (!image || !pkg.has(image)) out.flag('relationship', where)
      else {
        drawings++
        if (source.image) {
          if (imageMatches(source.image.data, pkg.raw(image))) images++
          else out.flag('mediaChanged', where)
        }
      }
      const r = bounds(pic)
      if (r) outside ||= outsideSlide(r, w, h)
    }
    math += all(xml, 'oMath').length
    const frames = all(xml, 'graphicFrame')
    // A failed conversion can still match every expected text box. Check
    // for table syntax independently of the layout that was selected.
    if (!isData(source.layout) && !frames.some((f) => first(f, 'tbl') || first(f, 'chart'))) {
      const syntax = pipeBlock(source.body)
      if (syntax && syntax.kind !== 'code')
        out.flag(syntax.kind === 'table' && recoverable(source) ? 'textTable' : 'unclearTable', where)
    }
    const expected = pieces.filter((p) => p.chart || p.table)
    if (expected.length !== frames.length) out.flag('missing', where)
    for (const [index, frame] of frames.entries()) {
      const box = bounds(frame)
      const p: Piece | undefined = expected[index]
      if (!box || !p) {
        out.flag('missing', where)
        continue
      }
      dataBoxes.push(box)
      if (
        ['x', 'y', 'w', 'h'].some(
          (key) => Math.abs(box[key as keyof Rect] - p[key as keyof Rect] * 9525) > 9525,
        )
      )
        out.flag('geometry', where)
      const table = first(frame, 'tbl'),
        graph = first(frame, 'chart')
      if (table) {
        tables++
        if (!p.table || !tableMatches(table, box, p.table)) out.flag('grid', where)
      } else if (graph) {
        charts++
        const linked = rels.get(attribute(graph, 'id') ?? '')
        if (!p.chart || !chartMatches(pkg, linked, p.chart)) out.flag('chart', where)
        else verified++
      } else out.flag('missing', where)
    }
    if (outside || [...dataBoxes, ...textBoxes].some((box) => outsideSlide(box, w, h)))
      out.flag('outside', where)
    if (dataBoxes.some((a) => textBoxes.some((b) => overlap(a, b)))) out.flag('overlap', where)
    if (source.notes.trim()) {
      const notesPath = Array.from(rels.values()).find((path) => path.startsWith('ppt/notesSlides/'))
      const body =
        notesPath && all(pkg.xml(notesPath), 'sp').find((n) => attribute(first(n, 'ph'), 'type') === 'body')
      if (!body || textRuns(body).replace(/\s/g, '') !== source.notes.replace(/\s/g, ''))
        out.flag('missing', where)
      else notes++
    }
  }
  if (
    deck.slides.some((s) => containsEquation([s.title, s.subtitle, s.body, s.kicker, s.source].join('\n')))
  ) {
    await step()
    const { mathReport } = await import('../../studio/slides/pptx-math')
    const native = mathReport(deck)
    for (const item of native.warnings) out.flag('markup', slideAt(item.page))
    if (native.count > math) out.flag('missing')
  }
  out.count('实际页数', ids.length)
  if (!matched && !charts && !tables && !drawings && !math) out.flag('empty')
  out.count('核对文字框', matched)
  out.count('原生图表', charts)
  if (charts) out.count('内嵌数据一致', verified, ' 张图')
  out.count('原生表格', tables)
  if (notes) out.count('核对讲稿', notes, ' 页')
  if (sources) out.count('核对来源栏', sources, ' 处')
  if (drawings) out.count('嵌入图片', drawings)
  if (images) out.count('原图字节一致', images, ' 张')
  if (math) out.count('原生公式', math)
}

function outsideSlide(r: Rect, w: number, h: number) {
  const e = 9525 // A single CSS pixel covers normal OOXML coordinate rounding.
  return r.x < -e || r.y < -e || r.w < 0 || r.h < 0 || r.x + r.w > w + e || r.y + r.h > h + e
}
