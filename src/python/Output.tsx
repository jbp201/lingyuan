import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  FolderDown,
  Table2,
  TerminalSquare,
} from 'lucide-react'
import { IconButton, Spinner } from '../ui/primitives'
import type { DataView, Field, PythonFile, PythonStudioProps, RunSummary } from './contracts'
import { checkedCsv, tableFile, workbookFile, type Dataset } from './data'
import { Figure } from './Figure'
import { Summary, type Snapshot } from './research/Summary'
import { Explorer } from './survey/Explorer'
import { concise } from './research/records'

export interface Running {
  status: 'working' | 'cancelled' | 'failed' | 'complete'
  stage?: string
  out: string
  err: string
  result?: RunSummary
  selected?: boolean
  research?: Snapshot
}
export type ResultProps = Pick<PythonStudioProps, 'saveFile' | 'openTable'> & {
  warn: (reason: unknown) => void
}
export function Grid({ columns, values }: { columns: string[]; values: Field[][] }) {
  return (
    <div className="lyp-grid" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {columns.map((col, i) => (
              <th key={col + i} title={col}>
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {values.map((row, n) => (
            <tr key={n}>
              {columns.map((_, col) => {
                const value = row[col]
                const text = value == null ? '' : String(value)
                return (
                  <td key={col} title={text}>
                    {typeof value === 'number' ? concise(value) : text || <span className="subtle">—</span>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function fileTypes(name: string) {
  if (name.endsWith('.csv')) return 'text/csv;charset=utf-8'
  if (name.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  if (name.endsWith('.txt')) return 'text/plain;charset=utf-8'
  if (name.endsWith('.json')) return 'application/json'
  if (name.endsWith('.png')) return 'image/png'
  return 'application/octet-stream'
}
function human(bytes: number) {
  return bytes < 1024
    ? bytes + ' B'
    : bytes < 1024 * 1024
      ? (bytes / 1024).toFixed(1) + ' KiB'
      : (bytes / 1048576).toFixed(2) + ' MiB'
}

function Transfer({ file, saveFile, openTable, warn }: ResultProps & { file: PythonFile }) {
  const [busy, work] = useState(false)
  const sheet = /\.csv$/i.test(file.name)
  async function write(action: 'save' | 'sheet' | 'workbook') {
    if (busy) return
    work(true)
    try {
      const moved = action === 'workbook' ? await workbookFile(file) : sheet ? checkedCsv(file) : file
      if (action === 'sheet' && openTable) await openTable(moved)
      else await saveFile(moved.name, fileTypes(moved.name), moved.bytes)
    } catch (error) {
      warn(error)
    } finally {
      work(false)
    }
  }
  return (
    <>
      {busy && <Spinner />}
      {sheet && openTable && (
        <IconButton
          disabled={busy}
          icon={Table2}
          label="转到表格"
          size={15}
          onClick={() => void write('sheet')}
        />
      )}
      {sheet && (
        <IconButton
          disabled={busy}
          icon={FileSpreadsheet}
          label="保存为 XLSX"
          size={15}
          onClick={() => void write('workbook')}
        />
      )}
      <IconButton
        disabled={busy}
        icon={Download}
        label={'保存 ' + file.name}
        size={15}
        onClick={() => void write('save')}
      />
    </>
  )
}
function TableResult({
  report,
  files,
  ...actions
}: ResultProps & { report: DataView; files: PythonFile[] }) {
  const source = files.find((row) => row.name === report.file)
  const file =
    source ??
    tableFile(report.title + ' · 预览', [
      report.columns,
      ...report.rows.map((row) => row.map((v) => (v == null ? '' : String(v)))),
    ])
  return (
    <article className="lyp-report">
      <div className="lyp-result-heading">
        <strong title={report.title}>{report.title}</strong>
        <Transfer file={file} {...actions} />
      </div>
      <Grid columns={report.columns} values={report.rows} />
      <p className="lyp-point">
        {report.total.toLocaleString()} 行
        {report.rows.length < report.total && ' · 预览前 ' + report.rows.length + ' 行'}
        {!source && ' · 导出仅含预览'}
      </p>
    </article>
  )
}

function Preview({ data, preview, help }: { data?: Dataset; preview: () => void; help: () => void }) {
  if (!data)
    return (
      <div className="lyp-welcome">
        <span className="tone">
          <TerminalSquare size={20} />
        </span>
        <strong>运行后在这里查看结果</strong>
        <p>
          可以直接运行 Python，或导入本地表格后用 <code>df</code> 开始分析。
        </p>
        <button className="text-btn" onClick={help}>
          查看用法 <ArrowRight size={14} />
        </button>
      </div>
    )
  return (
    <div className="lyp-preview">
      <div className="lyp-result-heading">
        <strong title={data.name}>{data.name}</strong>
        <button className="text-btn" onClick={preview}>
          展开查看 <ArrowRight size={13} />
        </button>
      </div>
      <div className="lyp-overview">
        <div>
          <strong>{data.rows.toLocaleString()}</strong>
          <span>记录</span>
        </div>
        <div>
          <strong>{data.columns.length}</strong>
          <span>字段</span>
        </div>
        <div>
          <strong>{data.missing.toLocaleString()}</strong>
          <span>空单元格</span>
        </div>
      </div>
      <Grid columns={data.columns} values={data.preview} />
      <div className="lyp-preview-note">
        <span>
          <Check size={13} />
          主表已绑定为 <code>df</code>
        </span>
        {data.rows > data.preview.length && <span>预览前 {data.preview.length} 行</span>}
      </div>
      <p className="footnote">
        运行时只使用此项目中的表格和参数。切换主表后，<code>df</code> 会指向新选择的表格。
      </p>
    </div>
  )
}
type Tab = 'results' | 'log' | 'variables' | 'files'
interface Props extends ResultProps {
  state?: Running
  stale: boolean
  active?: Dataset
  preview: () => void
  help: () => void
  jump: (n: number) => void
  report: () => void
}
export function Output({ state, stale, active, preview, help, jump, report, ...actions }: Props) {
  const [tab, switchTo] = useState<Tab>('results')
  const scroll = useRef<HTMLPreElement>(null)
  const result = state?.result
  const display = result?.output ?? []
  const files = result?.files ?? []
  const variables = result?.variables ?? []
  const error = result?.error
  const line = error?.line
  const hasText = state?.out || state?.err || error
  useEffect(() => {
    if (!state) switchTo('results')
    else if (state.status === 'working' || state.status === 'failed' || state.status === 'cancelled')
      switchTo('log')
    else switchTo(display.length ? 'results' : hasText ? 'log' : files.length ? 'files' : 'variables')
  }, [state?.status])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [state?.out, state?.err])
  const tabs = [
    ['results', state ? '结果' : '数据预览', display.length],
    ['log', '控制台', 0],
    ['variables', '变量', variables.length],
    ['files', '文件', files.length],
  ] as const
  return (
    <section className="lyp-output" aria-label="运行结果" data-python-output={state?.status ?? 'idle'}>
      <div className="lyp-strip lyp-tabs">
        {tabs.map(([value, name, count]) => (
          <button
            key={value}
            data-active={value === tab}
            aria-pressed={tab === value}
            onClick={() => switchTo(value)}
          >
            {name}
            {count > 0 ? <small>{count}</small> : value === 'log' && hasText ? <i /> : null}
          </button>
        ))}
      </div>
      {state && (
        <div className={'lyp-runtime ' + state.status} role="status">
          {state.status === 'working' ? <Spinner /> : <i />}
          <span>
            {state.status === 'complete'
              ? state.selected
                ? '片段已运行'
                : '执行完成'
              : state.status === 'failed'
                ? '运行出错'
                : state.status === 'cancelled'
                  ? '已停止'
                  : state.stage}
          </span>
          {stale && <small>内容已变更</small>}
          {!!result && <small>{result.elapsed.toLocaleString()} ms</small>}
        </div>
      )}
      <div className="lyp-output-body">
        {tab === 'results' && (
          <>
            {state?.research && <Summary snapshot={state.research} report={report} />}
            {state?.research && <Explorer report={state.research.report} output={display} />}
            {display.length ? (
              display.map((data, i) =>
                data.type === 'figure' ? (
                  <Figure key={i} figure={data} {...actions} />
                ) : (
                  <TableResult key={i} report={data} files={files} {...actions} />
                ),
              )
            ) : (
              <Preview data={active} preview={preview} help={help} />
            )}
            {hasText && (
              <button className="lyp-console-link" onClick={() => switchTo('log')}>
                <TerminalSquare size={15} />
                <span>{state?.out.trim().split(/\r?\n/)[0] || '查看控制台'}</span>
                <ArrowRight size={14} />
              </button>
            )}
          </>
        )}
        {tab === 'log' && (
          <div className="lyp-console">
            <pre ref={scroll} data-python-log="">
              {state?.out}
              {state?.err && <span className="danger">{state.err}</span>}
              {error && <span className="danger">{error.message}</span>}
              {!hasText && (
                <span className="subtle">
                  {state?.status === 'working' ? '等待输出…' : 'print() 的输出会显示在这里。'}
                </span>
              )}
            </pre>
            {line != null && !stale && (
              <button className="text-btn" onClick={() => jump(line)}>
                定位到第 {line} 行 <ArrowRight size={14} />
              </button>
            )}
          </div>
        )}
        {tab === 'variables' &&
          (variables.length ? (
            <Grid
              columns={['变量', '类型', '值或维度']}
              values={variables.map((row) => [row.name, row.type, row.value])}
            />
          ) : (
            <p className="lyp-empty">运行后可检查变量的类型、维度和数值。每次运行使用独立环境。</p>
          ))}
        {tab === 'files' && (
          <>
            {files.map((file) => (
              <div className="lyp-result-heading lyp-file" key={file.name}>
                <FileText size={15} />
                <div>
                  <strong title={file.name}>{file.name}</strong>
                  <small>{human(file.bytes.length)}</small>
                </div>
                <Transfer file={file} {...actions} />
              </div>
            ))}
            <p className="lyp-empty">
              <FolderDown size={18} />
              脚本写入 <code>output/</code> 的文件保留到下一次运行。需要留存的结果请及时保存。
            </p>
          </>
        )}
      </div>
    </section>
  )
}
