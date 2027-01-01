import { useState } from 'react'
import { ChevronLeft, ChevronRight, MapPin } from 'lucide-react'
import { address } from '../../studio/sheets/delimited'
import { fieldName, short, type Side } from './table'
import { cell, keyValues, namedKey, describe, aspects, type Group, type Report } from './compare'

export type Jump = (side: Side, row: number, column: number) => void
const titles = { left: '旧表', right: '现表' }

function Paging({ total, page, set }: { total: number; page: number; set: (page: number) => void }) {
  if (total <= 10) return null
  return (
    <div className="ly-scmp-arrows">
      <button type="button" disabled={page < 1} aria-label="上一组明细" onClick={() => set(page - 1)}>
        <ChevronLeft size={16} />
      </button>
      {1 + page * 10}–{Math.min(total, page * 10 + 10)} / {total}
      <button
        type="button"
        disabled={(page + 1) * 10 >= total}
        aria-label="下一组明细"
        onClick={() => set(page + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
function visible(s: string) {
  if (!s) return '〔空白〕'
  if (/\p{Cf}/u.test(s))
    return s.replace(
      /\p{Cf}/gu,
      (value) => '〔U+' + value.codePointAt(0)!.toString(16).toUpperCase() + '〕',
    )
  return s.trim() !== s || /[\n\t\r]/.test(s) ? JSON.stringify(s) : s
}

function Conflict({ report, group, jump }: { report: Report; group: Group; jump: Jump }) {
  const [page, show] = useState(0)
  const { map } = report
  const rows = (['left', 'right'] as const).flatMap((side) => group[side].map((y) => ({ side, y })))
  return (
    <>
      <p className="ly-scmp-warning">
        {group.issue}。以下 {rows.length} 行暂不配对，不计入新增或缺少。
      </p>
      <div className="ly-scmp-issues">
        {rows.slice(page * 10, page * 10 + 10).map(({ side, y }) => {
          const values = keyValues(map, side, y)
          const x = map.keys[0][side].column
          const sample = map.values[0]?.[side]
          return (
            <button type="button" key={side + y} onClick={() => jump(side, y, x)}>
              <span>
                {titles[side]} · {address(y, x)}
              </span>
              <span>
                <bdi>{values.map(visible).join(' / ')}</bdi>
                {sample && (
                  <small>
                    {sample.name}　{short(visible(cell(map[side], y, sample.column).text), 72)}
                  </small>
                )}
              </span>
              <MapPin size={15} />
            </button>
          )
        })}
      </div>
      <Paging total={rows.length} page={page} set={show} />
    </>
  )
}

export function Difference({ report, group, jump }: { report: Report; group: Group; jump: Jump }) {
  const [page, set] = useState(0)
  const m = report.map
  const fields = group.status === 'changed' ? group.differences.map((i) => m.values[i]) : m.values
  const compareName = group.selected ? aspects[group.selected] : describe(report, group.status)
  const sameText =
    group.status === 'changed' &&
    fields.some((p) => {
      const a = cell(m.left, group.left[0], p.left.column),
        b = cell(m.right, group.right[0], p.right.column)
      return a.text === b.text && a.type !== b.type
    })
  function point(side: Side) {
    const y = group[side][0]
    if (y === undefined) return <strong>{titles[side]} · 无此编号</strong>
    const x = m.keys[0][side].column
    return (
      <button
        className="text-btn"
        type="button"
        onClick={() => jump(side, y, x)}
        title={'回到' + titles[side] + ' ' + m[side].name + ' · ' + address(y, x)}
      >
        <MapPin size={14} />
        {titles[side]} · 第 {y + 1} 行
      </button>
    )
  }
  function value(side: Side, i: number) {
    const y = group[side][0]
    const f = fields[i][side]
    if (y === undefined) return <div className="ly-scmp-absent">—</div>
    const ref = address(y, f.column)
    const v = cell(m[side], y, f.column)
    return (
      <button
        type="button"
        className="ly-scmp-cell"
        aria-label={'定位' + titles[side] + ' ' + ref}
        onClick={() => jump(side, y, f.column)}
      >
        <small>
          {f.name || fieldName(f)} · {ref}
          <MapPin size={12} />
        </small>
        <bdi>{visible(v.text)}</bdi>
        <small>{v.display ?? v.type}</small>
      </button>
    )
  }

  return (
    <section aria-label="编号明细" className="ly-scmp-difference">
      <div className="ly-scmp-identifier">
        <strong>
          {compareName}
          {group.differences.length ? ' · ' + group.differences.length + ' 项' : ''}
        </strong>
        <bdi>{namedKey(group.keys)}</bdi>
      </div>
      {group.zeros && <div className="ly-scmp-warning">另一侧有仅前导零不同的编号，已按原文分别列出。</div>}
      {sameText && (
        <div className="ly-scmp-warning">有内容看起来相同，但保存类型已改变。请核对下方的类型标注。</div>
      )}
      {group.issue ? (
        <Conflict report={report} group={group} jump={jump} />
      ) : (
        <>
          <div className="ly-scmp-row ly-scmp-locations">
            {point('left')}
            {point('right')}
          </div>
          {fields.slice(page * 10, page * 10 + 10).map((pair, i) => (
            <div key={pair.left.column} className="ly-scmp-row">
              {value('left', page * 10 + i)}
              {value('right', page * 10 + i)}
            </div>
          ))}
          <Paging total={fields.length} page={page} set={set} />
        </>
      )}
    </section>
  )
}
