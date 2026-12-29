import { useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Button, Dialog } from '../../shared'
import type { Workbook } from '../../model'
import { checkWorkbook, position, recordCounts, type Location } from './check'
import { calculator, displayCell } from '../formula'
import { address, columnName } from '../delimited'
import { labels } from './screen'
import './review.css'

export default function Review({
  book,
  close,
  go,
}: {
  book: Workbook
  close: () => void
  go: (cell: Location) => void
}) {
  const [limit, more] = useState(30)
  const current = book.sheets[book.active]
  const { report, cells } = useMemo(() => {
    const evaluate = calculator(book)
    const report = checkWorkbook(book, true, undefined, evaluate)
    // A successful check already calculated every formula. Reuse that cache,
    // and never send a rejected expression to the evaluator for a preview.
    const cells: (Location & { result?: string })[] = []
    for (const [sheet, tab] of book.sheets.entries())
      for (const [row, line] of tab.rows.entries())
        for (const [column, raw] of line.entries())
          if (raw.startsWith('=')) {
            const result = report.errors
              ? undefined
              : displayCell(tab, row, column, evaluate(row, column, sheet).value)
            cells.push({ sheet, row, column, result })
          }
    return { report, cells }
  }, [book])
  const label = (p: Location) => book.sheets[p.sheet].rows[0]?.[p.column] || address(0, p.column)
  const formula = (p: Location) => book.sheets[p.sheet].rows[p.row]?.[p.column]
  return (
    <Dialog
      title="工作簿交付检查"
      wide
      onClose={close}
      footer={
        <Button tone="primary" onClick={close}>
          返回编辑
        </Button>
      }
    >
      <div className="lyx-stack ly-sheet-review">
        <p role="status" className="ly-sheet-counts">
          <span>{book.sheets.length} 张表</span>
          <span>{report.formulas} 个公式</span>
          <span className={report.errors ? 'lyx-error' : undefined}>{report.errors} 处错误</span>
          <span>{report.warnings} 条提示</span>
        </p>
        {report.errors > 0 ? (
          <>
            <p className="lyx-error">请先修正错误再导出。点下方问题可跳到对应单元格。</p>
            <p className="lyx-muted">要保留等号开头的普通文字，请在最前面加英文单引号。</p>
          </>
        ) : (
          <p className="lyx-muted">已检查公式、引用和当前计算结果。请再核对单位、范围和合计口径。</p>
        )}
        {report.findings.length > 0 && (
          <div className="ly-sheet-findings">
            {report.findings.map((f, i) => (
              <button key={i} type="button" onClick={() => go(f)}>
                <strong className={f.severity === 'error' ? 'lyx-error' : undefined}>
                  {position(book, f)}　{label(f)} <ArrowUpRight size={14} aria-hidden />
                </strong>
                <span>{f.detail}</span>
                {formula(f)?.startsWith('=') && <code>{formula(f)}</code>}
              </button>
            ))}
          </div>
        )}
        {report.findings.length < report.errors + report.warnings && (
          <small>当前展示前 60 项错误和前 60 项提示。修正后可以再次检查。</small>
        )}
        <div className="ly-sheet-summary">
          {book.sheets.map((tab, i) => (
            <button type="button" key={tab.name} onClick={() => go({ sheet: i, row: 0, column: 0 })}>
              <strong>{tab.name}</strong>
              <span>
                {recordCounts(tab)}，{report.counts[i]} 个公式
              </span>
            </button>
          ))}
        </div>
        {current.generated && (
          <details>
            <summary>查看「{current.name}」的列类型</summary>
            <div className="ly-sheet-summary">
              {current.generated.columns.map(({ kind }, column) => (
                <button
                  type="button"
                  key={column}
                  onClick={() => go({ sheet: book.active, row: 0, column })}
                >
                  <strong>
                    {columnName(column)}　{current.rows[0]?.[column] || '未命名'}
                  </strong>
                  <span>{labels[kind]}</span>
                </button>
              ))}
            </div>
            <p className="lyx-muted">带前导零的编号按文字保留。公式中的百分比使用比例值，25% 对应 0.25。</p>
          </details>
        )}
        {!!cells.length && (
          <details>
            <summary>查看公式原文</summary>
            <div className="ly-sheet-findings">
              {cells.slice(0, limit).map((f) => (
                <button key={position(book, f)} type="button" onClick={() => go(f)}>
                  <strong className="ly-sheet-formula-result">
                    <span>
                      {position(book, f)}　{label(f)} <ArrowUpRight size={14} aria-hidden />
                    </span>
                    {f.result !== undefined && <b>{f.result || '空字符串'}</b>}
                  </strong>
                  <code>{formula(f)}</code>
                </button>
              ))}
            </div>
            {cells.length > limit && <Button onClick={() => more(limit + 30)}>继续查看</Button>}
          </details>
        )}
      </div>
    </Dialog>
  )
}
