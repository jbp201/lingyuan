import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, LocateFixed, Search } from 'lucide-react'
import { parsePages } from '../../../scan/ranges'
import { Button } from '../../shared'
import { rangeName, type Range } from '../ranges'
import { names, slots, type List, type Person, type Slot, type Spec } from './model'
import { rowLabel } from './source'

export function Bindings({
  spec,
  range,
  setRange,
  apply,
  change,
  selected,
  used,
  selection,
  showRows,
}: {
  spec: Spec
  range: string
  setRange: (s: string) => void
  apply: (range: string, header?: boolean) => void
  change: (spec: Spec) => void
  selected: Person[]
  used: Range
  selection?: Range
  showRows: () => void
}) {
  const { mapping, fields } = spec
  function select(slot: Slot, col: number) {
    change({ ...spec, mapping: { ...mapping, [slot]: col } })
  }
  return (
    <>
      <div className="lycard-between">
        <b>名单范围</b>
        <div className="lycard-links">
          {selection && <button onClick={() => apply(rangeName(selection))}>原选区</button>}
          <button onClick={() => apply(rangeName(used))}>有效区域</button>
        </div>
      </div>
      <div className="lycard-row">
        <input
          aria-label="名单范围"
          value={range}
          placeholder="A1:D24"
          maxLength={25}
          onChange={(e) => setRange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              apply(range)
            }
          }}
        />
        <Button tone="outline" onClick={() => apply(range)}>
          应用范围
        </Button>
      </div>
      <label className="lycard-check">
        <input type="checkbox" checked={spec.header} onChange={(e) => apply(range, e.target.checked)} />
        首行是列名
      </label>
      <div className="lycard-sub">印哪些内容</div>
      <p className="lycard-muted">请核对列名与主文字。其他列按需选用，默认不印。</p>
      {slots.map((slot) => (
        <label className="lycard-field" key={slot}>
          <span>
            {names[slot]}
            {slot === 'primary' ? '（必填）' : ''}
          </span>
          <select
            value={mapping[slot]}
            aria-label={names[slot] + '来源'}
            onChange={(e) => select(slot, Number(e.target.value))}
          >
            {slot === 'primary' ? (
              <option value={-1} disabled>
                请选择一列
              </option>
            ) : (
              <option value={-1}>不印</option>
            )}
            {fields.map((field) => (
              <option
                key={field.index}
                value={field.index}
                disabled={slots.some((key) => key !== slot && mapping[key] === field.index)}
              >
                {field.letter} · {field.title}
              </option>
            ))}
          </select>
        </label>
      ))}
      {mapping.code >= 0 && (
        <>
          <label className="lycard-field">
            <span>纯数字编号补足位数</span>
            <input
              type="number"
              min="0"
              max="32"
              step="1"
              inputMode="numeric"
              aria-label="编号补足位数"
              value={Number.isFinite(spec.digits) ? spec.digits : ''}
              onChange={(e) => change({ ...spec, digits: e.target.valueAsNumber })}
            />
          </label>
          <p className="lycard-muted">
            填 0
            保持原值。若原文件只靠显示格式补零，导入后位数可能已丢失。请确认长度后填写，较短的纯数字编号才会补零。
          </p>
        </>
      )}
      <div className="lycard-hint">只输出所选行的映射字段和自填标题。工作表、公式和未选列不写入 PDF。</div>
      {selected.length > 0 && (
        <section className="lycard-mini">
          <b>首条已选 · 第 {selected[0].row + 1} 行</b>
          <dl>
            {selected[0].fields.map((field) => (
              <div key={field.slot}>
                <dt>
                  {field.address} · {names[field.slot]}
                </dt>
                <dd>{field.display || field.error || '空白，不印'}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <Button tone="soft" onClick={showRows}>
        勾选要印的行
      </Button>
    </>
  )
}

type Filter = 'all' | 'selection' | 'check'
const batch = 32
export function Selection({
  list,
  picked,
  select,
  locate,
}: {
  list: List
  picked: Set<number>
  select: (ids: Set<number>) => void
  locate: (row: number, col: number) => void
}) {
  const [filter, change] = useState<Filter>('all')
  const [term, query] = useState('')
  const [page, move] = useState(0)
  const [lines, setLines] = useState('')
  const [problem, warning] = useState('')
  const needle = term.trim().toLowerCase()
  const view = useMemo(
    () =>
      list.items.filter((item) => {
        if ((filter === 'selection' && !picked.has(item.row)) || (filter === 'check' && !rowLabel(item)))
          return false
        return (
          !needle ||
          String(item.row + 1) === needle ||
          item.fields.some(
            (f) => f.display.toLowerCase().includes(needle) || f.address.toLowerCase() === needle,
          )
        )
      }),
    [list, filter, picked, needle],
  )
  const count = Math.ceil(view.length / batch)
  const current = Math.min(page, Math.max(0, count - 1))
  const eligible = view.filter((item) => !item.issues.length)
  const flagged = list.items.filter((item) => rowLabel(item)).length
  const present = new Set(view.map((r) => r.row))
  const away = [...picked].filter((r) => !present.has(r)).length
  function pickAll(add: boolean) {
    const next = new Set(picked)
    for (const item of eligible) {
      if (add) next.add(item.row)
      else next.delete(item.row)
    }
    select(next)
  }
  function enter() {
    const last = list.items.at(-1)?.row
    if (last === undefined) return
    const { pages, error } = parsePages(lines, last + 1, last + 1)
    if (error || !pages.length) {
      warning('请填写有效的原表行号，例如 2,4-6。')
      return
    }
    const available = new Map(list.items.map((item) => [item.row, item]))
    const bad = pages.find((n) => !available.has(n - 1) || available.get(n - 1)!.issues.length)
    if (bad !== undefined) {
      warning('原表第 ' + bad + ' 行不在可印范围内，请核对表头、空白或错误值。')
      return
    }
    warning('')
    select(new Set(pages.map((n) => n - 1)))
    query('')
    change('selection')
    move(0)
  }
  return (
    <>
      <div className="lycard-filter">
        <Search size={15} />
        <input
          type="search"
          aria-label="搜索名单"
          value={term}
          placeholder="行号、主文字、单位或编号"
          onChange={(e) => {
            query(e.target.value)
            move(0)
          }}
        />
      </div>
      <div className="lycard-switch" role="group" aria-label="名单筛选">
        {(
          [
            ['all', '全部 ' + list.items.length],
            ['selection', '已选 ' + picked.size],
            ['check', '待核 ' + flagged],
          ] as [Filter, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={filter === id}
            onClick={() => {
              change(id)
              move(0)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="lycard-links">
        <button disabled={!eligible.length} onClick={() => pickAll(true)}>
          全选当前可印 {eligible.length} 行
        </button>
        <button disabled={!view.length} onClick={() => pickAll(false)}>
          取消当前
        </button>
        <button disabled={!picked.size} onClick={() => select(new Set())}>
          清空全部
        </button>
      </div>
      <details className="lycard-range">
        <summary>直接填写原表行号</summary>
        <div className="lycard-row">
          <input
            aria-label="指定原表行号"
            placeholder="例如 2,4-6"
            value={lines}
            onChange={(e) => {
              setLines(e.target.value)
              warning('')
            }}
            maxLength={3500}
          />
          <Button tone="outline" onClick={enter}>
            仅选这些行
          </Button>
        </div>
        <p className="lycard-muted">按工作表行序印刷。会替换先前的勾选，相同行号只处理一次。</p>
        {problem && (
          <p className="lycard-alert" role="alert">
            {problem}
          </p>
        )}
      </details>
      {!!away && <p className="lycard-alert">还有 {away} 个已选行不在当前筛选结果中。</p>}
      <ul className="lycard-list">
        {view.slice(current * batch, current * batch + batch).map((item) => {
          const checked = picked.has(item.row)
          const note = rowLabel(item)
          return (
            <li key={item.row} data-picked={checked}>
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  aria-label={'选择原表第 ' + (item.row + 1) + ' 行'}
                  disabled={!!item.issues.length}
                  onChange={() => {
                    const next = new Set(picked)
                    if (checked) next.delete(item.row)
                    else next.add(item.row)
                    select(next)
                  }}
                />
                <span>
                  <b>第 {item.row + 1} 行</b>
                  <strong>{item.name || '主文字缺失'}</strong>
                  {item.fields.length > 1 && (
                    <small>
                      {item.fields
                        .slice(1)
                        .map((f) => f.display || '—')
                        .join(' · ')}
                    </small>
                  )}
                  {note && <em>{note}</em>}
                </span>
              </label>
              <details>
                <summary>核对来源</summary>
                {item.fields.map((f) => (
                  <div key={f.slot} className="lycard-cell">
                    <span>
                      <b>
                        {f.address} · {names[f.slot]}
                      </b>
                      {f.formula ? '（公式结果）' : ''}
                      <span>{f.error || f.display || '空白，不印'}</span>
                      {f.original && <small>补零前 {f.original}</small>}
                    </span>
                    <Button
                      icon={LocateFixed}
                      label={'返回原格 ' + f.address}
                      onClick={() => locate(item.row, f.column)}
                    />
                  </div>
                ))}
                {item.duplicates.length > 1 && (
                  <p>
                    同主文字行号　
                    {item.duplicates
                      .slice(0, 18)
                      .map((y) => y + 1)
                      .join('、')}
                    {item.duplicates.length > 18 ? '…' : ''}
                  </p>
                )}
                {item.codes.length > 1 && (
                  <p>
                    同编号行号　
                    {item.codes
                      .slice(0, 18)
                      .map((y) => y + 1)
                      .join('、')}
                    {item.codes.length > 18 ? '…' : ''}
                  </p>
                )}
              </details>
            </li>
          )
        })}
        {!view.length && <li className="lycard-muted">当前筛选下没有行。</li>}
      </ul>
      {count > 1 && (
        <div className="lycard-pager">
          <Button icon={ChevronLeft} label="上一批" onClick={() => move(current - 1)} disabled={!current} />
          <span>
            {current + 1} / {count}
          </span>
          <Button
            icon={ChevronRight}
            label="下一批"
            onClick={() => move(current + 1)}
            disabled={current + 1 >= count}
          />
        </div>
      )}
    </>
  )
}
