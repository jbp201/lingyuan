import { useState } from 'react'
import { ArrowLeft, ArrowRight, LocateFixed } from 'lucide-react'
import { Button } from '../../shared'
import { exact } from './data'
import type { Audit, DataSource, Findings, Reading } from './model'

export type Position = { row: number; col: number }
const reason = (entry: Reading) => entry.detail || entry.issue
function shown(item: Reading) {
  return item.display || item.issue || '—'
}
function value(record: Audit, result: Findings, series: number) {
  if (record.reason) return record.reason
  if (!result.data || !record.point) return '待核对'
  const point = record.point
  if (series < 0)
    return result.data.kind === 'scatter' ? exact(point.x, result.data.x.percent) : point.label
  const n = point.values[series]
  return n === null ? '未绘制' : exact(n, result.data.y.percent)
}

function Focus({
  source,
  result,
  position,
  locate,
}: {
  source: DataSource
  result: Findings
  position?: Position
  locate: (row: number, col: number) => void
}) {
  const record = position && result.audit.find((item) => item.source.row === position.row)
  if (!record || !position)
    return <p className="lyfig-muted">点选下表单元格可查看来源、底层数值和图中读数。</p>
  const index = source.metrics.findIndex((item) => item.col === position.col)
  const selected = index < 0 ? record.source.key : record.source.cells[index]
  const label = index < 0 ? source.key.name : source.metrics[index].name
  if (!selected || selected.col !== position.col) return null
  const key = index < 0 && result.data?.kind !== 'scatter'
  const error = record.review?.[index]
  const spread = error?.extent
  const unit = result.data?.y.percent ? ' 个百分点' : result.data?.y.unit ? ' ' + result.data.y.unit : ''
  const datum = (v: number) =>
    exact(Number(v.toPrecision(15)), !!result.data?.y.percent) +
    (result.data?.y.unit ? ' ' + result.data.y.unit : '')
  return (
    <section className="lyfig-detail">
      <div className="lyfig-between">
        <strong>
          {selected.address} · {label}
        </strong>
        {selected.col >= 0 && (
          <button className="lyfig-link" onClick={() => locate(selected.row, selected.col)}>
            <LocateFixed size={14} />
            定位原格
          </button>
        )}
      </div>
      {spread && (
        <div className="lyfig-ends">
          <span>
            下端 <b>{datum(spread.low)}</b>
          </span>
          <span>
            上端 <b>{datum(spread.high)}</b>
          </span>
        </div>
      )}
      <dl>
        {selected.col >= 0 && (
          <>
            <dt>{selected.raw.startsWith('=') ? '原公式' : '原内容'}</dt>
            <dd>{selected.raw || '空白'}</dd>
          </>
        )}
        <dt>表中显示</dt>
        <dd>{shown(selected)}</dd>
        {selected.numeric !== undefined && (
          <>
            <dt>{selected.converted ? '文本读数' : '底层数值'}</dt>
            <dd>{String(selected.numeric)}</dd>
          </>
        )}
        <dt>图中</dt>
        <dd>{value(record, result, index)}</dd>
        {error && (
          <>
            <dt>误差原格</dt>
            <dd>
              {error.cell.address} · {error.cell.raw || '空白'}
            </dd>
            <dt>误差读数</dt>
            <dd>{shown(error.cell)}</dd>
          </>
        )}
        {spread && (
          <>
            <dt>绝对误差</dt>
            <dd>
              ±{String(spread.amount)}
              {unit}
            </dd>
          </>
        )}
      </dl>
      {reason(selected) && (!key || record.fallback) && <p>{reason(selected)}</p>}
      {record.fallback && <p>类别缺失或有误，以原表行号标明。</p>}
      {error?.reason && <p>{error.reason}</p>}
      {error && (
        <button type="button" className="lyfig-link" onClick={() => locate(error.cell.row, error.cell.col)}>
          <LocateFixed size={14} />
          定位误差格 {error.cell.address}
        </button>
      )}
    </section>
  )
}

