import { PDFDocument } from 'pdf-lib'
import { Book } from '../../pdf-export/paper'
import type { View } from './Viewer'
import { digits } from './catalogue'
import { formatTime, type Plan } from './plan'
import type { Recipe } from './recipe'
import { pageCount, pageLimit, type Pages } from './pages'

const deep = '#173647',
  teal = '#136961',
  warm = '#924715',
  fog = '#596E7A'
const width = 841.89,
  height = 595.28
const clean = (s: string) => s.replace(/[\p{Cc}]/gu, ' ')
const maxRows = 5
function spread(plan: Plan, recipe: Recipe, selection: Pages) {
  const { from, to, phase, tips } = selection
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 1 ||
    to > plan.steps ||
    to < from ||
    pageCount(selection) > pageLimit
  )
    throw new Error('请重新选择图解步骤，单份最多 ' + pageLimit + ' 页。')
  const { notes } = recipe
  const selected = plan.chapters.slice(from - 1, to)
  const build = (reverse: boolean) =>
    (reverse ? [...selected].reverse() : selected).map((rows) => {
      const first = rows[0]
      const index = reverse ? plan.steps + 1 - first.step : first.step
      const frame = reverse ? plan.total - first.start : first.end
      const begin = reverse ? plan.total - first.end : first.start
      const qty = rows.reduce((n, r) => n + r.unit.pieces.length, 0)
      const bill = new Map<string, { code: string; name: string; count: number; color?: string }>()
      for (const row of rows) {
        for (const piece of row.unit.pieces) {
          const code = plan.inventory.byPiece.get(piece.part.id)!.code
          const group = bill.get(code) ?? {
            code,
            name: clean(piece.part.name),
            count: 0,
            color: piece.part.originalMaterial ? undefined : piece.part.color,
          }
          group.count++
          bill.set(code, group)
        }
      }
      const items = rows.slice(0, maxRows).map(({ unit, delta, direction }) => {
        const code = unit.code
        const v = delta.clone().multiplyScalar(reverse ? -1 : 1)
        const axis = reverse
          ? direction === '放射'
            ? '原路'
            : (direction[0] === '+' ? '-' : '+') + direction.slice(1)
          : direction
        const vector = ['X  ' + digits(v.x), 'Y  ' + digits(v.y), 'Z  ' + digits(v.z)].join('    ')
        const note = tips && !reverse ? clean(notes.guides.get(unit.id) ?? '') : ''
        return {
          code,
          name: clean(unit.part.name),
          label:
            unit.pieces.length + ' 件  ·  ' + axis + '  ·  ' + digits(delta.length()) + ' ' + notes.unit,
          vector,
          note,
        }
      })
      const moving = rows.length > 1 ? '同步移动 ' + rows.length + ' 个组件' : '移动 1 个组件'
      const code = String(index).padStart(2, '0')
      return {
        reverse,
        frame,
        items,
        bill: [...bill.values()].sort((a, b) => a.code.localeCompare(b.code)),
        rows: rows.slice(0, maxRows),
        eyebrow: clean(plan.inventory.scene.title) + '   /   部件图解',
        title: (reverse ? '复装 ' : '拆解 ') + code + '  /  ' + String(plan.steps).padStart(2, '0'),
        subtitle: rows.length === 1 ? items[0].name.replace(/^\d+\s*·\s*/, '') : moving,
        interval: formatTime(begin) + ' - ' + formatTime(frame) + '   ·   F ' + frame,
        header: moving + '  ·  共 ' + qty + ' 件',
        direction: '本步世界位移 (' + notes.unit + ')',
        relation: reverse
          ? '按拆解第 ' + first.step + ' 步的逆向回到原位'
          : '复装对应第 ' + (plan.steps + 1 - first.step) + ' 步',
        note:
          rows.length > maxRows
            ? '仅列前 ' + maxRows + ' 个组件，另 ' + (rows.length - maxRows) + ' 个请查工序表。'
            : '',
      }
    })
  return [...(phase === 'back' ? [] : build(false)), ...(phase === 'out' ? [] : build(true))]
}

