import { useState } from 'react'
import { Columns3 } from 'lucide-react'
import { columnName } from '../../studio/sheets/delimited'

export function ColumnPick({
  fields,
  selected,
  change,
  disabled,
}: {
  fields: string[]
  selected?: number[]
  change: (selected?: number[]) => void
  disabled: boolean
}) {
  const [query, find] = useState('')
  const [count, more] = useState(70)
  const filter = query.trim().normalize('NFKC').toLowerCase()
  const all = fields.map((_, i) => i)
  const visible = filter
    ? all.filter((i) => (columnName(i) + ' ' + fields[i]).normalize('NFKC').toLowerCase().includes(filter))
    : all
  const on = new Set(selected ?? all)
  const current = visible.length > 0 && visible.every((i) => on.has(i))
  function toggle(columns: number[], include: boolean) {
    const updated = new Set(on)
    for (const i of columns) {
      if (include) updated.add(i)
      else updated.delete(i)
    }
    change(updated.size === all.length ? undefined : all.filter((v) => updated.has(v)))
  }
  return (
    <details className="ly-quote-columns">
      <summary>
        <Columns3 size={15} />
        <strong>选取列</strong>
        <span>
          {on.size === all.length
            ? '全部 ' + all.length + ' 列'
            : '已选 ' + on.size + ' / ' + all.length + ' 列'}
        </span>
      </summary>
      <div className="ly-quote-actions">
        {fields.length > 7 && (
          <input
            type="search"
            disabled={disabled}
            aria-label="筛选工作表列"
            placeholder="表头或列字母"
            value={query}
            onChange={(e) => {
              find(e.target.value)
              more(70)
            }}
          />
        )}
        <button
          type="button"
          className="text-btn"
          disabled={disabled || !visible.length}
          onClick={() => toggle(visible, !current)}
        >
          {current ? (filter ? '取消匹配列' : '取消全选') : filter ? '选择匹配列' : '全选'}
        </button>
        {!!filter && (
          <button type="button" className="text-btn" disabled={disabled} onClick={() => change([])}>
            清空全部
          </button>
        )}
      </div>
      <div className="ly-quote-field-list" role="group" aria-label="包含在引用中的列">
        {visible.slice(0, count).map((i) => (
          <label key={i}>
            <input
              type="checkbox"
              aria-label={columnName(i) + ' 列 ' + fields[i]}
              checked={on.has(i)}
              disabled={disabled}
              onChange={(e) => toggle([i], e.target.checked)}
            />
            <b>{columnName(i)}</b>
            <span title={fields[i]}>{fields[i] || '首行空白'}</span>
          </label>
        ))}
        {!visible.length && <small>没有匹配的列</small>}
        {visible.length > count && (
          <button className="text-btn" type="button" onClick={() => more(count + 70)}>
            显示更多
          </button>
        )}
      </div>
      {!on.size && (
        <p className="footnote" role="status">
          请至少选择一列。
        </p>
      )}
      <p className="footnote">
        首行仅作选列参考。点「更新预览」后，以预览中的文字为准。公式原文可能含其他单元格的地址。
      </p>
    </details>
  )
}
