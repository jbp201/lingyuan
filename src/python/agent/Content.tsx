import { useState } from 'react'
import { Braces, Download, FileText, Table2 } from 'lucide-react'
import { go, openStudio, safeError } from '../../core/app'
import { platform } from '../../platform'
import { readDelimited } from '../../studio/sheets/delimited'
import { Confirm, Spinner } from '../../ui/primitives'
import { Figure } from '../Figure'
import { Grid } from '../Output'
import { dataset, tableFile } from '../data'
import type { DataView, PythonFile, RunSummary } from '../contracts'
import { blank, projectBytes } from '../projects'
import { concise, fingerprint, markdown } from '../research/records'
import { Interval } from '../research/Summary'
import { current, type AnalysisRun } from './archive'
import '../python.css'
import '../research/research.css'

function projectFor(item: AnalysisRun) {
  const { input } = item
  const data = input.datasets[0]
  const title = (item.example ? '合成示例 · ' : '') + item.title
  return {
    ...blank(title, input.source, [dataset(data.name, readDelimited(data.csv, ','))]),
    params: JSON.stringify(input.params, null, 2),
  }
}
const projectFile = (item: AnalysisRun): PythonFile => ({
  name: '本机分析-' + item.id.slice(0, 8) + '.lypy.json',
  bytes: projectBytes(projectFor(item)),
})
function csvFile(name: string, text: string) {
  return tableFile(name, readDelimited(text, ','))
}
function resultFile(item: AnalysisRun, table: DataView) {
  const source = table.title === '清洗后预览' ? '清洗数据.csv' : table.file
  const file = item.csvFiles.find((v) => v.name === source)
  if (file) return csvFile(table.title === '清洗后预览' ? '清洗数据' : table.title, file.csv)
  return tableFile(table.title + ' · 预览', [
    table.columns,
    ...table.rows.map((row) => row.map((value) => String(value ?? ''))),
  ])
}
async function reportText(item: AnalysisRun) {
  if (!item.report) throw new Error('此分析没有可用的研究报告。')
  const { input, report, at, output, elapsed } = item
  const project = projectFor(item)
  const snapshot = { input, report, at, project }
  const summary: RunSummary = { output, files: [], variables: [], elapsed }
  const text = markdown(snapshot, summary, await fingerprint(snapshot))
  return item.example ? text.replace(/^([^\n]+)/, '$1\n\n**合成课堂示例，仅供学习。**') : text
}