export async function guide(
  plan: Plan,
  recipe: Recipe,
  selection: Pages,
  view: View,
  signal: AbortSignal,
  progress: (s: string) => Promise<void>,
) {
  const pages = spread(plan, recipe, selection)
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.setTitle(clean(plan.inventory.scene.title) + ' · 部件图解')
  pdf.setProducer('Lingyuan')
  pdf.setLanguage('zh-CN')
  const warnings = new Set<string>()
  const book = new Book(
    pdf,
    {
      check: () => signal.throwIfAborted(),
      warn: (message) => warnings.add(message),
      async step(phase, count, total) {
        if (count % 5 === 0) await progress(phase + ' ' + count + ' / ' + total)
      },
    },
    signal,
  )
  const legend = '图示为本步结束位置。引线指向组件外廓中心，虚线指向移动前的位置。'
  const caution = '依据可见模型绘制，实际用量、结构和操作顺序请自行复核。'
  const abridged = '长名称或提示已省略，完整内容请查工序表。'
  await book.init([
    legend,
    caution,
    abridged,
    '图解页本步料项数量另有个请查备料清单',
    ...pages.flatMap(({ items, rows, bill, ...info }) => [
      ...Object.values(info).map(String),
      ...items.flatMap((item) => Object.values(item)),
      ...bill.slice(0, 12).map((item) => item.name),
    ]),
  ])
  for (const [i, data] of pages.entries()) {
    await progress('绘制图解 ' + (i + 1) + ' / ' + pages.length)
    const bytes = await view.diagram(data.frame, data.rows, data.reverse)
    signal.throwIfAborted()
    const image = await book.image(bytes)
    const page = book.newPage(width, height)
    const hue = data.reverse ? teal : warm
    let clipped = false
    function fit(value: string, size: number, limit: number) {
      if (book.measure(value, size) <= limit) return value
      let used = book.measure('…', size),
        s = ''
      for (const c of value) {
        used += book.measure(c, size)
        if (used > limit) break
        s += c
      }
      clipped = true
      return s + '…'
    }
    function right(value: string, top: number, size: number, color: string) {
      page.text(value, width - 30 - book.measure(value, size), top, size, color)
    }
    page.rect(30, 27, 4, 46, hue)
    page.text(fit(data.eyebrow, 11, 548), 45, 26, 11, fog)
    page.text(data.title, 45, 44, 21, deep, true)
    page.text(fit(data.subtitle, 17, 325), 221, 48, 17, hue, true)
    right(data.interval, 30, 12, deep)
    right(data.relation, 52, 11, fog)
    page.line(30, 87, width - 30, 87, '#C6D5DB')
    page.image(image, 30, 105, 490, 405)
    page.text(legend, 30, 520, 9.5, fog)
    page.text(data.header, 544, 105, 14, deep, true)
    page.text(data.direction, 544, 131, 10.5, fog)
    const stride = 336 / data.items.length
    let below = 154
    for (const item of data.items) {
      const y = below
      below += 66
      page.line(544, y, width - 30, y, '#D4E1E4', 0.65)
      page.rect(544, y + 10, 43, 18, hue)
      page.text(item.code, 565.5 - book.measure(item.code, 10.5) / 2, y + 12, 10.5, '#FFFFFF', true)
      page.text(fit(item.name, 12, 213), 595, y + 11, 12, deep, true)
      page.text(fit(item.label, 10.5, 264), 544, y + 33, 10.5, deep)
      page.text(fit(item.vector, 9.5, 264), 544, y + 49, 9.5, fog)
      if (item.note) {
        let rest = Array.from(item.note)
        const lines = Math.max(0, Math.floor((stride - 66) / 15))
        for (let k = 0; k < lines && rest.length; k++) {
          let width = 0,
            n = 0
          while (n < rest.length && (width += book.measure(rest[n], 10.5)) <= 262) n++
          const line = k === lines - 1 ? fit(rest.join(''), 10.5, 262) : rest.slice(0, n).join('')
          page.text(line, 544, y + 66 + 15 * k, 10.5, deep)
          rest = rest.slice(n)
          below += 15
        }
        if (rest.length) clipped = true
      }
    }
    const show = Math.min(data.bill.length, Math.max(0, Math.floor((486 - below - 36) / 19)))
    if (show) {
      page.line(544, below + 6, width - 30, below + 6, '#D4E1E4', 0.75)
      page.text('本步料项', 544, below + 15, 11, deep, true)
      right('数量', below + 15, 10.5, fog)
      for (const [i, item] of data.bill.slice(0, show).entries()) {
        const y = below + 36 + 19 * i
        page.rect(544, y + 1, 8, 8, '#ffffff', '#94A9B0')
        page.text(item.code, 559, y, 10.5, teal, true)
        if (item.color) page.rect(599, y + 1, 8, 8, item.color, '#BBC8CC')
        page.text(fit(item.name, 10.5, 152), 614, y, 10.5, deep)
        right(String(item.count), y, 10.5, deep)
      }
    }
    const omitted = data.bill.length - show
    const missing = data.note || (omitted ? '另有 ' + omitted + ' 个料项，请查备料清单。' : '')
    if (missing) page.text(missing, 544, 497, 9.5, warm)
    if (clipped) page.text(abridged, 544, 519, 9.5, warm)
    page.line(30, 544, width - 30, 544, '#C6D5DB')
    page.text(caution, 30, 555, 9.5, fog)
    right('图解页  ' + (i + 1) + ' / ' + pages.length, 554, 10, deep)
    page.flush()
  }
  book.flush()
  await progress('整理 ' + pages.length + ' 页图解')
  const bytes = await pdf.save({ useObjectStreams: true, addDefaultPage: false })
  signal.throwIfAborted()
  return { bytes, warnings: [...warnings] }
}
