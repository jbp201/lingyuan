import { selectSeries } from '../from-work'
import type { Plot, SheetItem } from './model'
import { columnOf } from './sources'

export interface ChangeSet {
  summary: string
  changes: { where: string; before?: string; after?: string }[]
  keep?: Plot
}

/** Compare what the presenter planned to show, never unrelated hidden columns.
 * Rows are positional after the same total filter; a row label is not assumed unique. */
export function compareRange(before: SheetItem, after: SheetItem, plot: Plot): ChangeSet {
  const left = before.spec,
    right = after.spec
  if (before.problem || !before.grid.header.length)
    return { summary: '旧草稿不存单元格内容。请从当前工作簿重新选择展示列并核对讲稿。', changes: [] }
  if (
    left.work !== right.work ||
    before.created !== after.created ||
    left.sheet !== right.sheet ||
    before.sheetName !== after.sheetName ||
    left.area !== right.area ||
    left.firstHeader !== right.firstHeader
  )
    return { summary: '原件、工作表、区域或列名选项已改变。请按当前材料重新确认展示列。', changes: [] }
  if (
    before.grid.header.length !== after.grid.header.length ||
    before.grid.header.some((value, i) => value !== after.grid.header[i])
  )
    return { summary: '列名或列数已改变，未沿用旧列号。请核对类别和展示列。', changes: [] }
  const { category, columns, omitTotals } = plot
  const previous = selectSeries(before.grid, category, columns, omitTotals).chart
  const latest = selectSeries(after.grid, category, columns, omitTotals).chart
  const changes: ChangeSet['changes'] = []
  const selected = [category, ...columns]
  let total = 0
  for (let n = 0; n < Math.max(previous.rows.length, latest.rows.length); n++) {
    for (let i = 0; i < selected.length; i++) {
      const a = previous.rows[n]?.[i],
        b = latest.rows[n]?.[i]
      if (a === b) continue
      total++
      if (changes.length < 8)
        changes.push({
          where: `第 ${n + 1} 条 · ${columnOf(after, selected[i])} 列`,
          before: a,
          after: b,
        })
    }
  }
  const status = total
    ? `原展示列有 ${total} 处变化。请检查原来的标题、数据口径和讲稿。`
    : '原展示列同位置的值未见变化。'
  return {
    summary: `已沿用原列选择。${status}`,
    changes,
    keep: plot,
  }
}
