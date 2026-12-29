import type { Kind, Presentation } from './model'

export const perMM = 8
const family = 'Arial, Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif'
const ink = '#18252A'
const hues = ['#07645F', '#BF511D', '#2859A4', '#8A6509', '#445350', '#43802E']
const dashes = ['', '16 6', '4 6', '16 6 4 6', '10 5 3 5 3 5', '7 4']
const format = (n: number) => {
  if (!Number.isFinite(n)) throw Error('绘图尺寸无效，请核查轴范围。')
  return String(Math.round(n * 1000) / 1000)
}
function safe(text: string) {
  return text
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\uFFFE\uFFFF]/gu, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}
export type Hit = {
  x: number
  y: number
  row: number
  series: number
  box?: [number, number, number, number]
}
export type Figure = {
  xml: string
  w: number
  h: number
  hits: Hit[]
  notes: string[]
  description: string
}
export type Anchor = 'start' | 'middle' | 'end'

/** A self-contained SVG vocabulary. Only escaped text and finite numeric
 * coordinates can come from the workbook. Every drawable stays a vector. */
export class Surface {
  readonly w: number
  readonly fs: number
  readonly margin: number
  readonly small: number
  readonly hits: Hit[] = []
  readonly notes: string[] = []
  readonly black: boolean
  private output: string[] = []
  private defs: string[] = []
  private ctx: CanvasRenderingContext2D
  private widths = new Map<string, number>()
  constructor(readonly style: Presentation) {
    this.w = style.paper * perMM
    this.fs = Math.round(((style.typeSize * 25.4 * perMM) / 72) * 10) / 10
    this.small = this.fs * 0.9
    this.margin = Math.round(this.fs * 1.15)
    this.black = style.style === 'mono'
    const ctx = document.createElement('canvas').getContext('2d')
    if (!ctx) throw Error('当前设备无法测量文字。')
    this.ctx = ctx
  }
  color(index: number) {
    return this.black ? '#171717' : hues[index % hues.length]
  }
  measure(text: string, size = this.fs, bold = false) {
    const key = size + '|' + Number(bold) + '|' + text
    const value = this.widths.get(key)
    if (value !== undefined) return value
    this.ctx.font = (bold ? '700 ' : '400 ') + size + 'px ' + family
    const next = this.ctx.measureText(text).width
    if (this.widths.size < 10000) this.widths.set(key, next)
    return next
  }
  wrap(text: string, limit: number, size = this.fs, bold = false) {
    if (!text) return []
    if (this.measure(text, size, bold) <= limit) return [text]
    if (limit < size * 0.95) throw Error('标签空间不足，请减少类别或增大图幅。')
    const units = Array.from(text)
    const lines: string[] = []
    for (let i = 0; i < units.length;) {
      let a = i,
        b = Math.min(i + Math.ceil((limit / size) * 7), units.length)
      while (a < b) {
        const m = Math.ceil((a + b) / 2)
        if (this.measure(units.slice(i, m).join(''), size, bold) <= limit) a = m
        else b = m - 1
      }
      let end = Math.max(i + 1, a)
      if (end < units.length && end > i + 1) {
        if (
          end - i >= 6 &&
          units.length - end < Math.min(5, (end - i) * 0.4) &&
          units.slice(i, end).some((t) => /\p{Script=Han}/u.test(t))
        ) {
          const max = end
          end = i + Math.ceil((units.length - i) * 0.56)
          for (let j = max - 1; j > i + (max - i) * 0.5; j--) {
            if (/[，；、。（与及]/.test(units[j - 1])) {
              end = j
              break
            }
          }
        }
        if (/[a-z0-9]/i.test(units[end]) && /[a-z0-9]/i.test(units[end - 1])) {
          let j = end
          while (j > i && /[a-z0-9]/i.test(units[j - 1])) j--
          if (j > i + (end - i) * 0.35) end = j
        }
        if (end - i > 1 && (/[，。；、？！)：）》]/.test(units[end]) || /[（【《]/.test(units[end - 1])))
          end--
      }
      const line = units.slice(i, end).join('').trim()
      if (line) lines.push(line)
      i = end
      while (units[i] === ' ') i++
    }
    return lines
  }
  label(
    value: string,
    x: number,
    cy: number,
    anchor: Anchor = 'start',
    size = this.fs,
    bold = false,
    angle = 0,
  ) {
    if (!value) return
    const length = this.measure(value, size, bold)
    const transform = angle ? ' transform="rotate(' + angle + ' ' + format(x) + ' ' + format(cy) + ')"' : ''
    this.output.push(
      '<text x="' +
        format(x) +
        '" y="' +
        format(cy + size * 0.335) +
        '" text-anchor="' +
        anchor +
        '" font-size="' +
        format(size) +
        '" font-weight="' +
        (bold ? 700 : 400) +
        '" textLength="' +
        format(length) +
        '" lengthAdjust="spacingAndGlyphs"' +
        transform +
        '>' +
        safe(value) +
        '</text>',
    )
  }
  line(x: number, y: number, x2: number, y2: number, color = ink, weight = 1.9, dash = '') {
    this.output.push(
      '<line x1="' +
        format(x) +
        '" y1="' +
        format(y) +
        '" x2="' +
        format(x2) +
        '" y2="' +
        format(y2) +
        '" stroke="' +
        color +
        '" stroke-width="' +
        format(weight) +
        '"' +
        (dash ? ' stroke-dasharray="' + dash + '"' : '') +
        '/>',
    )
  }
  path(points: { x: number; y: number }[], index: number) {
    if (points.length < 2) return
    const d = points.map(({ x, y }, i) => (i ? 'L' : 'M') + format(x) + ',' + format(y)).join('')
    this.output.push(
      '<path d="' +
        d +
        '" fill="none" stroke="' +
        this.color(index) +
        '" stroke-width="3.4" stroke-linejoin="round"' +
        (dashes[index] ? ' stroke-dasharray="' + dashes[index] + '"' : '') +
        '/>',
    )
  }
  zero(x: number, y: number, index: number, size: number) {
    this.output.push(
      '<circle cx="' +
        format(x) +
        '" cy="' +
        format(y) +
        '" r="' +
        format(Math.min(5.5, size * 0.32)) +
        '" stroke="' +
        this.color(index) +
        '" stroke-width="2.4" fill="white"/>',
    )
  }
  marker(x: number, y: number, index: number, r: number, filled: boolean) {
    const color = this.color(index)
    const paint =
      ' stroke="' +
      color +
      '" stroke-width="' +
      format(Math.max(1.4, r * 0.34)) +
      '" fill="' +
      (filled ? color : '#fff') +
      '"'
    if (index === 0) {
      this.output.push(
        '<circle cx="' + format(x) + '" cy="' + format(y) + '" r="' + format(r) + '"' + paint + '/>',
      )
      return
    }
    if (index >= 4) {
      if (index === 4) {
        this.line(x - r, y, x + r, y, color, 2.6)
        this.line(x, y - r, x, y + r, color, 2.6)
      } else {
        this.line(x - r, y - r, x + r, y + r, color, 2.5)
        this.line(x - r, y + r, x + r, y - r, color, 2.5)
      }
      return
    }
    const shape =
      index === 1
        ? [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ]
        : index === 2
          ? [
              [0, -1.25],
              [1.1, 0.9],
              [-1.1, 0.9],
            ]
          : [
              [0, -1.25],
              [1.15, 0],
              [0, 1.25],
              [-1.15, 0],
            ]
    this.output.push(
      '<polygon points="' +
        shape.map(([dx, dy]) => format(x + dx * r) + ',' + format(y + dy * r)).join(' ') +
        '"' +
        paint +
        '/>',
    )
  }
  patterns(count: number) {
    const bodies = [
      '',
      'M-1 1L1 -1M0 10L10 0M9 11L11 9',
      'M0 5H10',
      'M-1 9L1 11M0 0L10 10M9 -1L11 1',
      'M5 0V10',
      'M0 5H10M5 0V10',
    ]
    for (let i = 0; i < count; i++) {
      const base = this.black ? (i === 0 ? '#333' : '#fff') : this.color(i)
      const hatch = this.black ? '#333' : '#fff'
      this.defs.push(
        '<pattern id="lyfig' +
          i +
          '" patternUnits="userSpaceOnUse" width="10" height="10">' +
          '<rect width="10" height="10" fill="' +
          base +
          '"/>' +
          (i
            ? '<path d="' + bodies[i] + '" fill="none" stroke="' + hatch + '" stroke-width="1.45"/>'
            : '') +
          '</pattern>',
      )
    }
  }
  bar(x: number, y: number, w: number, h: number, index: number) {
    this.output.push(
      '<rect x="' +
        format(x) +
        '" y="' +
        format(y) +
        '" width="' +
        format(Math.max(0, w)) +
        '" height="' +
        format(Math.max(0, h)) +
        '" fill="url(#lyfig' +
        index +
        ')" stroke="' +
        this.color(index) +
        '" stroke-width="1.2"/>',
    )
  }
  legend(x: number, y: number, index: number, kind: Kind) {
    if (kind === 'columns' || kind === 'bars') this.bar(x + 2, y - 9, 32, 18, index)
    else {
      if (kind === 'line')
        this.path(
          [
            { x, y },
            { x: x + 42, y },
          ],
          index,
        )
      this.marker(x + 21, y, index, 6.5, kind === 'scatter' && index === 0)
    }
  }
  finish(height: number, title: string, description: string): Figure {
    const h = Math.ceil(height)
    if (!Number.isFinite(h) || h > 2600)
      throw Error('图高超过打印范围，请精简标签、减少类别或选择更宽的图幅。')
    const xml =
      '<svg xmlns="http://www.w3.org/2000/svg" role="img" width="' +
      this.w / perMM +
      'mm" height="' +
      h / perMM +
      'mm" viewBox="0 0 ' +
      this.w +
      ' ' +
      h +
      '" font-family="' +
      family +
      '" fill="' +
      (this.black ? '#111111' : ink) +
      '">' +
      '<title>' +
      safe(title) +
      '</title><desc>' +
      safe(description) +
      '</desc>' +
      (this.defs.length ? '<defs>' + this.defs.join('') + '</defs>' : '') +
      '<rect width="100%" height="100%" fill="#FFFFFF"/>' +
      this.output.join('') +
      '</svg>'
    return { xml, h, w: this.w, hits: this.hits, notes: this.notes, description }
  }
}
