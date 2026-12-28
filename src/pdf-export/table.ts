import type { PdfBlock } from './contracts'
import type { Flow } from './flow'
import { bodyInk, muted } from './paper'
import { flatten, wrap, writeLine, type Line } from './text'

type Row = { cells: Line[][]; heights: number[]; total: number }
const inset = 5
function columns(count: number, limit: number) {
  const output: number[][] = []
  let first = 0
  while (first < count) {
    const band: number[] = first ? [0] : []
    while (first < count && band.length < limit) band.push(first++)
    output.push(band)
  }
  return output
}

export async function table(flow: Flow, block: Extract<PdfBlock, { kind: 'table' }>, caption?: string) {
  const { rows } = block
  if (!rows.length) return
  const count = rows.reduce((n, row) => Math.max(n, row.length), 0)
  if (!count) return
  const size = Math.min(10.25, flow.size)
  const groups = columns(count, Math.max(3, Math.floor(flow.usable / (block.sheet ? 72 : 61))))
  const repeat = block.repeatHeader !== false && rows.length > 1
  if (groups.length > 1) flow.book.job.warn('宽表已拆成横向分栏，后续分栏保留第一列以便定位。')
  for (const [g, indices] of groups.entries()) {
    if (g) flow.advance()
    const label = [block.label, groups.length > 1 ? '分栏 ' + (g + 1) + ' / ' + groups.length : '']
      .filter(Boolean)
      .join(' · ')
    const sample = rows.slice(0, 36)
    const requested = indices.map((index) =>
      Math.max(
        3 * size,
        ...sample.map(
          (row) =>
            flow.book.measure((row[index] ?? '').slice(0, 200).replace(/[\r\n\t]/g, ' '), size) +
            2 * inset +
            0.1,
        ),
      ),
    )
    const spare = flow.usable - requested.reduce((a, b) => a + b, 0)
    const weights = requested.map((value) => Math.min(4.7, Math.max(2.7, Math.sqrt(value / size))))
    const sum = weights.reduce((value, w) => value + w, 0)
    const widths = weights.map((w, i) =>
      spare >= 0 ? requested[i] + (w / sum) * spare : (w / sum) * flow.usable,
    )
    async function layout(row: string[], head: boolean): Promise<Row> {
      const cells: Line[][] = []
      for (const [column, index] of indices.entries()) {
        const data = row[index] ?? ''
        cells.push(
          await wrap(flow.book, data, widths[column] - 2 * inset, size, {
            bold: head,
            literal: !!block.sheet,
            spacing: 1.38,
            maxHeight: 108,
          }),
        )
      }
      const heights = Array.from({ length: Math.max(...cells.map((lines) => lines.length)) }, (_, line) =>
        Math.max(...cells.map((lines) => lines[line]?.height ?? 0)),
      )
      return { cells, heights, total: heights.reduce((a, b) => a + b, 0) + 2 * inset }
    }
    function paint(row: Row, start: number, end: number, head: boolean, stripe: boolean) {
      const height = row.heights.slice(start, end).reduce((n, value) => n + value, 2 * inset)
      let x = flow.left
      const page = flow.page
      for (const [i, width] of widths.entries()) {
        page.rect(x, flow.y, width, height, head ? '#e8edf8' : stripe ? '#f8f9fc' : '#ffffff', '#c9d2df')
        let top = flow.y + inset
        for (let line = start; line < end; line++) {
          const content = row.cells[i][line]
          if (content) writeLine(page, content, x + inset, top, width - 2 * inset, size, bodyInk)
          top += row.heights[line]
        }
        x += width
      }
      flow.y += height
    }
    const first = await layout(rows[0], block.repeatHeader !== false)
    const repeated = repeat && first.total < flow.capacity * 0.34
    if (repeat && !repeated) flow.book.job.warn('个别表头跨行过多，仅在首段显示。')
    const summary = async (continued: boolean) => {
      if (label && (continued || groups.length > 1)) {
        const caption = label + (continued ? '（续）' : '')
        const text = flow.book.measure(caption, 9) > flow.usable ? caption.slice(0, 40) + '…' : caption
        flow.page.text(text, flow.left, flow.y, 9, muted)
        flow.y += 17
      }
    }
    const fresh = async (header: boolean) => {
      flow.advance()
      await summary(true)
      if (!header && repeated) paint(first, 0, first.heights.length, true, false)
    }
    // Measure at most one page before placing the caption and header. This keeps a small
    // table together without retaining the layout of every row in a large worksheet.
    const heading =
      g === 0 && caption
        ? await wrap(flow.book, caption, flow.usable, size, { spacing: 1.44, bold: true })
        : []
    const before = (heading.length ? flatten(heading) + 5 : 0) + (groups.length > 1 ? 17 : 0)
    const forms = [first]
    let total = before + first.total
    for (let i = 1; i < rows.length && total <= flow.capacity; i++) {
      const next = await layout(rows[i], false)
      forms.push(next)
      total += next.total
      if (block.sheet) break
    }
    const following = forms[1]
    const start = before + first.total
    const nextHeight = following
      ? following.total + start <= flow.capacity
        ? following.total
        : following.heights[0] + 2 * inset
      : 0
    flow.room(forms.length === rows.length && total <= flow.capacity ? total : start + nextHeight)
    for (const line of heading) {
      flow.room(line.height)
      writeLine(flow.page, line, flow.left, flow.y, flow.usable, size, bodyInk, 'center')
      flow.y += line.height
    }
    if (heading.length) flow.y += 5
    await summary(false)
    for (const [index, row] of rows.entries()) {
      const header = index === 0 && block.repeatHeader !== false
      const form = forms[index] ?? (await layout(row, false))
      const maximum = flow.capacity - (label ? 17 : 0) - (repeated && !header ? first.total : 0)
      if (form.total <= maximum && form.total > flow.remaining + 0.001) await fresh(header)
      let part = 0
      while (part < form.heights.length) {
        if (form.heights[part] + 2 * inset > flow.remaining + 0.001) await fresh(header)
        let through = part
        let height = 2 * inset
        while (through < form.heights.length && height + form.heights[through] <= flow.remaining + 0.001) {
          height += form.heights[through++]
        }
        if (through === part) throw new Error('某个表格行过高，请缩短单元格内容。')
        paint(form, part, through, header, index % 2 === 0)
        part = through
      }
      if (index % 12 === 0)
        await flow.book.job.step('排版表格', g * rows.length + index + 1, groups.length * rows.length)
    }
    flow.y += 12
  }
}
