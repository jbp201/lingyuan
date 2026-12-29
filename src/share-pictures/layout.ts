import { blocks, type Block } from './blocks'
import { heights, maxPages, width, type Content, type Excerpt, type Style } from './model'
import { family, measure, wrap, type Face, type Fill, type Ink, type Page } from './type'

export type Layout = {
  pages: Page[]
  style: Pick<Style, 'paper' | 'shape'>
  edited: boolean
  partial: boolean
}
export const edge = 64
const top = 165
const foot = 108
const area = width - edge * 2
const font = (size: number, bold = false, mono = false): Face => ({ size, bold, mono })
const tick = () => new Promise<void>((done) => setTimeout(done, 0))
type Table = Extract<Block, { kind: 'table' }>
type Section = { row: Excerpt; order: number }

/** Paginate in the output coordinate system, before allocating any large
 * canvas. A layout contains only visible, already filtered text and geometry. */
class Book {
  readonly pages: Page[] = []
  private y = top
  private bottom: number
  private section?: Section
  private gap = 0
  private firstAfterTag = false
  private last = performance.now()
  private body: number
  private ctx: CanvasRenderingContext2D
  constructor(
    private style: Style,
    private content: Content,
    private signal: AbortSignal,
  ) {
    this.bottom = heights[style.shape] - foot
    const short =
      style.shape !== 'scroll' &&
      content.rows.length === 1 &&
      content.rows[0].text.length <= 120 &&
      blocks(content.rows[0].text).every(
        (item) => item.kind === 'text' || item.kind === 'quote' || item.kind === 'heading',
      )
    this.body = short ? (style.large ? 66 : 58) : style.large ? 48 : 41
    const ctx = document.createElement('canvas').getContext('2d')
    if (!ctx) throw Error('当前设备不能绘图，请检查系统可用内存。')
    this.ctx = ctx
    this.advance()
  }
  private async checkpoint() {
    this.signal.throwIfAborted()
    if (performance.now() - this.last > 18) {
      await tick()
      this.signal.throwIfAborted()
      this.last = performance.now()
    }
  }
  private finish() {
    const page = this.pages.at(-1)
    if (page && this.style.shape === 'scroll')
      page.height = Math.min(heights.scroll, Math.max(450, Math.ceil(this.y + foot)))
  }
  /** For a short fixed-ratio card, distribute spare space through the
   * leading and center the block a little above the optical middle. */
  private balance() {
    if (this.style.shape === 'scroll' || this.pages.length !== 1) return
    const used = this.y - top,
      space = this.bottom - top
    if (used <= 0 || space - used < 75) return
    const factor = 1 + Math.min(0.15, ((space - used) / used) * 0.5)
    const offset = (space - used * factor) * (used < space * 0.48 ? 0.41 : 0.33)
    const place = (v: number) => Math.round(top + offset + (v - top) * factor)
    for (const op of this.pages[0].draw) {
      if (op.kind === 'line') op.center = place(op.center)
      else {
        const next = place(op.y)
        op.h = Math.max(1, place(op.y + op.h) - next)
        op.y = next
      }
    }
  }
  private advance() {
    this.signal.throwIfAborted()
    if (this.pages.length >= maxPages) throw Error('图片超过 ' + maxPages + ' 张，请改用长图或减少摘录。')
    this.finish()
    this.pages.push({ height: heights[this.style.shape], draw: [] })
    this.y = top
    this.firstAfterTag = false
    if (this.section && this.showRole(this.section.row)) this.tag(this.section, true)
  }
  private request(height: number, gap = 0) {
    const distance = this.y > top && !this.firstAfterTag ? gap : 0
    if (this.y + height + distance > this.bottom) this.advance()
    else this.y += distance
    this.firstAfterTag = false
  }
  private box(x: number, y: number, w: number, h: number, color: Fill, radius = 0) {
    this.pages.at(-1)!.draw.push({ kind: 'box', x, y, w, h, color, radius })
  }
  private line(
    text: string,
    x: number,
    center: number,
    w: number,
    face: Face,
    color: Ink = 'text',
    right = false,
  ) {
    if (!text) return
    this.pages.at(-1)!.draw.push({ kind: 'line', x, center, w, face, color, text, right })
  }
  private fit(text: string, face: Face, w: number, code = false) {
    return wrap(this.ctx, this.style.paper, text, face, w, code)
  }
  private showRole(row: Excerpt) {
    return this.content.rows.length === 1
      ? this.style.roles && row.role === 'user'
      : row.edited || row.partial || this.style.roles
  }
  private tag(section: Section, continued = false) {
    const { row, order } = section
    const role = row.role === 'user' ? '提问' : '回复'
    const badge = this.style.roles ? String(order + 1).padStart(2, '0') + '  ' + role : '摘录'
    const label = [row.edited && '已编辑', row.partial && '未完成', continued && '接上页']
      .filter(Boolean)
      .join('  ·  ')
    const w = this.style.roles ? 153 : 87
    const question = row.role === 'user'
    this.box(edge, this.y, w, 49, question ? 'strong' : 'tint', 11)
    this.line(badge, edge + 15, this.y + 25, w - 24, font(27, true), question ? 'headText' : 'strong')
    this.line(label, edge + w + 20, this.y + 24, area - w - 28, font(25), 'quiet')
    this.y += 65
    this.firstAfterTag = true
  }
  private paragraph(
    text: string,
    options: { face: Face; gap: number; x?: number; quote?: boolean; heading?: boolean; bullet?: string },
  ) {
    const { face, quote, heading, bullet } = options
    const h = Math.ceil(face.size * (heading ? 1.37 : 1.54))
    const x = options.x ?? edge
    const left = x + (quote ? 35 : 0)
    const w = width - edge - left - (quote ? 19 : 0)
    const lines = this.fit(text, face, w)
    const need =
      Math.min(lines.length, heading ? 3 : 2) * h + (heading ? Math.ceil(this.body * 1.5) + 15 : 0)
    this.request(need, options.gap)
    for (let i = 0; i < lines.length; i++) {
      const remaining = lines.length - i
      if (this.y + h > this.bottom || (remaining === 2 && this.y + 2 * h > this.bottom && i > 0))
        this.advance()
      if (quote) {
        this.box(edge, this.y, area, h, 'tint')
        this.box(edge, this.y, 7, h, 'strong')
      }
      if (i === 0 && bullet)
        this.line(bullet, edge, this.y + h / 2, left - edge - 17, font(face.size - 3, true), 'strong', true)
      this.line(lines[i], left, this.y + h / 2, w, face, heading ? 'strong' : quote ? 'label' : 'text')
      this.y += h
      this.firstAfterTag = false
    }
    this.gap = heading ? 15 : 20
  }
  private async code(block: Extract<Block, { kind: 'code' }>) {
    const face = font(this.style.large ? 37 : 33, false, true)
    const h = Math.ceil(face.size * 1.52)
    const indent = 95
    const w = area - indent - 22
    const header = (continued: boolean) => {
      this.box(edge, this.y, area, 56, 'codeBar', 10)
      this.box(edge, this.y + 40, area, 16, 'codeBar')
      this.line(
        block.language || '代码',
        edge + 22,
        this.y + 28,
        area - 230,
        font(25, true, !!block.language),
        'codeText',
      )
      this.line(continued ? '续' : '', width - edge - 140, this.y + 28, 118, font(24), 'codeDim', true)
      this.y += 56
    }
    this.request(h * 2 + 56, Math.max(22, this.gap))
    header(false)
    for (const [i, raw] of block.lines.entries()) {
      const lines = this.fit(raw, face, w, true)
      for (const [j, line] of lines.entries()) {
        if (this.y + h > this.bottom) {
          this.advance()
          header(true)
        }
        this.box(edge, this.y, area, h, 'code')
        this.line(
          j ? '·' : String(i + 1),
          edge + 10,
          this.y + h / 2,
          indent - 30,
          font(24, false, true),
          'codeDim',
          true,
        )
        this.line(line, edge + indent, this.y + h / 2, w, face, 'codeText')
        this.y += h
        this.firstAfterTag = false
      }
      if (i % 12 === 0) await this.checkpoint()
    }
    this.gap = 27
  }
  private async grid(header: string[], rows: string[][]) {
    const size = this.style.large ? 37 : 33
    const h = Math.ceil(size * 1.48)
    const px = 16,
      py = 11
    const count = header.length
    const preferred = header.map((cell, i) => {
      const face = font(size, true)
      this.ctx.font = family(this.style.paper, face)
      let w = Math.min(480, measure(this.ctx, cell.slice(0, 48), face) + 2 * px)
      for (let j = 0; j < Math.min(rows.length, 12); j++) {
        w = Math.max(w, Math.min(440, measure(this.ctx, (rows[j][i] ?? '').slice(0, 48), face) + 2 * px))
      }
      return Math.max(95, w)
    })
    const min = Math.min(Math.floor(area / count), 3 * size + 2 * px)
    const rest = area - min * count
    const weights = preferred.map((w) => Math.max(1, w - min * 0.58))
    const sum = weights.reduce((a, b) => a + b, 0)
    const widths = weights.map((w) => min + Math.floor((rest * w) / sum))
    widths[count - 1] += area - widths.reduce((a, b) => a + b, 0)
    const rowLayout = (cells: string[], title = false) =>
      widths.map((w, i) => this.fit(cells[i] || '', font(size, title), w - 2 * px))
    const title = rowLayout(header, true)
    const headLines = Math.max(...title.map((col) => col.length))
    if (headLines > 4) return false
    const headHeight = headLines * h + 2 * py
    const row = (columns: string[][], start: number, length: number, i: number) => {
      const heading = i === -1
      const height = length * h + 2 * py
      let x = edge
      this.box(edge, this.y, area, height, heading ? 'head' : i % 2 ? 'tint' : 'sheet')
      for (const [j, w] of widths.entries()) {
        if (j) this.box(x, this.y, 1.5, height, 'rule')
        const cells = columns[j].slice(start, start + length)
        for (const [k, value] of cells.entries()) {
          this.line(
            value,
            x + px,
            this.y + py + h * (k + 0.5),
            w - px * 2,
            font(size, heading),
            heading ? 'headText' : 'text',
          )
        }
        x += w
      }
      this.box(edge, this.y + height - 1.5, area, 1.5, 'rule')
      this.y += height
      this.firstAfterTag = false
    }
    this.request(headHeight + Math.min(2, rows.length) * (h + 2 * py), Math.max(this.gap, 19))
    row(title, 0, headLines, -1)
    const nextPage = () => {
      this.advance()
      row(title, 0, headLines, -1)
    }
    for (const [i, values] of rows.entries()) {
      const columns = rowLayout(values)
      const lines = Math.max(...columns.map((c) => c.length))
      let offset = 0
      while (offset < lines) {
        const remaining = lines - offset
        let space = Math.floor((this.bottom - this.y - 2 * py) / h)
        const fresh = Math.floor((this.bottom - top - 65 - headHeight - 2 * py) / h)
        if (space < 1 || (space < remaining && remaining <= fresh && i > 0)) {
          nextPage()
          space = Math.floor((this.bottom - this.y - 2 * py) / h)
        }
        const take = Math.min(space, remaining)
        if (take <= 0) throw Error('表格的一行过高，请缩短后重新生成。')
        row(columns, offset, take, i)
        offset += take
      }
      if (i % 6 === 0) await this.checkpoint()
    }
    this.gap = 25
    return true
  }
  private async table(block: Table) {
    const { header, rows } = block
    if (header.length <= 4 && (await this.grid(header, rows))) return
    // Wide tables become records with one field per row rather than
    // shrinking the text below a phone's readable size.
    if (!rows.length) {
      this.paragraph(header.join(' · '), { face: font(this.body, true), gap: this.gap })
      return
    }
    for (const [i, values] of rows.entries()) {
      await this.grid(
        ['字段', '第 ' + (i + 1) + ' 行'],
        header.map((field, j) => [field || '列 ' + (j + 1), values[j] || '']),
      )
      await this.checkpoint()
    }
  }
  async draw() {
    if (this.content.title)
      this.paragraph(this.content.title, { face: font(this.body + 20, true), heading: true, gap: 0 })
    for (const [order, row] of this.content.rows.entries()) {
      this.section = undefined
      const items = blocks(row.text)
      if (!items.length) throw Error('有消息没有可排版的正文，请返回检查所选文字。')
      const tag = this.showRole(row)
      if (order) {
        this.request(265, 31)
        this.box(edge, this.y, area, 2, 'rule')
        this.y += 31
      } else if (this.content.title) this.y += 10
      if (tag) {
        this.request(230, order ? 0 : 9)
        this.tag({ row, order })
      }
      this.section = { row, order }
      this.gap = this.content.title && order === 0 ? 18 : 0
      for (const item of items) {
        if (item.kind === 'heading') {
          const face = font(this.body + (item.level === 1 ? 14 : item.level === 2 ? 9 : 4), true)
          this.paragraph(item.text, { face, heading: true, gap: this.gap ? 30 : 0 })
        } else if (item.kind === 'rule') {
          this.request(13, 26)
          this.box(edge, this.y, area, 3, 'rule')
          this.y += 10
          this.gap = 22
        } else if (item.kind === 'code') await this.code(item)
        else if (item.kind === 'table') await this.table(item)
        else if (item.kind === 'list') {
          const face = font(this.body)
          this.ctx.font = family(this.style.paper, face)
          const x =
            edge + Math.max(53, Math.ceil(measure(this.ctx, item.bullet, face) + 24)) + item.indent * 33
          this.paragraph(item.text, { face, bullet: item.bullet, x, gap: Math.min(13, this.gap) })
        } else
          this.paragraph(item.text, { face: font(this.body), gap: this.gap, quote: item.kind === 'quote' })
        await this.checkpoint()
      }
    }
    this.finish()
    this.balance()
    if (!this.pages.some((p) => p.draw.some((item) => item.kind === 'line')))
      throw Error('没有可导出的文字。')
    return {
      pages: this.pages,
      style: { paper: this.style.paper, shape: this.style.shape },
      edited: !!this.content.edits,
      partial: this.content.rows.some((entry) => entry.partial),
    } satisfies Layout
  }
}

export async function layout(content: Content, style: Style, signal: AbortSignal) {
  signal.throwIfAborted()
  if (document.fonts) {
    await Promise.allSettled(
      [
        '400 41px Manrope',
        '700 41px Manrope',
        '400 33px "JetBrains Mono"',
        '700 33px "JetBrains Mono"',
      ].map((spec) => document.fonts.load(spec, 'LY0123')),
    )
    await document.fonts.ready
  }
  signal.throwIfAborted()
  return new Book(style, content, signal).draw()
}
