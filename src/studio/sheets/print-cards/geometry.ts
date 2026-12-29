import {
  fixed,
  maxCards,
  maxPages,
  titles,
  type Geometry,
  type Layout,
  type Person,
  type Plan,
  type Template,
} from './model'

type Preset = { w: number; h: number; x: number; y: number; gx: number; gy: number }
const defaults: Record<Template, Preset> = {
  tent: { w: 180, h: 65, x: 15, y: 15.5, gx: 0, gy: 6 },
  badge: { w: 90, h: 60, x: 12, y: 19.5, gx: 6, gy: 6 },
  portrait: { w: 60, h: 90, x: 12, y: 10.5, gx: 3, gy: 3 },
  stub: { w: 90, h: 50, x: 12, y: 13.5, gx: 6, gy: 5 },
  label: { w: 63.5, h: 38.1, x: 7.25, y: 15.15, gx: 2.5, gy: 0 },
}
export function preset(template: Template): Layout {
  const { w, h, x, y, gx, gy } = defaults[template]
  return {
    template,
    landscape: false,
    width: w,
    height: h,
    left: x,
    right: x,
    top: y,
    bottom: y,
    gapX: gx,
    gapY: gy,
    skip: 0,
    copies: 1,
  }
}
export function sizeText(layout: Layout) {
  return fixed(layout.width) + ' × ' + fixed(layout.height) + ' mm'
}

/** Dimensions are millimetres. The first origin is exact, with any
 * fractional remainder left at the trailing edges of the sheet. */
export function compute(p: Layout): Geometry {
  const width = p.landscape ? 297 : 210,
    height = p.landscape ? 210 : 297
  const { width: w, height: panel, left, right, top, bottom, gapX, gapY, template } = p
  if ([w, panel, left, right, top, bottom, gapX, gapY].some((n) => !Number.isFinite(n) || n < 0 || n > 297))
    throw Error('请用毫米填写有效的尺寸、页边距和间距。')
  const loW = template === 'tent' ? 65 : template === 'stub' ? 52 : 30
  const loH = template === 'tent' ? 28 : template === 'stub' ? 32 : 15
  if (w < loW || panel < loH) throw Error(titles[template] + '单面至少需要 ' + loW + ' × ' + loH + ' mm。')
  const flat = template === 'tent' ? panel * 2 : panel
  const columns = Math.floor((width - left - right + gapX + 1e-7) / (w + gapX))
  const rows = Math.floor((height - top - bottom + gapY + 1e-7) / (flat + gapY))
  if (columns < 1 || rows < 1) {
    const label = template === 'tent' ? '桌牌展开后需要双倍面高。' : ''
    throw Error('当前纸面放不下一张。' + label + '请缩小卡片或边距，或改用另一种纸张方向。')
  }
  const capacity = columns * rows
  const across = columns * w + (columns - 1) * gapX,
    down = rows * flat + (rows - 1) * gapY
  return {
    width,
    height,
    panel,
    flat,
    columns,
    rows,
    capacity,
    across,
    down,
    right: width - left - across,
    bottom: height - top - down,
  }
}

export function centered(layout: Layout): Layout {
  const g = compute(layout)
  const half = (space: number) => Math.max(0, Math.floor(space * 500 + 1e-7) / 1000)
  const x = half(g.width - g.across),
    y = half(g.height - g.down)
  return { ...layout, left: x, right: x, top: y, bottom: y }
}

export function firstSheet(paper: Layout): Geometry {
  const g = compute(paper)
  if (!Number.isInteger(paper.skip) || paper.skip < 0 || paper.skip >= g.capacity)
    throw Error('首张纸的起印格请填写 1 到 ' + g.capacity + ' 之间的整数。')
  return g
}
export function slotAt(position: number, paper: Layout, g: Geometry) {
  const col = position % g.columns,
    row = Math.floor(position / g.columns)
  return {
    position,
    col,
    row,
    x: paper.left + col * (paper.width + paper.gapX),
    y: paper.top + row * (g.flat + paper.gapY),
  }
}

export function arrange(paper: Layout, people: Person[]): Plan {
  const geometry = firstSheet(paper)
  const { capacity } = geometry
  if (!Number.isInteger(paper.copies) || paper.copies < 1 || paper.copies > 20)
    throw Error('每行份数请填写 1 到 20 之间的整数。')
  if (!people.length) throw Error('请勾选要印的行。')
  const mistaken = people.find((p) => p.issues.length)
  if (mistaken) throw Error('第 ' + (mistaken.row + 1) + ' 行 · ' + mistaken.issues[0])
  const count = people.length * paper.copies
  const total = Math.ceil((paper.skip + count) / capacity)
  if (total > maxPages || count > maxCards)
    throw Error('一次最多排 ' + maxPages + ' 页、' + maxCards + ' 张。请减少份数或分批选择。')
  const pages: Plan['pages'] = Array.from({ length: total }, () => [])
  let serial = paper.skip
  for (const person of people)
    for (let copy = 0; copy < paper.copies; copy++) {
      const page = Math.floor(serial / capacity)
      const position = serial % capacity
      pages[page].push({ page, ...slotAt(position, paper, geometry), person, copy })
      serial++
    }
  return { paper, geometry, pages, count, people: people.length }
}
