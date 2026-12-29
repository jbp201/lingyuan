import { axisTitle } from './data'
import { scale, dataLabel, type Axis } from './axis'
import { categories, legend, mappings, paragraph, type CategoryTicks } from './labels'
import { labels, type Data, type Presentation } from './model'
import { Surface, type Hit } from './svg'

const rule = '#223033',
  gridLine = '#B5C3C5'
type Plot = { left: number; top: number; w: number; h: number }
type Pos = { x: number; y: number; row: number }
const widest = (s: Surface, a: Axis) => Math.max(...a.ticks.map((t) => s.measure(t.label, s.small)))
function numbers(s: Surface, values: number[], percent: boolean, zero: boolean, left: number, bar = false) {
  for (let count = 6; count >= 2; count--) {
    const axis = scale(values, percent, zero, bar ? s.style.minimum : '', bar ? s.style.maximum : '', count)
    const label = widest(s, axis)
    const edge = Math.max(left, s.margin + label / 2)
    const room = s.w - edge - s.margin - label / 2
    if (room < 260) continue
    if ((room * axis.step) / (axis.high - axis.low) >= label + 14) return { axis, edge, room }
  }
  throw Error('数字刻度较长，当前宽度下无法完整排版。请选择更宽图幅或换算单位。')
}

function axisY(s: Surface, area: Plot, axis: Axis, text: string[]) {
  const { left, w, top, h } = area
  for (const tick of axis.ticks) {
    const y = top + h * (1 - axis.fraction(tick.value))
    if (s.style.grid && y < top + h - 0.1) s.line(left, y, left + w, y, gridLine, 1.25, '6 6')
    s.line(left - 8, y, left, y, rule, 1.6)
    s.label(tick.label, left - 16, y, 'end', s.small)
  }
  if (axis.low < 0 && axis.high > 0) {
    const y = top + h * (1 - axis.fraction(0))
    s.line(left, y, left + w, y, rule, 1.8)
  }
  verticalLabel(s, area, text)
}
function verticalLabel(s: Surface, area: Plot, text: string[]) {
  for (const [i, line] of text.entries())
    s.label(line, s.margin + s.fs * (0.6 + i * 1.25), area.top + area.h / 2, 'middle', s.fs, false, -90)
}
function axisX(s: Surface, area: Plot, axis: Axis) {
  const { left, w, top, h } = area
  for (const tick of axis.ticks) {
    const x = left + w * axis.fraction(tick.value)
    if (s.style.grid && x > left + 0.1) s.line(x, top, x, top + h, gridLine, 1.25, '6 6')
    s.line(x, top + h, x, top + h + 8, rule, 1.6)
    s.label(tick.label, x, top + h + 14 + s.small * 0.62, 'middle', s.small)
  }
  if (axis.low < 0 && axis.high > 0) {
    const x = left + w * axis.fraction(0)
    s.line(x, top, x, top + h, rule, 1.8)
  }
}
function xCaption(s: Surface, area: Plot, depth: number, title: string) {
  let bottom = area.top + area.h + 16 + s.small * 1.27 * depth + s.fs * 0.45
  const lines = s.wrap(title, area.w)
  for (const line of lines) {
    s.label(line, area.left + area.w / 2, bottom + s.fs * 0.5, 'middle')
    bottom += s.fs * 1.32
  }
  return bottom + 10
}
function frame(s: Surface, p: Plot) {
  s.line(p.left, p.top, p.left, p.top + p.h, rule, 2.2)
  s.line(p.left, p.top + p.h, p.left + p.w, p.top + p.h, rule, 2.2)
}
function addBar(
  s: Surface,
  vertical: boolean,
  x: number,
  y: number,
  zero: number,
  size: number,
  row: number,
  series: number,
) {
  const span = vertical ? Math.abs(zero - y) : Math.abs(zero - x)
  const box: [number, number, number, number] = vertical
    ? [x - size / 2, Math.min(zero, y), size, span]
    : [Math.min(zero, x), y - size / 2, span, size]
  if (span > 0) s.bar(...box, series)
  else s.zero(x, y, series, size)
  s.hits.push({ x, y, row, series, box })
}
function barSize(space: number, n: number) {
  const group = Math.min(space * 0.74, 96 * n)
  const slot = group / n
  const size = slot * 0.89
  if (size < 9) throw Error('柱子过密。请减少类别或系列，或切换为折线图。')
  return { size, at: (i: number) => -group / 2 + slot * (i + 0.5) }
}

