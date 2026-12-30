import { useMemo, useState } from 'react'
import { FileText, Table2 } from 'lucide-react'
import type { Workbook } from '../model'
import { blankPaper } from '../model'
import { Button, Dialog, Empty, useStudio } from '../shared'
import { columnName, sheetName } from './delimited'
import { analyze, defaultMetric, groupedRows, headers, type Calculate } from './analysis'
import { describe } from './stats'

const format = (n: number | null) =>
  n === null ? '—' : Number(n.toPrecision(9)).toLocaleString('zh-CN', { maximumFractionDigits: 8 })

function Distribution({
  values,
  stats,
}: {
  values: number[]
  stats: NonNullable<ReturnType<typeof describe>>
}) {
  const points = values
    .map(
      (n, i) =>
        ((i / (values.length - 1)) * 610).toFixed(2) +
        ',' +
        (104 - ((n - stats.min) / (stats.max - stats.min || 1)) * 94).toFixed(2),
    )
    .join(' ')
  return (
    <figure className="lyx-series">
      <div className="lyx-line">
        <small>行序趋势</small>
        <small>
          范围　{format(stats.min)} – {format(stats.max)}
        </small>
      </div>
      <svg
        viewBox="0 0 610 115"
        preserveAspectRatio="none"
        role="img"
        aria-label="按录入顺序排列的数值折线图"
      >
        <polygon points={'0,114 ' + points + ' 610,114'} fill="var(--x-tint)" />
        <polyline
          points={points}
          stroke="var(--x-accent)"
          fill="none"
          strokeWidth={2.2}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </figure>
  )
}

function Scatter({ data }: { data: ReturnType<typeof analyze> }) {
  const { correlation, pairs } = data
  if (!correlation) return null
  const x = describe(pairs.map((p) => p[0]))!
  const y = describe(pairs.map((p) => p[1]))!
  const px = (n: number) => ((n - x.min) / (x.max - x.min)) * 580 + 10
  const py = (n: number) => 145 - ((n - y.min) / (y.max - y.min)) * 135
  return (
    <figure className="lyx-series">
      <div className="lyx-line">
        <small>配对散点与线性拟合</small>
        <small>{pairs.length} 组</small>
      </div>
      <svg viewBox="0 0 600 158" role="img" aria-label="散点图和拟合线">
        <line
          x1={10}
          x2={590}
          y1={py(correlation.slope * x.min + correlation.intercept)}
          y2={py(correlation.slope * x.max + correlation.intercept)}
          stroke="var(--x-good)"
          strokeWidth={2}
        />
        {pairs.map(([a, b], i) => (
          <circle key={i} cx={px(a)} cy={py(b)} r={3.2} fill="var(--x-accent)" fillOpacity={0.58} />
        ))}
      </svg>
      <figcaption>横轴为分析列，纵轴为对照列。仅使用两列均为数值的配对行。</figcaption>
    </figure>
  )
}

