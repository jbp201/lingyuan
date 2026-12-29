import {
  names,
  perMM,
  type Layout,
  type Person,
  type ProofRow,
  type Slot,
  type Style,
  type Template,
} from './model'
import { clean } from './source'

export type Measure = (text: string, size: number) => number
type Role = Slot | 'title'
type Choice = { role: Role; lines: string[]; min: number; max: number; cost: number; target: number }
export type Line = { text: string; role: Role; at: number; size: number }
export type Face = { lines: Line[]; pad: number; signature: number; proof: ProofRow }
const sizes: Record<Template, [number, number, number, number, number]> = {
  tent: [69, 17, 15, 14, 12],
  badge: [31, 13, 11, 12, 10],
  portrait: [27, 14, 11, 12, 10],
  stub: [21, 11, 10, 12, 9],
  label: [18, 10, 9, 11, 8],
}
export function recommended(kind: Template) {
  return sizes[kind][0]
}
const cap = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))

/** Split only at natural word boundaries when they exist. Names and
 * identifiers cannot be truncated to fill a layout. */
function candidates(text: string, measure: Measure, limit: number, maxLines: number) {
  const raw = text.match(/[A-Za-z0-9]+(?:[.'’_-][a-zA-Z0-9]+)*|\s+|./gu) ?? []
  const tokens: string[] = []
  for (const part of raw) {
    const last = tokens.at(-1)
    if (last && (/^[，。、：；！?)）】》,.:;]$/u.test(part) || /[(（【《]$/.test(last)))
      tokens[tokens.length - 1] += part
    else tokens.push(part)
  }
  const words = tokens.map((word) => ({ text: word, w: measure(word, 1) }))
  function wrap(max: number) {
    const lines: string[] = []
    let pending = '',
      width = 0,
      gap = '',
      space = 0
    for (const entry of words) {
      if (!entry.text.trim()) {
        gap += entry.text
        space += entry.w
        continue
      }
      if (pending && width + space + entry.w > max + 1e-7) {
        lines.push(pending)
        pending = ''
        width = 0
      }
      if (pending) {
        pending += gap
        width += space
      }
      pending += entry.text
      width += entry.w
      space = 0
      gap = ''
    }
    if (pending) lines.push(pending)
    return lines
  }
  const data = [{ lines: [text], size: limit / measure(text, 1) }]
  for (let n = 2; n <= maxLines; n++) {
    let lo = Math.max(...words.map((w) => w.w)),
      hi = measure(text, 1)
    for (let it = 0; it < 16; it++) {
      const mid = (lo + hi) / 2
      if (wrap(mid).length > n) lo = mid
      else hi = mid
    }
    const lines = wrap(hi)
    if (lines.length !== n) continue
    const width = Math.max(...lines.map((s) => measure(s, 1)))
    data.push({ lines, size: limit / width })
  }
  return data
}

function profile(layout: Layout, style: Style, role: Role) {
  const [main, second, unit, code, title] = sizes[layout.template]
  const ceiling = { primary: style.target || main, secondary: second, unit, code, title }[role]
  const primary = role === 'primary'
  const min = primary
    ? Math.min(ceiling, { tent: 20, badge: 12, portrait: 12, stub: 10, label: 8.5 }[layout.template])
    : layout.template === 'tent'
      ? 9.5
      : role === 'code'
        ? 7.5
        : 7
  return { ceiling, min, maxLines: role === 'code' ? 1 : primary ? 3 : 2 }
}

export function face(person: Person, layout: Layout, style: Style, measure: Measure): Face {
  if (style.target !== 0 && (!Number.isFinite(style.target) || style.target < 9 || style.target > 130))
    throw Error('主文字目标字号请设在 9 至 130 磅，填 0 使用自动字号。')
  const width = layout.width * perMM,
    height = layout.height * perMM
  const pad = cap(width * 0.05, 7, 22)
  const top = cap(height * 0.065, 5, 14)
  const signature = layout.template === 'stub' ? 11 * perMM : 0
  const limit = width - pad * 2 - 2
  const text: { role: Role; value: string; address: string }[] = []
  const heading = clean(style.title)
  if (heading) text.push({ role: 'title', value: heading, address: '统一标题' })
  for (const field of person.fields)
    if (field.display)
      text.push({
        role: field.slot,
        value: field.display,
        address: field.address + ' ' + names[field.slot],
      })
  const gap = cap(height * 0.019, 1.4, 4.8)
  const available = height - top * 2 - signature - gap * (text.length - 1)
  const options = text.map(({ role, value, address }) => {
    const { ceiling, min, maxLines } = profile(layout, style, role)
    const out: Choice[] = []
    for (const v of candidates(value, measure, limit, maxLines)) {
      if (v.size < min) continue
      out.push({
        role,
        min,
        max: Math.min(v.size, ceiling),
        target: ceiling,
        lines: v.lines,
        cost: v.lines.length * 1.23,
      })
    }
    if (!out.length)
      throw Error(
        '第 ' + (person.row + 1) + ' 行的 ' + address + ' 太长，无法完整放入。请增大卡宽或调整字段。',
      )
    return out
  })
  type Fit = { value: Choice; size: number }
  let winner: Fit[] = []
  let high = -Infinity
  const grown: Choice[] = []
  function optimize(i: number) {
    if (i < options.length) {
      for (const next of options[i]) {
        grown.push(next)
        optimize(i + 1)
        grown.pop()
      }
      return
    }
    const required = grown.reduce((n, v) => n + v.min * v.cost, 0)
    if (required > available) return
    const extra = grown.reduce((n, v) => n + (v.max - v.min) * v.cost, 0)
    const ratio = extra ? Math.min(1, (available - required) / extra) : 1
    const current = grown.map((value) => ({
      value,
      size: Math.floor((value.min + (value.max - value.min) * ratio) * 10) / 10,
    }))
    const heading = current.find((item) => item.value.role === 'primary')!
    let score = 0
    for (const item of current) {
      const { value } = item
      if (value.role !== 'primary')
        item.size = Math.max(value.min, Math.min(item.size, Math.floor(heading.size * 0.81 * 10) / 10))
      const weight = value.role === 'primary' ? 5 : value.role === 'code' ? 1.6 : 1
      score += weight * (Math.log(item.size / value.min) - 0.24 * (value.lines.length - 1))
    }
    if (score > high) {
      winner = current
      high = score
    }
  }
  optimize(0)
  if (!winner.length)
    throw Error('第 ' + (person.row + 1) + ' 行文字较多，当前面高不足。请增大高度或减少印刷字段。')
  const lines: Line[] = []
  const used = winner.reduce((n, item) => n + item.value.cost * item.size, 0)
  let y = top + (available - used) / 2
  for (const { size, value } of winner) {
    for (const line of value.lines) {
      if (measure(line, size) > limit + 0.01)
        throw Error('第 ' + (person.row + 1) + ' 行排版过宽，请调大尺寸。')
      lines.push({ text: line, role: value.role, at: y + size * 0.07, size })
      y += size * 1.23
    }
    y += gap
  }
  const first = winner.find((item) => item.value.role === 'primary')!
  return {
    lines,
    pad,
    signature,
    proof: {
      row: person.row,
      size: first.size,
      lines: first.value.lines.length,
      compact: first.size < first.value.target * 0.75 || first.value.lines.length > 1,
    },
  }
}