function annotations(s: Surface, area: Plot, data: Data) {
  if (!s.style.dataLabels) return
  if (data.errorNote) {
    s.notes.push('启用误差线时，可点击数值检查中心值及上下端点。')
    return
  }
  if (s.hits.length > 50) {
    s.notes.push('点位多于 50 个，为避免重叠未在图中标值。逐项数值可在核对页查看。')
    return
  }
  const placed: { x: number; y: number; w: number; h: number }[] = []
  const f = s.small * 0.92,
    h = f * 1.22
  if (
    s.style.decimals !== 'auto' &&
    data.rows.some((row) =>
      row.values.some((n) => n !== null && n !== 0 && Number(n.toFixed(Number(s.style.decimals))) === 0),
    )
  )
    s.notes.push('小数位不足以区分零值的标签，按有效数字显示。')
  let skipped = 0
  for (const hit of s.hits) {
    const { x, y, row, series } = hit
    const value = data.rows[row].values[series]!
    const label = dataLabel(value, data.y.percent, s.style.decimals)
    const w = s.measure(label, f) + 8
    const sign = value < 0 ? -1 : 1
    const moves =
      data.kind === 'bars'
        ? [
            [sign * (w / 2 + 7), 0],
            [0, -h * 0.95],
            [0, h * 0.95],
          ]
        : [
            [0, -sign * h * 0.95],
            [0, sign * h * 0.95],
            [w / 2 + 10, 0],
            [-w / 2 - 10, 0],
          ]
    let done = false
    for (const [dx, dy] of moves) {
      const xx = x + dx,
        yy = y + dy
      if (
        xx - w / 2 < area.left ||
        xx + w / 2 > area.left + area.w ||
        yy - h / 2 < area.top ||
        yy + h / 2 > area.top + area.h
      )
        continue
      if (placed.some((p) => Math.abs(p.x - xx) < (p.w + w) / 2 && Math.abs(p.y - yy) < h)) continue
      if (
        s.hits.some((m) => {
          if (!m.box) return Math.abs(m.x - xx) < w / 2 + 6 && Math.abs(m.y - yy) < h / 2 + 6
          const [l, t, bw, bh] = m.box
          return xx + w / 2 > l && xx - w / 2 < l + bw && yy + h / 2 > t && yy - h / 2 < t + bh
        })
      )
        continue
      placed.push({ x: xx, y: yy, w, h })
      s.label(label, xx, yy, 'middle', f)
      done = true
      break
    }
    if (!done) skipped++
  }
  if (skipped) s.notes.push(skipped + ' 个数值标签空间不足或有重叠，点位仍然保留。')
}
function drawErrors(s: Surface, data: Data, horizontal: boolean, coordinate: (n: number) => number) {
  if (!data.errorNote) return
  for (const hit of s.hits) {
    const interval = data.rows[hit.row].spread[hit.series]
    if (!interval) continue
    const a = coordinate(interval.low),
      b = coordinate(interval.high)
    const center = horizontal ? hit.y : hit.x
    const cap = hit.box ? Math.min(12, Math.max(4, hit.box[horizontal ? 3 : 2] * 0.38)) : 10
    const whisker = (x1: number, y1: number, x2: number, y2: number, color: string, w: number) => {
      if (horizontal) s.line(y1, x1, y2, x2, color, w)
      else s.line(x1, y1, x2, y2, color, w)
    }
    for (const [color, weight] of [
      ['#FFFFFF', 4.5],
      [s.black || hit.box ? '#151515' : s.color(hit.series), 2.3],
    ] as const) {
      if (a !== b) whisker(center, a, center, b, color, weight)
      whisker(center - cap, a, center + cap, a, color, weight)
      if (a !== b) whisker(center - cap, b, center + cap, b, color, weight)
    }
  }
}
function missing(s: Surface, x: number, y: number) {
  s.line(x - 3.7, y - 3.7, x + 3.7, y + 3.7, rule, 1.9)
  s.line(x - 3.7, y + 3.7, x + 3.7, y - 3.7, rule, 1.9)
}

