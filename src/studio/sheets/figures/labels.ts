import type { Data } from './model'
import type { Surface } from './svg'
import { clean } from './source'

export function paragraph(s: Surface, text: string, top: number, title = false) {
  const size = title ? s.fs * 1.32 : s.small
  const lines = s.wrap(clean(text), s.w - 2 * s.margin, size, title)
  if (!lines.length) return top
  const h = size * 1.32
  for (const [i, line] of lines.entries())
    s.label(line, title ? s.w / 2 : s.margin, top + h * (i + 0.5), title ? 'middle' : 'start', size, title)
  return top + lines.length * h + size * 0.52
}

export function legend(s: Surface, data: Data, top: number) {
  type Piece = { id: number; lines: string[]; w: number }
  const room = s.w - 2 * s.margin,
    gap = s.fs * 1.3,
    offset = 54,
    h = s.fs * 1.38
  let group: Piece[] = [],
    used = 0
  function paint() {
    if (!group.length) return
    let x = (s.w - used) / 2
    let n = 1
    for (const item of group) {
      s.legend(x, top + h / 2, item.id, data.kind)
      for (const [i, line] of item.lines.entries()) s.label(line, x + offset, top + (i + 0.5) * h, 'start')
      x += item.w + gap
      n = Math.max(n, item.lines.length)
    }
    top += n * h + 7
    group = []
    used = 0
  }
  for (const [id, entry] of data.series.entries()) {
    const lines = s.wrap(entry.name, room - offset)
    const w = offset + Math.max(...lines.map((text) => s.measure(text)))
    if (group.length && (w + used + gap > room || lines.length > 1)) paint()
    used += w + (group.length ? gap : 0)
    group.push({ id, lines, w })
    if (lines.length > 1) paint()
  }
  paint()
  return top
}

export type CategoryTicks = {
  show: { at: number; lines: string[]; anchor: 'start' | 'middle' | 'end' }[]
  mapping: boolean
  indexed: boolean
  depth: number
}

export function categories(s: Surface, data: Data, room: number): CategoryTicks {
  const n = data.rows.length
  const mode = s.style.categoryLabels
  const font = s.small
  const full = mode === 'full'
  const slot = room / n
  function labels(count: number, rows: boolean) {
    const sparse = count < n
    const step = room / count
    const show: CategoryTicks['show'] = []
    let depth = 1
    if (count > 80 || step < font) return
    for (let k = 0; k < count; k++) {
      const at = count === 1 ? 0 : Math.round((k * (n - 1)) / (count - 1))
      const label = rows ? String(data.rows[at].row + 1) : data.rows[at].label
      const anchor = sparse && k === 0 ? 'start' : sparse && k === count - 1 ? 'end' : 'middle'
      const cap = sparse ? step * (anchor === 'middle' ? 0.8 : 0.55) - 5 : slot - 6
      if (cap < font || label.length > 300) return
      const lines = s.wrap(label, cap, font)
      if (!lines.length || lines.length > (full ? 5 : 3) || (rows && lines.length > 1)) return
      depth = Math.max(depth, lines.length)
      show.push({ at, lines, anchor })
    }
    return { show, depth, indexed: rows, mapping: false }
  }
  if (mode !== 'rows') {
    const all = labels(n, false)
    if (all) return all
    if (full) throw Error('横轴文字放不下。请改为自动编号、横向条形图或更宽的图幅。')
    if (n > 22) {
      const fewer = labels(Math.min(n, Math.max(2, Math.floor(room / (font * 5)))), false)
      if (fewer) {
        s.notes.push('横轴只标出 ' + fewer.show.length + ' 个刻度，所有数据位置均保留。')
        return fewer
      }
    }
  }
  const byRow = labels(n, true) ?? labels(Math.max(2, Math.min(n, Math.floor(room / (font * 6)))), true)
  if (!byRow) throw Error('行号刻度过密，请改用更宽的图幅。')
  byRow.mapping = mode === 'auto' && n <= 22 && byRow.show.length === n
  s.notes.push(
    byRow.mapping ? '类别名称较长，图下附原表行号与类别对照。' : '横轴以工作表行号标记，未省略数据点。',
  )
  return byRow
}

export function mappings(s: Surface, data: Data, top: number) {
  const names = data.rows.map((row) => row.label)
  const numberWidth = Math.max(...data.rows.map((r) => s.measure(String(r.row + 1), s.small, true)))
  const indent = numberWidth + s.small * 0.84
  const room = s.w - 2 * s.margin,
    gap = 24
  const long = names.filter((name) => s.measure(name, s.small) + indent > (room - gap) / 2).length
  const columns = long * 2 >= names.length ? 1 : 2
  const w = (room - (columns - 1) * gap) / columns
  const h = s.small * 1.36
  s.line(s.margin, top, s.w - s.margin, top, '#99A6A6', 1.2)
  top += s.small * 0.62
  s.label('原表行号与类别', s.margin, top + h * 0.5, 'start', s.small, true)
  top += h * 1.14
  for (let i = 0; i < names.length; i += columns) {
    let level = 1
    for (let j = 0; j < columns && i + j < names.length; j++) {
      if (names[i + j].length > 400) throw Error('类别名过长，请在工作表副本里缩短标签，或选择按行号标记。')
      const left = s.margin + (w + gap) * j
      s.label(String(data.rows[i + j].row + 1), left + numberWidth, top + h * 0.5, 'end', s.small, true)
      const wrapped = s.wrap(names[i + j], w - indent, s.small)
      for (const [k, line] of wrapped.entries())
        s.label(line, left + indent, top + (k + 0.5) * h, 'start', s.small)
      level = Math.max(level, wrapped.length)
    }
    top += level * h + s.small * 0.25
  }
  return top + s.small * 0.3
}
