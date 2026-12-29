import { useState } from 'react'
import type { DataView, Display } from '../contracts'
import type { ResearchReport } from '../research/analysis'

/** Only aggregate tables are used here. Exact values and row-level audit
 * tables remain available from the normal Python output panel. */
function table(output: Display[], title: string) {
  return output.find((v): v is DataView => v.type === 'table' && v.title === title)
}
function value(t: DataView, row: number, col: string) {
  const v = t.rows[row]?.[t.columns.indexOf(col)]
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}
function text(n?: number) {
  return n === undefined ? '—' : String(Number(n.toPrecision(5)))
}
function fraction(n: number, total: number) {
  return ((n / total) * 100).toFixed(1) + '%'
}
function Trace({
  label,
  value: n,
  total,
  detail,
  expected,
}: {
  label: string
  value: number
  total: number
  detail: string
  expected?: number
}) {
  const width = (x: number) => Math.min(100, Math.max(0, (100 * x) / total)) + '%'
  return (
    <div className="lyq-trace">
      <div>
        <strong>{label}</strong>
        <span>{detail}</span>
        <b>
          {n} · {fraction(n, total)}
        </b>
      </div>
      <div aria-hidden="true">
        <i style={{ width: width(n) }} />
        {expected !== undefined && <em style={{ left: width(expected) }} />}
      </div>
    </div>
  )
}
function Questions({
  diagnostics,
  scored,
  original,
  used,
}: {
  diagnostics: DataView
  scored: DataView
  original?: DataView
  used: number
}) {
  const [index, pick] = useState(0)
  const row = diagnostics.rows[index]
  if (!row || !scored.rows[index]) return null
  const read = (name: string) => value(diagnostics, index, name)
  const rest = read('修正项总相关'),
    drop = read('删题后 α')
  const reverse = row[2] === '反向'
  const label = (column: string) =>
    reverse && original ? '原始 ' + text(value(original, index, column)) + ' 次' : ''
  return (
    <details className="lyq-insight" data-survey-insight="likert">
      <summary>按题查看分布与删题指标</summary>
      <label className="field">
        <span>核对题项</span>
        <select aria-label="核对题项" value={index} onChange={(e) => pick(Number(e.target.value))}>
          {diagnostics.rows.map((item, i) => (
            <option key={i} value={i}>
              {item[0]} · {item[1]}
              {item[2] === '反向' ? '（反向）' : ''}
            </option>
          ))}
        </select>
      </label>
      <p>
        {row[1]} · {row[2]}计分
      </p>
      <div className="lyp-research-metrics">
        <span>
          <small>计分均值</small>
          <b>{text(read('计分均值'))}</b>
        </span>
        <span>
          <small>修正项总相关</small>
          <b>{text(rest)}</b>
        </span>
        <span>
          <small>删题后 α</small>
          <b>{text(drop)}</b>
        </span>
      </div>
      <p>
        {rest === undefined
          ? '本题或其余题总分没有变异，或人数不足，修正项总相关留空。'
          : rest < 0
            ? '该题与其余题的总分负相关，请核对计分方向。'
            : '修正项总相关比较该题与其余题总分。'}
        {drop === undefined
          ? '删题后若不足两题、人数不足或总分不变，α 留空。'
          : '删题指标沿用原完整答卷，不自动删题。'}
      </p>
      <strong>计分分布 · {used} 份</strong>
      {scored.columns.slice(3, -1).map((column) => {
        const count = value(scored, index, column)
        return (
          count !== undefined && (
            <Trace key={column} label={column} total={used} value={count} detail={label(column)} />
          )
        )
      })}
      <p>柱长表示计分后该分值的占比。{reverse && '原始次数按反向计分前的同一分值统计。'}</p>
      <p>
        全部答卷中，本题有 {text(read('缺失行数'))} 份缺失、{text(read('越界行数'))} 份越界、
        {text(read('格式无效或非整数行数'))} 份格式无效或非整数。
      </p>
    </details>
  )
}
function Cells({ observed, expected }: { observed: DataView; expected: DataView }) {
  const [index, pick] = useState(0)
  const total = value(observed, index, '行合计')
  if (!total || !expected.rows[index]) return null
  return (
    <details className="lyq-insight" data-survey-insight="crosstab">
      <summary>逐行核对观察频数与预期频数</summary>
      <label className="field">
        <span>核对行类别</span>
        <select aria-label="核对行类别" value={index} onChange={(e) => pick(Number(e.target.value))}>
          {expected.rows.map((item, i) => (
            <option key={i} value={i}>
              {item[0]}
            </option>
          ))}
        </select>
      </label>
      <p>
        {observed.rows[index][0]} · 共 {total} 份。柱长为行百分比，竖线为独立假设下的预期占比。
      </p>
      {expected.columns.slice(1).map((column) => {
        const actual = value(observed, index, column),
          estimate = value(expected, index, column)
        if (actual === undefined || estimate === undefined) return null
        return (
          <Trace
            key={column}
            label={column}
            total={total}
            value={actual}
            expected={estimate}
            detail={'预期 ' + text(estimate)}
          />
        )
      })}
      <p>每格列出观察频数与行百分比。请结合行合计查看比例，差异本身不能说明原因。</p>
    </details>
  )
}
export function Explorer({ report, output }: { report: ResearchReport; output: Display[] }) {
  if (!report.used) return null
  if (report.kind === 'likert') {
    const diagnostics = table(output, '题项诊断'),
      scored = table(output, '题项计分分布')
    if (!diagnostics || !scored) return null
    return (
      <Questions
        diagnostics={diagnostics}
        scored={scored}
        original={table(output, '反向计分前的作答分布')}
        used={report.used}
      />
    )
  }
  if (report.kind === 'crosstab') {
    const observed = table(output, '观察频数'),
      expected = table(output, '独立假设下的预期频数')
    if (!observed || !expected) return null
    return <Cells observed={observed} expected={expected} />
  }
  return null
}
