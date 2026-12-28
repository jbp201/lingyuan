import { useMemo, useState } from 'react'
import { ChevronRight, Search, Plus, BookOpen } from 'lucide-react'
import {
  decisions,
  decisionCount,
  extractionCount,
  fieldOrder,
  fields,
  haveClaim,
  statuses,
  studyRef,
  type Decision,
  type Review,
} from './model'

interface Props {
  review: Review
  edit: (id: string) => void
  add: () => void
}
export function Matrix({ review, edit, add }: Props) {
  const [active, choose] = useState<Decision | 'all' | 'gaps'>('all')
  const [query, search] = useState('')
  const [theme, filter] = useState('')
  const themes = [...new Set(review.rows.map((r) => r.theme.trim()).filter(Boolean))]
  const display = useMemo(
    () =>
      review.rows.filter((row) => {
        if (active === 'gaps') {
          if (row.status !== 'include') return false
          const complete = fieldOrder.every((field) =>
            row.evidence.some((item) => item.field === field && item.checked && haveClaim(row, item)),
          )
          if (complete && (!row.source || row.metadataChecked)) return false
        } else if (active !== 'all' && row.status !== active) return false
        if (theme && row.theme.trim() !== theme) return false
        const search = [
          row.label,
          row.citation,
          row.theme,
          row.studyGroup,
          studyRef(row),
          row.source?.doi,
          ...Object.values(row.values),
        ].join(' ')
        return search.toLowerCase().includes(query.trim().toLowerCase())
      }),
    [review, active, query, theme],
  )
  const selected = decisionCount(review, 'include')
  return (
    <div className="lyr-matrix">
      <div className="lyr-topic-line">
        <span>{review.question || '可在「范围与标准」中记录研究问题。'}</span>
        <strong>
          纳入 {selected} / {review.rows.length} 条
        </strong>
      </div>
      <div className="lyr-filters">
        <div className="categories">
          <button data-active={active === 'all'} onClick={() => choose('all')}>
            全部
          </button>
          {statuses.map((k) => (
            <button data-active={active === k} onClick={() => choose(k)} key={k}>
              {decisions[k]} {decisionCount(review, k)}
            </button>
          ))}
          <button data-active={active === 'gaps'} onClick={() => choose('gaps')}>
            待补证据
          </button>
        </div>
        <div className="row">
          {!!themes.length && (
            <select
              aria-label="筛选主题"
              value={theme}
              onChange={(e) => filter(e.target.value)}
              className="input"
            >
              <option value="">全部主题</option>
              {themes.map((group) => (
                <option key={group}>{group}</option>
              ))}
            </select>
          )}
          <label className="search-box">
            <Search size={15} />
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="搜索记录、字段或 DOI"
            />
          </label>
        </div>
      </div>
      {display.length ? (
        <div className="lyr-sheet">
          <table>
            <thead>
              <tr>
                <th>题录与资料</th>
                <th>筛选与主题</th>
                {fieldOrder.map((key) => (
                  <th key={key}>{fields[key]}</th>
                ))}
                <th>证据</th>
              </tr>
            </thead>
            <tbody>
              {display.map((row) => (
                <tr key={row.id} onClick={() => edit(row.id)}>
                  <td>
                    <button className="lyr-label" onClick={() => edit(row.id)}>
                      <strong>{row.label}</strong>
                      <small>{studyRef(row) || '待核对题录'}</small>
                      {row.source?.flag && <span className="lyr-risk">存在更正或撤稿标记</span>}
                    </button>
                  </td>
                  <td>
                    <span className="lyr-status" data-status={row.status}>
                      {decisions[row.status]}
                    </span>
                    {row.theme && <span className="lyr-caption">{row.theme}</span>}
                  </td>
                  {fieldOrder.map((field) => (
                    <td key={field} data-field="">
                      <span className={row.values[field] ? 'lyr-cell' : 'lyr-blank'}>
                        {row.values[field] || '待提取'}
                      </span>
                    </td>
                  ))}
                  <td>
                    <div className="row spread">
                      <span className="lyr-caption">
                        {extractionCount(row)} / 5 字段　{row.evidence.length} 条摘录
                      </span>
                      <ChevronRight size={15} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="lyr-empty">
          <BookOpen size={25} />
          <p>
            {review.rows.length
              ? '当前筛选没有匹配记录。'
              : '从题录、论文或本机资料开始，点击每条记录，逐项提取并关联原文。'}
          </p>
          {!review.rows.length && (
            <button className="btn primary" onClick={add}>
              <Plus size={16} />
              添加研究材料
            </button>
          )}
        </div>
      )}
      <p className="lyr-caption">
        一行对应一份资料。多篇报告可能来自同一研究。请自行判断是否重复，点击记录填写字段。
      </p>
    </div>
  )
}
