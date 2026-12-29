import type { Deck, Slide } from '../../model'
import { gridText, parseData, safeRowCount, type Grid } from '../../slides/data'
import { assertDeck, paginate } from '../../slides/paginate'
import { axisTitle, exact } from './data'
import { labels, type Data, type DataSource, type Presentation } from './model'

export function slideDraft(
  source: DataSource,
  data: Data,
  style: Presentation,
): { deck: Deck; title: string } | { reason: string } {
  const { kind, rows, series } = data
  if (data.errorNote) return { reason: '演示原生图表不能保留这里的误差线。请用 SVG 或 PNG 完整呈现。' }
  if (kind === 'scatter') return { reason: '现有演示不支持数值散点图，可用 SVG 或 PNG 保留坐标。' }
  if (series.length > 4) return { reason: '原生演示最多同时使用 4 个系列。' }
  if (rows.some((r) => r.values.includes(null)))
    return { reason: '存在缺口，原生演示无法在本页准确保留断点。请使用 SVG 或 PNG。' }
  const max = safeRowCount(kind, series.length)
  if (rows.length > max)
    return { reason: '原生演示单页建议不超过 ' + max + ' 个类别。请缩小范围，或用图片保留全图。' }
  const title = style.title.trim() || (series.length === 1 ? series[0].name + ' · ' : '') + labels[kind]
  const grid: Grid = {
    header: [axisTitle(data.x), ...series.map((s) => s.name)],
    rows: rows.map((r) => [r.label, ...r.values.map((v) => exact(v!, data.y.percent))]),
  }
  const names = series.map((s, i) => source.metrics[i].letter + ' 列 · ' + s.name)
  const origin = source.name + ' / ' + source.range
  const axis = axisTitle(data.y)
  const slide: Slide = {
    layout: kind,
    title,
    subtitle: axis,
    body: gridText(grid),
    notes: [
      '来源工作表与范围  ' + origin,
      names.join('\n'),
      '按制图时的工作簿计算值生成。未与原表绑定。演示中的坐标范围和样式由演示主题重新排版。',
      style.caption.trim(),
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
  try {
    const slides = paginate(slide, 'forest', grid)
    if (slides.length !== 1 || slides[0].layout !== kind)
      return { reason: '类别或系列文字超出演示单页范围。可缩短后再试。' }
    const chart = parseData(slides[0].body, kind).chart
    if (
      !chart ||
      chart.percent !== data.y.percent ||
      chart.labels.length !== rows.length ||
      chart.series.length !== series.length ||
      chart.labels.some((label, i) => label !== rows[i].label) ||
      chart.series.some(
        (s, j) =>
          s.name !== series[j].name ||
          s.values.some((v, i) => {
            const plotted = v * (data.y.percent ? 100 : 1)
            return Number(plotted.toPrecision(14)) !== Number(rows[i].values[j]!.toPrecision(14))
          }),
      )
    )
      return { reason: '演示数值回读不一致，已阻止生成。请使用矢量图。' }
    const deck: Deck = { kind: 'slides', theme: 'forest', active: 0, slides }
    assertDeck(deck)
    return { deck, title }
  } catch {
    return { reason: '当前内容不能完整放入单页原生图表。请缩短标签或减少数据。' }
  }
}