export default function Content({
  item,
  owner,
  navigate,
}: {
  item: AnalysisRun
  owner: string
  navigate: () => void
}) {
  const [panel, pick] = useState<'chart' | 'table' | 'details'>(
    item.output.some((row) => row.type === 'figure') ? 'chart' : 'table',
  )
  const [writing, busy] = useState(false)
  const [problem, issue] = useState('')
  const [confirm, ask] = useState(false)
  const { report } = item
  const charts = item.output.filter((row) => row.type === 'figure')
  const tables = item.output.filter((row) => row.type === 'table')
  const extra = item.csvFiles.filter(
    (row) => !/^结果_\d+\.csv$/.test(row.name) && row.name !== '清洗数据.csv',
  )
  const warn = (error: unknown) => issue(safeError(error))
  function sheet(file: PythonFile) {
    current(owner)
    navigate()
    openStudio({ kind: 'sheet', file })
  }
  async function action(kind: 'open' | 'save' | 'doc') {
    if (writing) return
    issue('')
    busy(true)
    try {
      current(owner)
      if (kind === 'doc') {
        const text = await reportText(item)
        current(owner)
        navigate()
        openStudio({ kind: 'document', title: (item.example ? '合成示例 · ' : '') + item.title, text })
      } else {
        const file = projectFile(item)
        if (kind === 'save') await platform.saveFile(file.name, 'application/json', file.bytes)
        else {
          navigate()
          go('python', { pythonRequest: { id: crypto.randomUUID(), files: [file] } })
        }
      }
    } catch (error) {
      warn(error)
    } finally {
      busy(false)
    }
  }
  return (
    <div className="lya-result form-stack" data-analysis-panel={item.method}>
      {item.example && <div className="lya-info">合成课堂示例，仅供学习，不能作为实际研究结果。</div>}
      <div className="lya-options">
        <span>{report?.method || '逐列描述统计'}</span>
        <span>
          {report
            ? '纳入 ' + report.used + ' / ' + report.total + ' 行'
            : item.rows + ' 行 · ' + item.input.datasets.length + ' 张输入表'}
        </span>
        <span>{(item.elapsed / 1000).toFixed(2)} 秒</span>
      </div>
      {report ? (
        <p>
          {report.direction}。{report.findings[0]}
        </p>
      ) : (
        <p>数值摘要只纳入可转换的有限数值。请将编号、分类编码与连续变量分开解释。</p>
      )}
      {report?.interval && (
        <section>
          <Interval report={report} />
          <p className="lya-muted">
            {report.interval.confidence}% 置信区间 [{concise(report.interval.lower)},{' '}
            {concise(report.interval.upper)}] · 双侧 p{' '}
            {report.interval.p < 0.0001 ? '< 0.0001' : '= ' + concise(report.interval.p)}
          </p>
        </section>
      )}
      <nav className="switch-tabs" aria-label="分析结果视图">
        {!!charts.length && (
          <button data-active={panel === 'chart'} onClick={() => pick('chart')}>
            图表 {charts.length}
          </button>
        )}
        <button data-active={panel === 'table'} onClick={() => pick('table')}>
          结果表 {tables.length}
        </button>
        <button data-active={panel === 'details'} onClick={() => pick('details')}>
          运行记录
        </button>
      </nav>
      {panel === 'chart' && (
        <>
          {charts.map((figure, i) => (
            <Figure key={i} figure={figure} saveFile={platform.saveFile} openTable={sheet} warn={warn} />
          ))}
          {report && <p className="lya-muted">{report.chartNote}</p>}
        </>
      )}
      {panel === 'table' && (
        <>
          {tables.map((table, i) => (
            <article className="lya-table" key={i}>
              <header>
                <strong>{table.title}</strong>
                <button
                  className="text-btn"
                  onClick={() => {
                    try {
                      sheet(resultFile(item, table))
                    } catch (e) {
                      warn(e)
                    }
                  }}
                >
                  <Table2 size={15} />
                  {table.title === '清洗后预览' && item.csvFiles.some((f) => f.name === '清洗数据.csv')
                    ? '编辑完整清洗表'
                    : '转为可编辑表'}
                </button>
              </header>
              <Grid columns={table.columns} values={table.rows} />
            </article>
          ))}
          {extra.map((row) => (
            <button
              key={row.name}
              className="text-btn"
              onClick={() => {
                try {
                  sheet(csvFile(row.name, row.csv))
                } catch (e) {
                  warn(e)
                }
              }}
            >
              <Table2 size={15} />
              打开 {row.name}
            </button>
          ))}
        </>
      )}
      {panel === 'details' && (
        <>
          {report && (
            <>
              <section>
                <h3>分析结果</h3>
                {[...report.findings, ...report.excluded].map((text, i) => (
                  <p key={i}>{text}</p>
                ))}
              </section>
              <section>
                <h3>假设与局限</h3>
                {[...report.assumptions, ...report.limitations].map((text, i) => (
                  <p key={i}>{text}</p>
                ))}
              </section>
            </>
          )}
          <section>
            <h3>返回给模型的内容</h3>
            <pre>{item.feedback}</pre>
          </section>
          <section>
            <h3>运行参数</h3>
            <pre>{JSON.stringify(item.input.params, null, 2)}</pre>
          </section>
          <details>
            <summary>查看本机运行的完整脚本</summary>
            <pre>{item.input.source}</pre>
          </details>
        </>
      )}
      <div className="lya-actions">
        <button className="btn sm primary" disabled={writing} onClick={() => void action('open')}>
          {writing ? <Spinner /> : <Braces size={15} />}打开 Python 副本
        </button>
        {report && (
          <button className="btn sm" disabled={writing} onClick={() => void action('doc')}>
            <FileText size={15} />
            转到文档
          </button>
        )}
        <button className="btn sm" disabled={writing} onClick={() => ask(true)}>
          <Download size={15} />
          保存项目
        </button>
      </div>
      <p className="lya-muted">打开副本不会自动执行。若需复跑，请在工作室核对脚本和输入后点击运行。</p>
      {problem && (
        <p className="alert-panel" role="alert">
          {problem}
        </p>
      )}
      {confirm && (
        <Confirm
          title="导出可复跑项目？"
          action="导出"
          close={() => ask(false)}
          confirm={() => action('save')}
        >
          导出的项目文件包含本次使用的数据列、脚本和运行参数，未加密。请妥善选择保存位置。
        </Confirm>
      )}
    </div>
  )
}
