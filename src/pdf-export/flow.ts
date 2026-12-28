import type { PdfBlock, PdfFormat } from './contracts'
import { accent, bodyInk, muted, type Book, type Surface } from './paper'
import { flatten, textBox, wrap, writeLine, type Align, type TextOptions } from './text'
import { table } from './table'
import { linkTo, outline, type Target, type Bookmark } from './navigation'

export class Flow {
  readonly width: number
  readonly height: number
  readonly left: number
  readonly top: number
  readonly limit: number
  readonly usable: number
  readonly size: number
  readonly spacing: number
  #page?: Surface
  y = 0
  constructor(
    readonly book: Book,
    readonly format: PdfFormat,
  ) {
    this.width = format.landscape ? 841.89 : 595.276
    this.height = format.landscape ? 595.276 : 841.89
    this.left = format.margins === 'binding' ? 80 : format.margins === 'compact' ? 34 : 60
    const right = format.margins === 'compact' ? 34 : 60
    this.top = format.margins === 'compact' ? 37 : 60
    this.limit = this.height - this.top - (format.margins === 'compact' ? 9 : 0)
    this.usable = this.width - this.left - right
    this.size = Math.max(9, Math.min(18, format.points ?? 11.5))
    this.spacing = Math.max(1.26, Math.min(2.4, format.lineSpacing ?? 1.58))
    this.y = this.top
  }
  get page() {
    if (!this.#page) this.#page = this.book.newPage(this.width, this.height)
    return this.#page
  }
  get remaining() {
    return this.limit - this.y
  }
  get capacity() {
    return this.limit - this.top
  }
  advance() {
    this.#page?.flush()
    this.#page = undefined
    this.y = this.top
  }
  room(height: number) {
    if (this.remaining < Math.min(this.capacity, height) && this.y > this.top) this.advance()
  }
  async paragraph(
    text: string,
    size = this.size,
    opts: TextOptions & { align?: Align; aside?: boolean; fill?: string; gap?: number; keep?: number } = {},
  ) {
    const inset = opts.fill ? 10 : 0
    const width = this.usable - 2 * inset
    const rows = await wrap(this.book, text, width, size, {
      ...opts,
      spacing: opts.spacing ?? this.spacing,
    })
    if (opts.keep) this.room(flatten(rows) + opts.keep)
    else if (rows.length > 1) this.room(rows[0].height + rows[1].height)
    let start: Target | undefined
    for (const [index, row] of rows.entries()) {
      if (index === rows.length - 2 && index > 0) this.room(row.height + rows[index + 1].height)
      this.room(row.height)
      start ??= { page: this.page, top: this.y }
      if (opts.fill) this.page.rect(this.left, this.y, this.usable, row.height, opts.fill)
      if (opts.aside) this.page.rect(this.left, this.y, 2.5, row.height, accent)
      writeLine(this.page, row, this.left + inset, this.y, width, size, opts.color, opts.align)
      this.y += row.height
      if (index % 80 === 79) await this.book.job.step('排版长段落', index + 1, rows.length)
    }
    this.y += opts.gap ?? size * 0.42
    return start!
  }
  async cover(value: NonNullable<PdfFormat['cover']>) {
    const w = this.usable
    const page = this.page
    const scale = this.capacity / 710
    const center = async (text: string, top: number, height: number, size: number, bold = false) => {
      if (!text) return
      if (
        !(await textBox(page, text, this.left, this.top + top * scale, w, height * scale, size, {
          bold,
          align: 'center',
          minSize: 9,
        }))
      )
        throw new Error('封面字段过长，请缩短后导出。')
    }
    await center(value.school, 34, 65, 18)
    await center(value.category, 119, 68, 20, true)
    page.line(
      this.left + w * 0.43,
      this.top + 202 * scale,
      this.left + w * 0.57,
      this.top + 202 * scale,
      accent,
      1.6,
    )
    await center(value.title, 225, 175, 25, true)
    for (const [i, [label, valueText]] of value.fields.entries())
      await center(label + '　' + valueText, 432 + i * 35, 34, 13)
    await center(value.date, 630, 50, 12)
    this.advance()
  }
  async contents(blocks: PdfBlock[]) {
    const headings = blocks.filter((block) => block.kind === 'heading' && (block.level ?? 1) <= 4)
    const entries = new Map<PdfBlock, Target & { height: number }>()
    if (!headings.length) return entries
    await this.paragraph('目　录', 18, { align: 'center', bold: true, gap: 19 })
    for (const [i, heading] of headings.entries()) {
      if (heading.kind !== 'heading') continue
      const indent = Math.max(0, (heading.level ?? 1) - 1) * 13
      const w = this.usable - 38 - indent
      const rows = await wrap(this.book, heading.text, w, 11, { spacing: 1.55 })
      this.room(flatten(rows))
      entries.set(heading, {
        page: this.page,
        top: this.y,
        height: Math.min(this.remaining, flatten(rows)),
      })
      for (const line of rows) {
        this.room(line.height)
        writeLine(this.page, line, this.left + indent, this.y, w, 11, bodyInk)
        this.y += line.height
      }
      this.y += 4
      if (i % 8 === 7) await this.book.job.step('编排目录', i + 1, headings.length)
    }
    this.advance()
    return entries
  }
  async image(block: Extract<PdfBlock, { kind: 'image' }>) {
    const image = await this.book.image(block.data).catch(() => undefined)
    this.book.job.check()
    if (!image) {
      this.book.job.warn('有本地插图无法解码或超过尺寸限制，已保留图注。请检查 PNG 是否超过 600 万像素。')
      return this.paragraph('〔' + (block.caption || '图片') + '〕', 10, { color: muted })
    }
    const scale = Math.min(this.usable / image.width, (this.capacity - 55) / image.height, 1)
    const width = scale * image.width,
      height = scale * image.height
    this.room(height + (block.caption ? 35 : 10))
    this.page.image(image, this.left + (this.usable - width) / 2, this.y, width, height)
    this.y += height + 5
    if (block.caption) await this.paragraph(block.caption, 10, { align: 'center', color: muted, gap: 9 })
    else this.y += 6
  }
  footer(cover: boolean) {
    if (this.format.pageNumbers === false) return
    const pages = this.book.pages
    for (const [index, page] of pages.entries()) {
      if (!index && cover) continue
      const text = String(index + 1) + ' / ' + pages.length
      page.text(text, (this.width - this.book.measure(text, 9)) / 2, this.height - 29, 9, muted)
    }
  }
}

function tableCaption(block: PdfBlock | undefined) {
  if (
    block?.kind === 'paragraph' &&
    /^(?:\*\*|__)?表\s*[\d一二三四五六七八九十]/.test(block.text) &&
    block.text.length <= 150
  )
    return block.text
}

export async function renderDocument(book: Book, title: string, blocks: PdfBlock[], format: PdfFormat) {
  if (!blocks.length && !title.trim()) throw new Error('没有可导出的内容。')
  const flow = new Flow(book, format)
  const marks: Bookmark[] = []
  if (format.cover) await flow.cover(format.cover)
  const toc = format.contents ? await flow.contents(blocks) : undefined
  const heading = blocks[0]?.kind === 'heading' && (blocks[0].level ?? 1) === 1
  if (title.trim() && !heading && !format.cover)
    await flow.paragraph(title, 19, { bold: true, spacing: 1.42, gap: 10, keep: 30 })
  if (format.author && !format.cover && !heading)
    await flow.paragraph(format.author, 10, { color: muted, gap: 15 })
  for (const [i, block] of blocks.entries()) {
    await book.job.step('排版正文', i + 1, blocks.length)
    switch (block.kind) {
      case 'heading': {
        const level = block.level ?? 1
        const size = Math.max(flow.size, [19, 16, 14, 12][Math.min(3, Math.max(0, level - 1))])
        if (flow.y > flow.top) flow.y += level === 1 ? 13 : 9
        const target = await flow.paragraph(block.text, size, {
          color: level === 1 ? bodyInk : '#283752',
          bold: true,
          spacing: 1.4,
          gap: 7,
          align: level === 1 && format.indent ? 'center' : 'left',
          keep: flow.size * 2.5,
        })
        marks.push({ ...target, title: block.text, level })
        const entry = toc?.get(block)
        if (entry) {
          const n = String(book.pages.indexOf(target.page) + 1)
          entry.page.text(n, flow.left + flow.usable - book.measure(n, 10), entry.top + 3, 10, muted)
          linkTo(entry, flow.left, flow.usable, target)
        }
        if (!i && format.author && !format.cover)
          await flow.paragraph(format.author, 10, {
            color: muted,
            gap: 12,
            align: format.indent ? 'center' : 'left',
          })
        break
      }
      case 'paragraph':
        if (blocks[i + 1]?.kind === 'table' && tableCaption(block)) break
        await flow.paragraph(block.text, flow.size, {
          indent:
            format.indent && !/^(?:•|\d+[.)、]|\[\d+\]|〔注\d+〕)/.test(block.text) ? flow.size * 2 : 0,
        })
        break
      case 'quote':
        await flow.paragraph(block.text, flow.size, {
          color: '#415471',
          aside: true,
          fill: '#f0f3f9',
          gap: 9,
        })
        break
      case 'code':
        await flow.paragraph(block.text, Math.min(10.5, flow.size), {
          literal: true,
          spacing: 1.58,
          fill: '#f2f4f8',
          gap: 10,
        })
        break
      case 'list':
        for (const [j, item] of block.items.entries())
          await flow.paragraph((block.ordered ? j + 1 + '. ' : '• ') + item)
        break
      case 'table':
        await table(flow, block, tableCaption(blocks[i - 1]))
        break
      case 'image':
        await flow.image(block)
        break
      case 'math':
        await flow.paragraph(block.tex, flow.size * 1.08, { display: true, align: 'center', gap: 10 })
        break
      case 'rule':
        flow.room(16)
        flow.page.line(flow.left, flow.y + 5, flow.left + flow.usable, flow.y + 5, '#b5becd', 0.65)
        flow.y += 16
        break
      case 'pageBreak':
        flow.advance()
        break
    }
  }
  if (!book.pages.length) throw new Error('未找到可排版的正文。')
  outline(book, marks)
  flow.footer(!!format.cover)
}