const pageSize = 24
export function AuditPanel({
  source,
  result,
  position,
  inspect,
  locate,
}: {
  source: DataSource
  result: Findings
  position?: Position
  inspect: (p: Position) => void
  locate: (row: number, col: number) => void
}) {
  const [term, setTerm] = useState('')
  const [only, setOnly] = useState(false)
  const [page, setPage] = useState(0)
  const q = term.trim().toLowerCase()
  const selected = result.audit.filter((r) => {
    if (
      only &&
      !r.reason &&
      !r.fallback &&
      !r.source.cells.some((c) => c.issue || c.converted) &&
      !r.source.key.converted &&
      !r.review?.some((e) => e?.reason || e?.cell.converted)
    )
      return false
    if (!q) return true
    if (String(r.source.row + 1) === q) return true
    return [r.source.key, ...r.source.cells, ...r.source.errors].some(
      (c) => c && (c.address.toLowerCase() === q || c.display.toLowerCase().includes(q)),
    )
  })
  const count = Math.ceil(selected.length / pageSize)
  const current = Math.min(page, Math.max(0, count - 1))
  return (
    <div className="lyfig-audit">
      <div className="lyfig-facts">
        <span>
          图中数值 <b>{result.data ? result.points : '—'}</b>
        </span>
        <span>
          排除汇总 <b>{result.skippedTotals}</b> 行
        </span>
        <span>
          空白 <b>{result.blanks}</b> 格
        </span>
        <span>
          非数值或错误 <b>{result.errors}</b> 格
        </span>
      </div>
      <p className="lyfig-muted">
        保留 {result.audit.filter((r) => r.point).length} 行，另排除 {result.omitted}{' '}
        行。先看表中显示，下一行是图中读数。坐标位置按底层值计算。
      </p>
      <Focus source={source} result={result} position={position} locate={locate} />
      <input
        className="lyfig-input"
        type="search"
        aria-label="搜索制图读数"
        placeholder="输入行号、单元格地址或文字"
        value={term}
        onChange={(e) => {
          setTerm(e.target.value)
          setPage(0)
        }}
        maxLength={60}
      />
      <label className="lyfig-check">
        <input
          type="checkbox"
          checked={only}
          onChange={(e) => {
            setOnly(e.target.checked)
            setPage(0)
          }}
        />
        仅看缺测、转换或排除项
      </label>
      {selected.length ? (
        <div className="lyfig-table-scroll">
          <table aria-label="逐格核对制图数据">
            <thead>
              <tr>
                <th>行</th>
                {[source.key, ...source.metrics].map((f) => (
                  <th key={f.col}>
                    {f.letter || '行'} · {f.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {selected.slice(current * pageSize, current * pageSize + pageSize).map((item) => (
                <tr key={item.source.row} data-excluded={!!item.reason}>
                  <th>{item.source.row + 1}</th>
                  {[item.source.key, ...item.source.cells].map((cell, i) => (
                    <td key={cell.col}>
                      <button
                        type="button"
                        aria-label={'核对 ' + cell.address}
                        title={cell.address}
                        data-issue={
                          !!(
                            (i && cell.issue) ||
                            cell.converted ||
                            item.reason ||
                            item.review?.[i - 1]?.reason
                          )
                        }
                        aria-pressed={position?.row === cell.row && position?.col === cell.col}
                        onClick={() => inspect({ row: cell.row, col: cell.col })}
                      >
                        <span>{shown(cell)}</span>
                        <small>{value(item, result, i - 1)}</small>
                        {item.review?.[i - 1] && (
                          <small>
                            {item.review[i - 1]!.cell.address} ·{' '}
                            {item.review[i - 1]!.extent
                              ? '±' + item.review[i - 1]!.extent!.amount
                              : '待核对'}
                          </small>
                        )}
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="lyfig-muted">没有匹配的行。</p>
      )}
      {count > 1 && (
        <div className="lyfig-pages">
          <Button
            icon={ArrowLeft}
            label="上一批读数"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          />
          <span>
            {current + 1} / {count}
          </span>
          <Button
            icon={ArrowRight}
            label="下一批读数"
            disabled={current + 1 >= count}
            onClick={() => setPage(current + 1)}
          />
        </div>
      )}
    </div>
  )
}
