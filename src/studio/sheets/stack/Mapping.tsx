import { useRef, useState } from 'react'
import { Button } from '../../shared'
import { columnName, maxCols } from '../delimited'
import { alignPeers, fieldProblem, setRule, type Column, type Layout, type Plan } from './plan'
import { short, type Input, type Mapping } from './model'

const pageSize = 12
interface Props {
  plan: Plan
  change: (items: Input[]) => void
  trace: boolean
  setTrace: (offer: boolean) => void
  marked: ReadonlySet<string>
  setText: (items: Set<string>) => void
}
export default function MappingPane({ plan, change, trace, setTrace, marked, setText }: Props) {
  const { sheets, fields } = plan
  const first =
    sheets.find((s) => s.issues || !s.targets.length) ??
    sheets.find((s) => s.extra.length || s.missing.length) ??
    sheets[0]
  const [selected, show] = useState(first.input.src.id)
  const active = sheets.find((s) => s.input.src.id === selected) ?? first
  const [page, move] = useState(0)
  const [filter, find] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const distinct = fields.map((f) => f.name)
  const issues = sheets.reduce((n, s) => n + s.issues, 0)
  const query = filter.trim().toLowerCase()
  const displayed = active.columns.filter(
    (c) => !query || [columnName(c.x), c.name, c.label].join(' ').toLowerCase().includes(query),
  )
  const last = Math.max(0, Math.ceil(displayed.length / pageSize) - 1)
  const current = Math.min(page, last),
    start = current * pageSize
  function navigate(next: number) {
    move(next)
    requestAnimationFrame(() => list.current?.scrollIntoView({ block: 'start' }))
  }
  function edit(col: Column, rule?: Mapping) {
    change(sheets.map((v) => (v === active ? setRule(v.input, col.x, rule) : v.input)))
  }
  function sync(affected: Map<Input, Input>) {
    change(sheets.map((s) => affected.get(s.input) ?? s.input))
  }
  function firstIssue() {
    const blocked = sheets.find((s) => s.issues)
    if (!blocked) return
    show(blocked.input.src.id)
    move(Math.floor(blocked.columns.findIndex((c) => c.problem) / pageSize))
    find('')
    requestAnimationFrame(() => {
      const field = list.current?.querySelector<HTMLSelectElement>('[data-issue="true"] select')
      field?.focus({ preventScroll: true })
      field?.scrollIntoView({ block: 'center' })
    })
  }
  function destination(c: Column) {
    const { rule, label } = c
    const choice = !rule ? 'auto' : rule.mode === 'column' ? 'link:' + rule.name : rule.mode
    const preserve = !fieldProblem(label)
    const options = distinct.filter((x) => x !== label).slice(0, maxCols)
    if (rule?.mode === 'column' && rule.name !== label && !options.includes(rule.name))
      options.push(rule.name)
    const peers = rule?.mode !== 'ignore' && c.label !== c.name ? alignPeers(sheets, active, c) : undefined
    return (
      <div className="lyss-map-value">
        <select
          aria-label={'第 ' + columnName(c.x) + ' 列对应字段'}
          value={choice}
          onChange={(e) => {
            const next = e.target.value
            edit(
              c,
              next === 'auto'
                ? undefined
                : next === 'ignore'
                  ? { mode: 'ignore' }
                  : next === 'custom'
                    ? { mode: 'custom', name: !preserve || c.repeated ? '' : c.name || label }
                    : { mode: 'column', name: next.slice(5) },
            )
          }}
        >
          <option value="auto">
            {!preserve || c.repeated ? '请选择对应列' : '原名 · ' + short(label, 56)}
          </option>
          {preserve && (c.repeated || choice === 'link:' + label) && (
            <option value={'link:' + label}>指定为 {short(label, 56)}</option>
          )}
          {options.length > 0 && (
            <optgroup label="对应到已有列">
              {options.map((name) => (
                <option key={name} value={'link:' + name}>
                  {short(name, 68)}
                </option>
              ))}
            </optgroup>
          )}
          <option value="custom">自定列名…</option>
          <option value="ignore">忽略此列</option>
        </select>
        {rule?.mode === 'custom' && (
          <input
            aria-label={'第 ' + columnName(c.x) + ' 列自定名称'}
            placeholder="填写统一列名"
            maxLength={160}
            value={rule.name}
            onChange={(e) => edit(c, { mode: 'custom', name: e.target.value })}
          />
        )}
        {c.problem && <small className="lyss-error">{c.problem}</small>}
        {peers && peers.size > 0 && (
          <button className="lyss-reuse" type="button" onClick={() => sync(peers)}>
            同样对应其他 {peers.size} 张表的「{short(label, 26)}」
          </button>
        )}
      </div>
    )
  }
  return (
    <>
      <div className="lyss-section">
        <strong>
          {fields.length} 列明细{trace ? ' · 3 列来源' : ''}
        </strong>
        {issues ? (
          <button type="button" className="lyss-reuse" onClick={firstIssue}>
            {issues} 列待处理 · 定位
          </button>
        ) : (
          <small>同名对齐，缺列留空。</small>
        )}
      </div>
      <label className="lyx-field">
        逐表核对
        <select
          value={selected}
          onChange={(e) => {
            show(e.target.value)
            move(0)
            find('')
          }}
        >
          {sheets.map((s, i) => (
            <option key={s.input.src.id} value={s.input.src.id}>
              {i + 1} · {s.input.alias} / {s.input.src.sheet.name}
              {status(s)}
            </option>
          ))}
        </select>
      </label>
      {!!active.missing.length && <p className="lyss-note">本表缺少 {compact(active.missing)}，留空。</p>}
      {!!active.extra.length && (
        <p className="lyss-note">新列 {compact(active.extra)}。同义字段可改为对应到已有列。</p>
      )}
      {active.columns.length > pageSize && (
        <input
          type="search"
          aria-label="查找原列或对应列"
          placeholder="查找列名"
          value={filter}
          onChange={(e) => {
            find(e.target.value)
            move(0)
          }}
        />
      )}
      <div className="lyss-columns" ref={list}>
        <div className="lyss-map-head">
          <span>原列与样本</span>
          <span>汇总后的列名</span>
        </div>
        {displayed.slice(start, start + pageSize).map((c) => (
          <div
            className="lyss-map"
            key={c.x}
            data-issue={!!c.problem}
            data-ignored={c.rule?.mode === 'ignore'}
          >
            <div>
              <b>
                {columnName(c.x)}　{short(c.label || '未命名列', 86)}
              </b>
              {c.repeated && <small>表头重名</small>}
              <small>{c.sample || '本列暂无值'}</small>
            </div>
            {destination(c)}
          </div>
        ))}
        {!displayed.length && <p className="lyx-muted">没有对应的列。</p>}
        {last > 0 && (
          <div className="lyss-section">
            <Button disabled={!current} onClick={() => navigate(current - 1)}>
              上一组
            </Button>
            <small>
              {start + 1}–{Math.min(start + pageSize, displayed.length)} / {displayed.length} 列
            </small>
            <Button disabled={current >= last} onClick={() => navigate(current + 1)}>
              下一组
            </Button>
          </div>
        )}
      </div>
      <label className="lyss-option">
        <input type="checkbox" checked={trace} onChange={(e) => setTrace(e.target.checked)} />
        <span>在明细后附上来源{trace && <small>{plan.trace.join('、')}。标记可在上一步修改。</small>}</span>
      </label>
      {fields.length <= maxCols && (
        <details className="lyss-types">
          <summary>文本列与编号 · {fields.filter((f) => f.text).length} 列</summary>
          <p className="lyss-note">
            编号、姓名等按文本保留。可额外指定文本列，原来用作数字的值也会转成文字。
          </p>
          <div>
            {fields.map((f) => (
              <label key={f.name}>
                <input
                  type="checkbox"
                  checked={f.text}
                  disabled={f.autoText}
                  onChange={(e) => {
                    const next = new Set(marked)
                    if (e.target.checked) next.add(f.name)
                    else next.delete(f.name)
                    setText(next)
                  }}
                />
                {short(f.name, 42)}
              </label>
            ))}
          </div>
        </details>
      )}
    </>
  )
}
function compact(labels: string[]) {
  return (
    labels
      .slice(0, 6)
      .map((s) => '「' + short(s, 30) + '」')
      .join('、') + (labels.length > 6 ? '等 ' + labels.length + ' 列' : '')
  )
}
function status(s: Layout) {
  if (s.issues) return ' · ' + s.issues + ' 列待指定'
  if (!s.targets.length) return ' · 未保留任何列'
  if (!s.missing.length && !s.extra.length) return ' · 对齐'
  return (
    (s.extra.length ? ' · 新增 ' + s.extra.length : '') +
    (s.missing.length ? ' · 缺 ' + s.missing.length : '')
  )
}