function horizontal(s: Surface, data: Data, values: number[], top: number) {
  const { rows, series } = data
  const lh = s.small * 1.29
  const cap = s.w * 0.35
  const byRow = s.style.categoryLabels === 'rows'
  const groups = rows.map((entry) => {
    const text = byRow ? String(entry.row + 1) : entry.label
    if (text.length > 400) throw Error('类别名过长，请改用原表行号。')
    const lines = s.wrap(text, cap, s.small)
    const h = Math.max(lines.length * lh + 13, series.length * 22 + 18)
    return { h, lines }
  })
  const total = groups.reduce((n, g) => n + g.h, 0)
  const h = Math.max(total, Math.min(500, s.w * 0.47))
  const extra = (h - total) / rows.length
  const dimension = s.wrap(byRow ? '原表行号' : axisTitle(data.x), h)
  const cat = Math.max(...groups.flatMap((g) => g.lines.map((t) => s.measure(t, s.small))))
  const baseLeft = s.margin + dimension.length * s.fs * 1.25 + cat + 24
  const { axis, edge: left, room: w } = numbers(s, values, data.y.percent, true, baseLeft, true)
  const a = { left, w, top, h }
  axisX(s, a, axis)
  verticalLabel(s, a, dimension)
  frame(s, a)
  let y = top
  const minHeight = Math.min(...groups.map((g) => g.h + extra))
  const { size, at } = barSize(minHeight, series.length)
  for (const [i, g] of groups.entries()) {
    const center = y + (g.h + extra) / 2
    for (const [j, line] of g.lines.entries())
      s.label(line, left - 15, center + (j + 0.5 - g.lines.length / 2) * lh, 'end', s.small)
    s.line(left - 7, center, left, center, rule, 1.5)
    for (const [j, n] of rows[i].values.entries()) {
      if (n !== null)
        addBar(
          s,
          false,
          left + w * axis.fraction(n),
          center + at(j),
          left + w * axis.fraction(0),
          size,
          i,
          j,
        )
      else missing(s, left + w + 12, center + at(j))
    }
    y += g.h + extra
  }
  drawErrors(s, data, true, (n) => left + w * axis.fraction(n))
  annotations(s, a, data)
  return { end: xCaption(s, a, 1, axisTitle(data.y)), mapping: false }
}

function vertical(s: Surface, data: Data, values: number[], top: number) {
  const { rows, series, kind } = data
  const h = Math.max(382, s.w * 0.51)
  const ylabel = s.wrap(axisTitle(data.y), h)
  const v = scale(
    values,
    data.y.percent,
    kind === 'columns' || s.style.zero,
    s.style.minimum,
    s.style.maximum,
    5,
  )
  let left = s.margin + ylabel.length * s.fs * 1.25 + widest(s, v) + 22
  let w = s.w - left - s.margin
  let u: Axis | undefined, category: CategoryTicks | undefined
  if (kind === 'scatter') {
    const numeric = numbers(
      s,
      rows.map((r) => r.x),
      data.x.percent,
      s.style.zero,
      left,
    )
    left = numeric.edge
    w = numeric.room
    u = numeric.axis
  } else category = categories(s, data, w)
  if (w < 260) throw Error('纵轴刻度或标题过长。请精简标题或选择更宽的图幅。')
  const a = { left, w, top, h }
  const slot = w / rows.length
  const xpos = (index: number) => (u ? left + w * u.fraction(rows[index].x) : left + (index + 0.5) * slot)
  const ypos = (value: number) => top + (1 - v.fraction(value)) * h
  if (u) axisX(s, a, u)
  else if (category)
    for (const label of category.show) {
      const x = xpos(label.at)
      s.line(x, top + h, x, top + h + 8, rule, 1.65)
      for (const [j, text] of label.lines.entries())
        s.label(text, x, top + h + 14 + (j + 0.5) * s.small * 1.27, label.anchor, s.small)
    }
  axisY(s, a, v, ylabel)
  frame(s, a)
  const bars = kind === 'columns' ? barSize(slot, series.length) : undefined
  const stride = Math.max(1, Math.ceil(rows.length / (w / 19)))
  const markers: { pos: Pos; series: number; single: boolean }[] = []
  for (let group = 0; group < series.length; group++) {
    let chain: Pos[] = []
    function flush() {
      if (kind === 'line') {
        s.path(chain, group)
        for (const [i, pos] of chain.entries())
          if (chain.length === 1 || (s.style.markers && (i % stride === 0 || i === chain.length - 1)))
            markers.push({ pos, series: group, single: chain.length === 1 })
      }
      chain = []
    }
    for (const [i, entry] of rows.entries()) {
      const value = entry.values[group]
      if (value === null) {
        if (bars) missing(s, xpos(i) + bars.at(group), top - 10)
        flush()
        continue
      }
      const x = xpos(i),
        y = ypos(value)
      if (bars) addBar(s, true, x + bars.at(group), y, ypos(0), bars.size, i, group)
      else {
        const pos = { x, y, row: i }
        s.hits.push({ ...pos, series: group })
        if (kind === 'scatter') markers.push({ pos, series: group, single: false })
        else chain.push(pos)
      }
    }
    flush()
  }
  drawErrors(s, data, false, ypos)
  for (const marker of markers) {
    const {
      pos: { x, y },
      series: id,
      single,
    } = marker
    s.marker(
      x,
      y,
      id,
      kind === 'scatter' && markers.length > 330 ? 4.1 : 6.3,
      (kind === 'scatter' && id === 0) || single,
    )
  }
  if (kind === 'line' && stride > 1 && s.style.markers)
    s.notes.push('折线标记按间隔显示，折线仍经过所有有效数据点。')
  annotations(s, a, data)
  return {
    end: xCaption(s, a, category?.depth ?? 1, category?.indexed ? '原表行号' : axisTitle(data.x)),
    mapping: category?.mapping,
  }
}

