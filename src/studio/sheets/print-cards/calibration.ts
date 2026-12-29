import type { Surface } from '../../../pdf-export/paper'
import { firstSheet, slotAt } from './geometry'
import { fixed, perMM as mm, type Layout, type Progress } from './model'
import { openPaper, checkText, guides } from './pdf'

const ink = '#112F29'
const pale = '#2D4A48'
const accent = '#005F54'
/** Keep the reference text off the cut lines when the stock permits. */
function rulerPosition(
  span: number,
  preferred: number,
  edges: number[],
  first: number,
  horizontal: boolean,
) {
  let best = Infinity,
    anchor = span - preferred
  for (let inset = horizontal ? 18 : 15; inset <= (horizontal ? 50 : 46); inset += 0.5) {
    const pos = span - inset
    if (Math.abs(pos - first) < (horizontal ? 15 : 11)) continue
    let cost = Math.abs(inset - preferred)
    for (const edge of edges) {
      const d = edge - pos
      if (d > 3 && d < (horizontal ? 12 : 9)) cost += 200
      else if (Math.abs(d) < 3) cost += 85
      else if (d > -7 && d < 0) cost += 45
    }
    if (cost < best) {
      anchor = pos
      best = cost
    }
  }
  return anchor
}
/** The ruler endpoints are physical PDF coordinates, independent of the
 * requested pitch. Both axes are checked because drivers can distort one. */
function rule(face: Surface, horizontal: boolean, anchor: number) {
  const start = (horizontal ? face.width : face.height) / 2 - 50 * mm
  const at = anchor * mm
  function line(a: number, b: number, c: number, d: number, w: number) {
    const coords: [number, number, number, number] = horizontal ? [a, b, c, d] : [b, a, d, c]
    face.line(...coords, ink, w)
  }
  line(start, at, start + 100 * mm, at, 0.99)
  for (let i = 0; i <= 100; i++) {
    const a = start + i * mm
    const d = mm * (i % 10 === 0 ? 2.5 : i % 5 === 0 ? 1.75 : 1)
    line(a, at - d, a, at + d, i === 0 || i === 100 ? 0.95 : i % 10 === 0 ? 0.73 : 0.4)
  }
}

/** No data-bearing fields or custom title enter this export. */
export async function calibration(paper: Layout, signal: AbortSignal, progress: Progress) {
  const g = firstSheet(paper)
  const label = 'A4 空白校准页'
  const { book, job, finish } = await openPaper(label, signal, progress)
  const first = slotAt(paper.skip, paper, g)
  const info = label + '   /   实际大小 100%   /   横尺与竖尺均应为 100 mm'
  const dims =
    '单面 ' +
    fixed(paper.width) +
    ' × ' +
    fixed(paper.height) +
    ' mm   /   ' +
    g.columns +
    ' 列 × ' +
    g.rows +
    ' 行   /   起印第 ' +
    (paper.skip + 1) +
    ' 格'
  const nos = Array.from({ length: g.capacity }, (_, i) => (i === paper.skip ? '起印 ' : '') + (i + 1))
  const strings = [info, dims, ...nos, '0', '100']
  await book.init(strings, { textLayerOnly: true })
  for (const s of strings) checkText(book, s, '校准页')
  const face = book.newPage(g.width * mm, g.height * mm)
  // Keep rulers clear of the first printable cell number. All guide lines
  // are printed regardless of the final card's cut/fold switch.
  const heads = nos.map((_, i) => slotAt(i, paper, g))
  const horizontal = rulerPosition(
    g.height,
    21,
    heads
      .filter((p) => p.col === 0)
      .flatMap((p) => [p.y, p.y + g.flat, ...(paper.template === 'tent' ? [p.y + g.panel] : [])]),
    first.y + 3,
    true,
  )
  const vertical = rulerPosition(
    g.width,
    16,
    heads.filter((p) => p.row === 0).flatMap((p) => [p.x, p.x + paper.width]),
    first.x + 7,
    false,
  )
  for (const [i, no] of nos.entries()) {
    const pos = heads[i]
    const x = pos.x * mm,
      y = pos.y * mm
    guides(face, x, y, paper, g, true, true)
    if (i === paper.skip) {
      face.line(x, y, x + 9 * mm, y, accent, 1.5)
      face.line(x, y, x, y + 6 * mm, accent, 1.5)
    }
    if (i !== paper.skip && (Math.abs(pos.y + 3 - horizontal) < 12 || Math.abs(pos.x + 4 - vertical) < 7))
      continue
    face.text(no, x + 2 * mm, y + 1.6 * mm, 7.5, i === paper.skip ? accent : pale, i === paper.skip)
  }
  await job.step('标注 100 毫米参考尺', 0, 1)
  rule(face, true, horizontal)
  rule(face, false, vertical)
  const center = (text: string, y: number, size: number, bold = false) => {
    const width = book.measure(text, size)
    face.rect((face.width - width) / 2 - 2, y - 1, width + 4, size * 1.25, '#FFFFFF')
    face.text(text, (face.width - width) / 2, y, size, ink, bold)
  }
  center(info, (horizontal + 3.8) * mm, 9, true)
  center(dims, (horizontal + 8.2) * mm, 8)
  for (const [i, text] of ['0', '100'].entries()) {
    const at = (i - 0.5) * 100 * mm
    face.text(text, face.width / 2 + at - book.measure(text, 8) / 2, (horizontal - 6.6) * mm, 8, ink)
    face.text(text, (vertical + 3.5) * mm, face.height / 2 + at - 4, 8, ink)
  }
  return finish()
}
