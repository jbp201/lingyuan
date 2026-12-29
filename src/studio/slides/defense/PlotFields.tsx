import { useMemo, useState } from 'react'
import { Button, Tabs } from '../../shared'
import { errorText } from '../../model'
import { selectSeries } from '../from-work'
import type { DataLayout, Grid } from '../data'
import { allColumns, columnOf, personalColumn, projectGrid } from './sources'
import type { Material, Plot } from './model'

export function gridResult(grid: Grid | undefined, plot: Plot | undefined) {
  if (!grid || !plot) return { error: '请先读取数据区域。' }
  try {
    return { value: projectGrid(grid, plot) }
  } catch (e) {
    return { error: errorText(e) }
  }
}
export function Numbers({ grid }: { grid: Grid }) {
  const [limit, more] = useState(6)
  return (
    <>
      <div className="lydf-grid-scroll" role="region" aria-label="展示数据预览" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {grid.header.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.slice(0, limit).map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {grid.rows.length > limit && <Button onClick={() => more(limit + 16)}>继续显示数据</Button>}
    </>
  )
}
export function PlotFields({
  item,
  plot,
  change,
}: {
  item: Material
  plot: Plot
  change: (plot: Plot) => void
}) {
  const { grid } = item
  const { layout, category, columns, omitTotals } = plot
  const series = useMemo(
    () => grid && selectSeries(grid, category, undefined, omitTotals),
    [grid, category, omitTotals],
  )
  const result = useMemo(() => gridResult(grid, plot), [grid, plot])
  if (!grid || !series) return null
  const table = layout === 'table'
  const available = table ? allColumns(grid, category) : series.numericColumns
  function revise(next: Partial<Plot>) {
    const draft = { ...plot, ...next }
    if (next.category !== undefined) {
      const options = selectSeries(grid!, draft.category, undefined, draft.omitTotals)
      draft.columns = columns.filter(
        (i) => i !== draft.category && (table || options.numericColumns.includes(i)),
      )
    } else if (!table && next.omitTotals !== undefined) {
      const options = selectSeries(grid!, category, undefined, draft.omitTotals)
      draft.columns = draft.columns.filter((i) => options.numericColumns.includes(i))
    }
    if (next.layout && next.layout !== 'table') {
      const keep = columns.filter((i) => series!.numericColumns.includes(i))
      draft.columns = keep.slice(0, 4)
    }
    change(draft)
  }
  return (
    <div className="lydf-stack">
      <Tabs<DataLayout>
        label="数据版式"
        value={layout}
        onChange={(layout) => revise({ layout })}
        options={[
          ['table', '表格'],
          ['columns', '柱状图'],
          ['bars', '条形图'],
          ['line', '折线图'],
        ]}
      />
      <label className="lyx-field">
        类别列
        <select value={category} onChange={(e) => revise({ category: +e.target.value })}>
          {grid.header.map((name, i) => (
            <option value={i} key={i}>
              {columnOf(item, i)} · {name || '无列名'}
            </option>
          ))}
        </select>
      </label>
      <label className="lyx-check">
        <input
          type="checkbox"
          checked={omitTotals}
          onChange={(e) => revise({ omitTotals: e.target.checked })}
        />
        跳过类别明确为合计、总计等的行
      </label>
      <details className="lyx-details" open>
        <summary>
          {table ? '展示列' : '数值系列'} · 已选 {columns.length} {table ? '列' : '/ 4'}
        </summary>
        <div className="lyx-wrap">
          {table && <Button onClick={() => revise({ columns: available })}>全选其余列</Button>}
          <Button disabled={!columns.length} onClick={() => revise({ columns: [] })}>
            清空选择
          </Button>
        </div>
        <div className="lydf-columns">
          {grid.header.map((name, i) => {
            if (i === category) return null
            const picked = columns.includes(i)
            const invalid = !available.includes(i)
            return (
              <label className="lyx-check" key={i}>
                <input
                  type="checkbox"
                  checked={picked}
                  disabled={!picked && (invalid || (!table && columns.length >= 4))}
                  onChange={() =>
                    revise({ columns: picked ? columns.filter((c) => c !== i) : [...columns, i] })
                  }
                />
                <span>
                  {columnOf(item, i)} · {name || '无列名'} {invalid ? '（缺值或非数字）' : ''}
                </span>
              </label>
            )
          })}
        </div>
        <small>类别列始终保留。其余列按勾选顺序展示，请逐列确认可以公开。</small>
      </details>
      {result.error && (
        <p className="lyx-error" role="alert">
          {result.error}
        </p>
      )}
      {result.value && (
        <>
          <small>
            将展示 {result.value.shown.rows.length} 条、{result.value.shown.header.length} 列 · 已跳过{' '}
            {result.value.omitted} 条合计行
          </small>
          {result.value.shown.header.some(personalColumn) && (
            <p className="lydf-warn">展示列含身份信息线索。请核对类别、数据和交付范围。</p>
          )}
          <Numbers grid={result.value.shown} />
        </>
      )}
      {item.source === 'workbook' && !!(item.errors || item.blanks) && (
        <p className="lydf-warn">
          {item.blanks ? `已跳过 ${item.blanks} 个空行。` : ''}
          {item.errors ? `范围内有 ${item.errors} 个公式错误，请核对展示列。` : ''}
        </p>
      )}
    </div>
  )
}
