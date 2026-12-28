import { gridText, printNumber, type ChartData } from './data'
const get = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS('*', name))
const first = (root: Document | Element, name: string) => get(root, name)[0]
function points(root?: Element) {
  if (!root) return []
  const labels: string[] = []
  for (const node of get(root, 'pt')) {
    const at = Number(node.getAttribute('idx'))
    if (Number.isInteger(at) && at >= 0 && at < 1500) labels[at] = first(node, 'v')?.textContent || ''
  }
  return labels
}
export function chartGrid(
  chart: Document,
  category: string,
): { layout: ChartData['kind']; body: string } | undefined {
  const plot = first(chart, 'lineChart') || first(chart, 'barChart')
  if (!plot) return
  const layout =
    plot.localName === 'lineChart'
      ? 'line'
      : first(plot, 'barDir')?.getAttribute('val') === 'bar'
        ? 'bars'
        : 'columns'
  const fields = get(plot, 'ser')
  if (!fields.length || fields.length > 4) return
  const index = points(first(fields[0], 'cat'))
  if (!index.length) return
  const header = [category || '类别'],
    rows = Array.from({ length: index.length }, (_, i) => [index[i] || ''])
  const axis = first(chart, 'valAx')
  const format = axis ? first(axis, 'numFmt')?.getAttribute('formatCode') : ''
  for (const [i, field] of fields.entries()) {
    const info = first(field, 'tx')
    const label = info ? first(info, 'v')?.textContent : ''
    header.push(label || '数值 ' + (i + 1))
    const values = first(field, 'val')
    const data = points(values)
    if (data.length !== rows.length) return
    const percent =
      !!format?.includes('%') || !!(values && first(values, 'formatCode')?.textContent?.includes('%'))
    for (const [at, row] of rows.entries()) {
      const raw = data[at]
      row.push(
        raw?.trim() && Number.isFinite(Number(raw)) ? (percent ? printNumber(Number(raw), true) : raw) : '',
      )
    }
  }
  return { layout, body: gridText({ header, rows }) }
}
