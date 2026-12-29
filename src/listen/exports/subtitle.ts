import type { Delivery, PublicRow } from './plan'
import { timecode } from './time'

const units = (char: string) => (/^\p{Mark}/u.test(char) ? 0 : char.codePointAt(0)! <= 0xff ? 1 : 2)
function width(value: string) {
  let n = 0
  for (const letter of value) n += units(letter)
  return n
}
const words =
  /〔已隐去〕|[ \t]+|[（《「【“‘(]?(?:[A-Za-z0-9_]+(?:[./-][A-Za-z0-9_]+)*|.(?:\p{Mark}|[\u{1F3FB}-\u{1F3FF}]|\u200d.)*)(?:[，。、；：！？…）】》」”’!?,.;:)\]%]{0,3})/gu

/** Fold within a single timed cue. No invented time offsets or word boundaries. */
function folded(line: string, columns: number) {
  if (!columns || width(line) <= columns * 2) return [line]
  const limit = columns * 2,
    rows: string[] = []
  let value = '',
    used = 0
  function push() {
    if (value.trim()) rows.push(value.trimEnd())
    value = ''
    used = 0
  }
  function add(text: string, size: number) {
    if (used && used + size > limit) push()
    if (!value && !text.trim()) return
    value += text
    used += size
  }
  for (const match of line.matchAll(words)) {
    const text = match[0],
      size = width(text)
    if (size > limit && /^[\x00-\x7f]+$/.test(text)) {
      for (const char of text) add(char, 1)
    } else add(text, size)
  }
  push()
  return rows
}
export function subtitleText(row: PublicRow, vtt: boolean, wrap: number) {
  const hard = row.text.split(/\r\n|[\r\n\u2028\u2029]/)
  const text = hard.filter((s) => s.trim().length)
  if (!vtt && row.speaker && text.length) text[0] = row.speaker + '：' + text[0]
  return { emptyLines: hard.length !== text.length, lines: text.flatMap((s) => folded(s, wrap)) }
}
export function inspectSubtitle(row: PublicRow, vtt: boolean, wrap: number) {
  const { lines, emptyLines } = subtitleText(row, vtt, wrap)
  const widths = lines.map(width)
  return {
    emptyLines,
    characters: lines.reduce((n, s) => n + s.length, Math.max(0, lines.length - 1)),
    wide: lines.length > 2 || widths.some((n) => n > 64),
    fast: widths.reduce((n, v) => n + v, 0) * 1000 > 20 * (row.end - row.start),
  }
}
const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
export function subtitle(data: Delivery, limit = data.rows.length, first = 0) {
  const vtt = data.product === 'vtt',
    separator = vtt ? '.' : ',',
    breaks = vtt ? '\n' : '\r\n'
  const blocks = vtt && !first ? ['WEBVTT'] : []
  for (const [i, row] of data.rows.slice(first, first + limit).entries()) {
    const { lines } = subtitleText(row, vtt, data.wrap)
    const value = lines.map(escape).join(breaks)
    const display = vtt && row.speaker ? '<v ' + escape(row.speaker) + '>' + value + '</v>' : value
    const range = timecode(row.start, separator) + ' --> ' + timecode(row.end, separator)
    blocks.push([String(first + i + 1), range, display].join(breaks))
  }
  return blocks.join(breaks + breaks) + breaks + breaks
}