export function DataAnalysis({
  book,
  evaluate,
  close,
  title,
  col,
  append,
}: {
  book: Workbook
  evaluate: Calculate
  close: () => void
  title: string
  col: number
  append: (next: Workbook) => void
}) {
  const { start, notify } = useStudio()
  const sheet = book.sheets[book.active]
  const labels = useMemo(() => headers(book), [book])
  const [column, setColumn] = useState(() => defaultMetric(book, evaluate, col))
  const [second, setSecond] = useState(-1)
  const [group, setGroup] = useState(-1)
  const [scope, setScope] = useState({
    first:
      sheet.rows.length > 1 && sheet.rows[0]?.some((_, i) => typeof evaluate(0, i).value === 'string')
        ? 2
        : 1,
    last: Math.max(1, sheet.rows.length),
    excludeSummaries: true,
  })
  const valid =
    scope.first >= 1 &&
    scope.first <= scope.last &&
    scope.last <= sheet.rows.length &&
    Number.isInteger(scope.first) &&
    Number.isInteger(scope.last)
  const data = useMemo(
    () => analyze(book, evaluate, valid ? scope : { ...scope, last: 0 }, column, second, group),
    [column, second, group, evaluate, scope, book, valid],
  )
  const { stats, correlation, numbers, blanks, others, summaries, groups } = data
  const metrics = stats
    ? [
        ['数值个数', String(stats.count)],
        ['均值', format(stats.mean)],
        ['中位数', format(stats.median)],
        ['合计', format(stats.sum)],
        ['最小值', format(stats.min)],
        ['最大值', format(stats.max)],
        ['样本标准差', format(stats.sd)],
        ['下四分位数', format(stats.q1)],
        ['上四分位数', format(stats.q3)],
      ]
    : []
  const corr = correlation
    ? '配对样本 n = ' +
      correlation.count +
      '，Pearson r = ' +
      format(correlation.correlation) +
      '，R² = ' +
      format(correlation.r2)
    : ''
  const skipped =
    '排除合计行 ' + summaries + ' 行、空白 ' + blanks + ' 行、其他文本或错误 ' + others + ' 行。'
  const report = [
    '# ' + title + ' · 数据摘要',
    '来源：' + sheet.name + ' 第 ' + scope.first + '–' + scope.last + ' 行　分析列：' + labels[column],
    skipped,
    '| 指标 | 数值 |\n| --- | --- |\n' + metrics.map((row) => '| ' + row.join(' | ') + ' |').join('\n'),
    stats && '按 1.5 倍四分位距标记 ' + stats.outliers.length + ' 个疑似离群值，原始数据未作删除。',
    corr && '与 ' + labels[second] + ' 的线性关系：' + corr + '。该结果只反映相关性。',
    groups.length > 0 &&
      '## 按「' +
        labels[group] +
        '」分组\n\n| 分组 | 样本数 | 合计 | 均值 |\n| --- | --- | --- | --- |\n' +
        groups
          .map(
            (g) =>
              '| ' +
              [g.label.replaceAll('|', '\\|'), g.n, format(g.sum), format(g.sum / g.n)].join(' | ') +
              ' |',
          )
          .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n')
  const pivot = () => {
    const rows = groupedRows(labels[group], groups)
    const size = book.sheets.reduce((n, s) => n + s.rows.reduce((sum, line) => sum + line.length, 0), 0)
    if (book.sheets.length >= 48 || rows.length > 10000 || size + rows.length * 6 > 250000) {
      notify('汇总结果超过本工作簿上限，请缩小数据区间。', true)
      return
    }
    const name = sheetName('分组汇总', book.sheets)
    append({ ...book, sheets: [...book.sheets, { name, rows }], active: book.sheets.length })
    close()
  }
  const optionList = labels.map((label, i) => (
    <option key={i} value={i}>
      {columnName(i)} · {label}
    </option>
  ))
  return (
    <Dialog
      title="描述统计与相关分析"
      onClose={close}
      wide
      footer={
        <>
          {groups.length > 0 && (
            <Button icon={Table2} tone="soft" onClick={pivot}>
              汇总到新表
            </Button>
          )}
          <Button
            tone="outline"
            disabled={!stats}
            onClick={() => {
              const bars = groups.length
                ? groups.map((g) => [g.label, g.sum])
                : numbers.map((n, i) => [data.labels[i], n])
              const count = Math.min(8, bars.length)
              close()
              start(title + ' · 数据图表', {
                kind: 'slides',
                theme: 'iris',
                active: 0,
                slides: [
                  {
                    title: labels[column] + (groups.length ? ' · 分组合计' : ''),
                    body: bars
                      .slice(0, count)
                      .map(([name, n]) => name + '：' + n)
                      .join('\n'),
                    notes:
                      '来源：' + title + ' / ' + sheet.name + '，按原顺序展示前 ' + count + ' 条数据。',
                    layout: 'bars',
                  },
                ],
              })
            }}
          >
            图表页
          </Button>
          <Button
            icon={FileText}
            tone="primary"
            disabled={!stats}
            onClick={() => {
              close()
              start(title + ' · 数据摘要', blankPaper(report))
            }}
          >
            分析文档
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <div className="lyx-analysis-selects">
          <label className="lyx-field">
            分析列
            <select value={column} onChange={(e) => setColumn(+e.target.value)}>
              {optionList}
            </select>
          </label>
          <label className="lyx-field">
            分组列
            <select value={group} onChange={(e) => setGroup(+e.target.value)}>
              <option value={-1}>不分组</option>
              {optionList}
            </select>
          </label>
          <label className="lyx-field">
            对照列
            <select value={second} onChange={(e) => setSecond(+e.target.value)}>
              <option value={-1}>不算相关性</option>
              {optionList}
            </select>
          </label>
        </div>
        <div className="lyx-wrap lyx-analysis-scope">
          <label>
            第{' '}
            <input
              type="number"
              min={1}
              max={sheet.rows.length}
              value={scope.first || ''}
              onChange={(e) => setScope({ ...scope, first: +e.target.value })}
            />
          </label>
          至
          <label>
            <input
              type="number"
              min={1}
              max={sheet.rows.length}
              value={scope.last || ''}
              onChange={(e) => setScope({ ...scope, last: +e.target.value })}
            />{' '}
            行
          </label>
          <label className="lyx-check">
            <input
              type="checkbox"
              checked={scope.excludeSummaries}
              onChange={(e) => setScope({ ...scope, excludeSummaries: e.target.checked })}
            />
            排除合计与小计
          </label>
        </div>
        {stats ? (
          <>
            <div className="lyx-metrics">
              {metrics.map(([label, val]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{val}</strong>
                </div>
              ))}
            </div>
            <p className="lyx-muted">
              {skipped}1.5 倍四分位距外的值共 {stats.outliers.length} 个
              {stats.outliers.length ? '，其中有 ' + stats.outliers.slice(0, 6).map(format).join('、') : ''}
              。
            </p>
            {groups.length > 0 && (
              <div className="lyx-group-table">
                <table>
                  <thead>
                    <tr>
                      <th>{labels[group]}</th>
                      <th>样本数</th>
                      <th>合计</th>
                      <th>均值</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.slice(0, 50).map((g) => (
                      <tr key={g.label}>
                        <td>{g.label}</td>
                        <td>{g.n}</td>
                        <td>{format(g.sum)}</td>
                        <td>{format(g.sum / g.n)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {groups.length > 50 && <small>预览前 50 组，创建新表会保留全部 {groups.length} 组。</small>}
              </div>
            )}
            {second >= 0 && <p className="lyx-notice">{corr || '需要至少两对非恒定数值。'}</p>}
            {correlation ? (
              <Scatter data={data} />
            ) : (
              numbers.length > 1 && <Distribution values={numbers} stats={stats} />
            )}
          </>
        ) : (
          <Empty title={valid ? '该列没有可统计的数值' : '需要有效的数据行区间'}>
            <p>请选择数值列和可用的起止行号。</p>
          </Empty>
        )}
      </div>
    </Dialog>
  )
}
