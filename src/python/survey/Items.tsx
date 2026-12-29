import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { columnName } from '../../studio/sheets/delimited'
import { gradeRange, validCounts } from './inspect'
import { itemLimit, type Survey } from './model'

export function Items({
  fields,
  rows,
  values: v,
  change,
}: {
  fields: string[]
  rows: string[][]
  values: Survey
  change: (patch: Partial<Survey>) => void
}) {
  const [query, search] = useState('')
  const [selectedOnly, filter] = useState(false)
  const counts = useMemo(() => validCounts(fields, rows, v), [fields, rows, v.low, v.high, v.markers])
  const selection = new Map(v.items.map((field, i) => [field, i + 1]))
  const reverse = new Set(v.reverse)
  const term = query.trim().toLocaleLowerCase()
  const choices = fields
    .map((field, index) => ({ field, index }))
    .filter(
      ({ field }) =>
        (!selectedOnly || selection.has(field)) && (!term || field.toLocaleLowerCase().includes(term)),
    )
  const matches = choices.filter(({ field }) => field !== v.id && !selection.has(field))
  function toggle(names: string[], checked: boolean) {
    const next = new Set(v.items)
    for (const name of names) {
      if (checked) next.add(name)
      else next.delete(name)
    }
    const items = fields.filter((field) => next.has(field))
    change({ items, reverse: items.filter((name) => reverse.has(name)) })
    if (!items.length) filter(false)
  }
  function flip(name: string, checked: boolean) {
    if (checked) reverse.add(name)
    else reverse.delete(name)
    change({ reverse: v.items.filter((item) => reverse.has(item)) })
  }
  return (
    <>
      <div className="lyq-range">
        <label className="field">
          <span>分值下限</span>
          <input
            aria-label="分值下限"
            type="number"
            step="1"
            min="-9999"
            max="9998"
            value={v.low}
            onChange={(e) => change({ low: e.target.value })}
          />
        </label>
        <label className="field">
          <span>分值上限</span>
          <input
            aria-label="分值上限"
            type="number"
            step="1"
            min="-9998"
            max="9999"
            value={v.high}
            onChange={(e) => change({ high: e.target.value })}
          />
        </label>
        <div className="lyq-presets" role="group" aria-label="常用分值范围">
          {[
            [1, 5],
            [1, 7],
            [0, 10],
          ].map(([min, max]) => (
            <button
              key={max}
              type="button"
              aria-pressed={v.low === String(min) && v.high === String(max)}
              onClick={() => change({ low: String(min), high: String(max) })}
            >
              {min}–{max}
            </button>
          ))}
        </div>
      </div>
      <small>
        选用 2 至 11 个连续整数等级。
        {gradeRange(v) && '反向分 = ' + (Number(v.low) + Number(v.high)) + ' − 原值。'}
      </small>
      <div className="lyq-between">
        <strong>选择题项 · 已选 {v.items.length} 题</strong>
        <span>反向 {v.reverse.length} 题</span>
      </div>
      {fields.length > 8 && (
        <label className="search-box lyq-filter">
          <Search size={15} />
          <input
            aria-label="查找题项"
            type="search"
            placeholder="按表头查找题项"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      )}
      <div className="lyq-actions">
        {term && !selectedOnly && (
          <button
            type="button"
            className="text-btn"
            disabled={!matches.length || matches.length + v.items.length > itemLimit}
            onClick={() =>
              toggle(
                matches.map(({ field }) => field),
                true,
              )
            }
          >
            选中匹配列
          </button>
        )}
        <button
          type="button"
          className="text-btn"
          aria-pressed={selectedOnly}
          disabled={!v.items.length}
          onClick={() => filter(!selectedOnly)}
        >
          {selectedOnly ? '显示全部' : '仅看已选'}
        </button>
        <button
          type="button"
          className="text-btn"
          disabled={!v.items.length}
          onClick={() => toggle(v.items, false)}
        >
          清空题组
        </button>
      </div>
      <div className="lyq-questions" role="group" aria-label="量表题项">
        {choices.map(({ field, index }) => {
          const active = selection.has(field)
          const identifier = field === v.id
          return (
            <div key={field} data-picked={active}>
              <label>
                <input
                  type="checkbox"
                  checked={active}
                  aria-label={'选入 ' + field}
                  disabled={identifier || (!active && v.items.length >= itemLimit)}
                  onChange={(e) => toggle([field], e.target.checked)}
                />
                <span>
                  <strong>{field}</strong>
                  <small>
                    {columnName(index)} 列
                    {identifier ? ' · 编号列' : active ? ' · Q' + selection.get(field) : ''}
                    {!identifier && counts && ' · ' + counts[index] + ' / ' + rows.length + ' 值有效'}
                  </small>
                </span>
              </label>
              <label data-flip={reverse.has(field)}>
                <input
                  type="checkbox"
                  aria-label={'反向 ' + field}
                  checked={reverse.has(field)}
                  disabled={!active}
                  onChange={(e) => flip(field, e.target.checked)}
                />
                反向
              </label>
            </div>
          )
        })}
        {!choices.length && <p>未找到相应题项，请调整搜索或筛选条件。</p>}
      </div>
      <small>
        一次选择 2 至 {itemLimit} 题。有效数按单列计算，整份答卷须所有选中题项均有效。请按题意选择反向题。
      </small>
    </>
  )
}