export function draw(data: Data, style: Presentation) {
  const s = new Surface(style)
  if (style.legend === 'off' && data.series.length > 1) throw Error('多系列需要图例，请选择上方或下方。')
  if (data.kind === 'columns' || data.kind === 'bars') s.patterns(data.series.length)
  const title = style.title.trim()
  let top = paragraph(s, title, s.margin, true)
  if (style.legend === 'top') top = legend(s, data, top)
  top += s.fs * 0.75
  const values = data.rows.flatMap((r) => r.values.filter((v): v is number => v !== null))
  for (const row of data.rows) for (const error of row.spread) if (error) values.push(error.low, error.high)
  const chart = data.kind === 'bars' ? horizontal(s, data, values, top) : vertical(s, data, values, top)
  let end = chart.end
  if (style.legend === 'bottom') end = legend(s, data, end + 8)
  if (chart.mapping) end = mappings(s, data, end + 7)
  if ((data.kind === 'columns' || data.kind === 'bars') && data.rows.some((r) => r.values.includes(null))) {
    const note = (data.kind === 'columns' ? '图上方' : '图右侧') + '的 × 表示缺测，未按零值处理。'
    end = paragraph(s, note, end + s.fs * 0.4)
    s.notes.push(note)
  }
  if ((data.kind === 'columns' || data.kind === 'bars') && data.rows.some((r) => r.values.includes(0))) {
    end = paragraph(s, '零轴上的空心圆表示数值为 0。', end + s.fs * 0.2)
  }
  if (data.errorNote) end = paragraph(s, data.errorNote, end + s.fs * 0.38)
  if (style.caption.trim()) end = paragraph(s, style.caption, end + s.fs * 0.38)
  if (style.origin) end = paragraph(s, '数据来源　' + data.origin, end + s.fs * 0.2)
  const description =
    labels[data.kind] + '，' + data.series.length + ' 个系列，' + s.hits.length + ' 个有效数值。'
  return s.finish(end + s.margin * 0.72, title || labels[data.kind], description)
}

export function nearest(hits: Hit[], x: number, y: number, tolerance: number) {
  let best: Hit | undefined,
    distance = tolerance
  for (const hit of hits) {
    if (hit.box) {
      const [l, t, w, h] = hit.box
      if (x >= l && x <= l + w && y >= t && y <= t + h) return hit
    }
    const delta = Math.hypot(hit.x - x, hit.y - y)
    if (delta < distance) {
      best = hit
      distance = delta
    }
  }
  return best
}
