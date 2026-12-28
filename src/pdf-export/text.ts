import { formulaFragments } from '../studio/slides/math-text'
import { bodyInk, type Book, type Surface } from './paper'
import { expression, type Formula } from './math'

type Position = 'sub' | 'sup'
const scriptScale = 0.7
export type Inline = {
  text: string
  width: number
  bold: boolean
  formula?: Formula
  height?: number
  position?: Position
}
export type Line = { items: Inline[]; height: number; width: number; indent: number }
export type Align = 'left' | 'center' | 'right'
export type TextOptions = {
  bold?: boolean
  spacing?: number
  indent?: number
  color?: string
  literal?: boolean
  display?: boolean
  maxHeight?: number
}
const words =
  /[ \u3000]+|[（《「『【“‘(]?(?:〔注\d+〕|[A-Za-z0-9_]+|.)(?:[，。、；：！？…）】》」』”’!?,.;:)\]]{0,3})/gu
export const flatten = (lines: Line[]) => lines.reduce((h, line) => h + line.height, 0)
const clean = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')

export async function wrap(
  book: Book,
  text: string,
  width: number,
  size: number,
  options: TextOptions = {},
): Promise<Line[]> {
  const height = size * (options.spacing ?? 1.55),
    lines: Line[] = []
  const fresh = (indent = 0): Line => ({ items: [], height, width: 0, indent })
  let line = fresh(Math.min(width / 3, options.indent ?? 0))
  const push = () => {
    lines.push(line)
    line = fresh()
  }
  function append(value: string, length: number, bold: boolean, position?: Position) {
    const prior = line.items.at(-1)
    if (prior && prior.bold === bold && prior.position === position && !prior.formula) {
      prior.text += value
      prior.width += length
    } else line.items.push({ text: value, width: length, bold, position })
    line.width += length
  }
  function word(value: string, bold: boolean, position?: Position) {
    const em = position ? size * scriptScale : size
    let length = book.measure(value, em)
    if (length > width - line.indent) {
      for (const symbol of value) {
        length = book.measure(symbol, em)
        if (line.width && line.width + line.indent + length > width + 0.001) push()
        append(symbol, length, bold, position)
      }
      return
    }
    if (line.width + line.indent + length > width + 0.001) {
      push()
      if (!options.literal && !value.trim()) return
    }
    append(value, length, bold, position)
  }
  function basic(value: string, bold = false, position?: Position) {
    const rows = clean(value).split('\n')
    for (const [i, row] of rows.entries()) {
      if (i) push()
      for (const match of row.matchAll(words)) word(match[0], !!options.bold || bold, position)
    }
  }
  function styled(value: string, inherited = false) {
    const links = value.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1（$2）')
    let index = 0
    for (const match of links.matchAll(/(\*\*|__|~~|`)(.+?)\1|<(sup|sub)>(.+?)<\/\3>/gi)) {
      basic(links.slice(index, match.index), inherited)
      if (match[3]) basic(match[4], inherited, match[3].toLowerCase() as Position)
      else if (match[1] === '**' || match[1] === '__') styled(match[2], true)
      else basic(match[2], inherited)
      index = match.index! + match[0].length
    }
    basic(links.slice(index), inherited)
  }
  async function equation(tex: string, display: boolean) {
    const image = await expression(book, tex, display, options.color ?? bodyInk)
    if (!image) {
      basic(tex)
      return
    }
    const scale = Math.min(size, width / image.width, (options.maxHeight ?? 185) / image.height)
    if (display && line.items.length) push()
    const w = image.width * scale,
      h = image.height * scale
    if (line.items.length && line.width + line.indent + w > width) push()
    const raw = clean(tex).replace(/\n/g, ' ')
    line.items.push({ text: raw, width: w, bold: false, formula: image, height: h })
    line.width += w
    line.height = Math.max(line.height, h + size * 0.3)
    if (scale < size * 0.58) book.job.warn('部分较宽公式已缩小，请核对打印字号。')
  }
  if (options.literal) basic(text)
  else if (options.display) await equation(text, true)
  else
    for (const fragment of formulaFragments(text)) {
      if (typeof fragment === 'string') styled(fragment)
      else if (fragment.problem) {
        basic(fragment.raw)
        book.job.warn('有公式标记不完整，已保留原文。')
      } else await equation(fragment.source, fragment.display)
    }
  if (line.items.length || !lines.length) push()
  return lines
}

export function writeLine(
  page: Surface,
  line: Line,
  x: number,
  top: number,
  width: number,
  size: number,
  color = bodyInk,
  align: Align = 'left',
) {
  const gap = Math.max(0, width - line.width - line.indent)
  let at = x + line.indent + (align === 'left' ? 0 : align === 'right' ? gap : gap / 2)
  for (const item of line.items) {
    if (item.formula) {
      const h = item.height!,
        w = item.width
      page.image(item.formula.image, at, top + (line.height - h) / 2, w, h)
      // The TeX text is the searchable equivalent of the local high-resolution formula.
      const em = page.book.measure(item.text, 1)
      if (em > 0 && w / em > 0.025) {
        const hidden = Math.min(size, w / em)
        page.text(item.text, at, top + (line.height - hidden) / 2, hidden, color, false, true)
      }
    } else {
      const baseline = top + (line.height - size) / 2
      const offset = item.position === 'sup' ? -0.12 : item.position === 'sub' ? 0.41 : 0
      page.text(
        item.text,
        at,
        baseline + size * offset,
        item.position ? size * scriptScale : size,
        color,
        item.bold,
      )
    }
    at += item.width
  }
}

export async function textBox(
  page: Surface,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  options: TextOptions & { align?: Align; minSize?: number } = {},
) {
  const minimum = options.minSize ?? Math.min(size, 8)
  let font = size,
    lines: Line[] = []
  while (font >= minimum) {
    lines = await wrap(page.book, text, w, font, {
      ...options,
      spacing: options.spacing ?? 1.27,
      maxHeight: h * 0.88,
    })
    const height = flatten(lines)
    if (height <= h + 0.01) {
      let top = y + (h - height) / 2
      for (const line of lines) {
        writeLine(page, line, x, top, w, font, options.color, options.align)
        top += line.height
      }
      return true
    }
    if (font === minimum) break
    font = Math.max(minimum, Math.min(font - 0.5, font * Math.sqrt(h / height)))
  }
  return false
}
