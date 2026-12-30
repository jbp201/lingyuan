import { useEffect, useRef, useState } from 'react'
import {
  ChartColumn,
  ChevronLeft,
  FileSpreadsheet,
  FlaskConical,
  History,
  LockKeyhole,
  Upload,
} from 'lucide-react'
import { safeError, ui, when } from '../../core/app'
import { Modal, Row, Spinner } from '../../ui/primitives'
import type { StudioSummary } from '../../studio/contract'
import { classroom } from '../research/analysis'
import { maxBytes } from '../data'
import { analysisFiles, maxFields, maxName, maxTables } from './context'
import type { AnalysisPickerProps } from './contracts'
import { checkNames, chosenFile, fromFile, fromWorkbook, type SelectedSheet } from './selection'
import { current, savedAnalyses, type AnalysisCard } from './archive'
import { ResultDialog } from './Result'
import './agent.css'

type Source = { tables: SelectedSheet[]; example: boolean; title: string }
type Options = AnalysisPickerProps & { source: Source; back: () => void }
function Selection({ source, scope: owner, choose, close, back, file, workbookId }: Options) {
  const [index, select] = useState(0)
  const table = source.tables[index]
  const all = table.columns.map((_, i) => i)
  const [selected, mark] = useState(() => all.slice(0, maxFields))
  const [aliases, rename] = useState(table.columns)
  const [hidden, hide] = useState(false)
  const [share, permit] = useState(false)
  const [error, issue] = useState('')
  const names = selected.map((i, n) => (hidden ? '字段' + (n + 1) : aliases[i].trim()))
  const problem = checkNames(names)
  const formulaErrors = selected.reduce((count, i) => count + (table.formulaErrors?.[i] ?? 0), 0)
  const change = (index: number) => {
    const next = source.tables[index]
    select(index)
    mark(next.columns.slice(0, maxFields).map((_, i) => i))
    rename(next.columns)
    permit(false)
    issue('')
  }
  function attach() {
    try {
      const attachment = chosenFile(owner, table, selected, names, share, source.example)
      const view = ui()
      const existing = file || workbookId || !['thread', 'home'].includes(view.page) ? [] : view.attachments
      const tables = analysisFiles(existing)
      if (existing.length !== tables.length) throw new Error('请移除普通附件，再单独添加本机分析表。')
      if (tables.length >= maxTables) throw new Error('一次最多选择 ' + maxTables + ' 张本机分析表。')
      if (attachment.size + tables.reduce((sum, v) => sum + v.size, 0) > maxBytes)
        throw new Error('所选表格合计超过 8 MiB，请减少列数或分次分析。')
      choose(attachment)
    } catch (e) {
      issue(safeError(e))
    }
  }
  return (
    <Modal
      title="选取本机分析列"
      hint="首行是列名。表头会发给模型，请先核对，必要时改名。"
      close={close}
      wide
      extra="lya-modal"
      foot={
        <>
          <button className="btn" onClick={back}>
            <ChevronLeft size={15} />
            换表
          </button>
          <button
            className="btn primary"
            data-analysis-attach=""
            onClick={attach}
            disabled={!!problem || table.rows === 0}
          >
            <ChartColumn size={16} />
            选用 {selected.length} 列
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="lya-source-line">
          <FileSpreadsheet size={19} />
          <strong>{source.title}</strong>
          <span>{table.rows.toLocaleString()} 行</span>
        </div>
        {source.tables.length > 1 && (
          <label className="field">
            <span>工作表</span>
            <select aria-label="分析工作表" value={index} onChange={(e) => change(Number(e.target.value))}>
              {source.tables.map((sheet, i) => (
                <option key={i} value={i}>
                  {sheet.name.replace(/\.csv$/i, '')} · {sheet.rows} 行
                </option>
              ))}
            </select>
          </label>
        )}
        {source.example && (
          <p className="lya-info">合成课堂示例，仅用于熟悉分析流程，不能作为真实研究结论。</p>
        )}
        <div className="lya-options">
          <button className="text-btn" onClick={() => mark(selected.length ? [] : all.slice(0, maxFields))}>
            {selected.length ? '取消全选' : all.length > maxFields ? '选前 ' + maxFields + ' 列' : '全选'}
          </button>
          <button
            className="text-btn"
            disabled={!table.numeric.length}
            onClick={() =>
              mark(all.filter((i) => table.numeric.includes(table.columns[i])).slice(0, maxFields))
            }
          >
            只选数值列
          </button>
          <label>
            <input type="checkbox" checked={hidden} onChange={(e) => hide(e.target.checked)} />
            列名匿名化
          </label>
        </div>
        <div className="lya-columns" key={index}>
          {table.columns.map((name, i) => {
            const at = selected.indexOf(i)
            const label = hidden ? (at < 0 ? '未选中' : names[at]) : aliases[i]
            return (
              <div key={i} className="lya-column" data-selected={at >= 0}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={'选择列 ' + name}
                    checked={at >= 0}
                    disabled={at < 0 && selected.length >= maxFields}
                    onChange={() =>
                      mark(
                        at < 0
                          ? [...selected, i].sort((a, b) => a - b)
                          : selected.filter((value) => value !== i),
                      )
                    }
                  />
                  <span>{i + 1}</span>
                </label>
                <input
                  className="input"
                  aria-label={'第 ' + (i + 1) + ' 列发送名称'}
                  value={label}
                  maxLength={maxName}
                  disabled={hidden || at < 0}
                  onChange={(e) => rename(aliases.map((v, j) => (i === j ? e.target.value : v)))}
                />
                <small title={name}>
                  {name !== label ? name + ' · ' : ''}本机预览　
                  {table.preview
                    .slice(0, 3)
                    .map((row) => row[i]?.slice(0, 32) || '空')
                    .join(' / ')}
                </small>
              </div>
            )
          })}
        </div>
        <small className="lya-muted">
          最多 {maxFields} 列。模型先收到这 {names.length}{' '}
          个列名和行数。原始值留在设备，空白或重名表头会自动编号。
        </small>
        {formulaErrors > 0 && (
          <p className="lya-info">
            所选列包含 {formulaErrors}{' '}
            个无法计算的公式。错误标记保留为文本，数值分析会排除这些值，请先核对源表。
          </p>
        )}
        <label className="lya-share" data-share={share}>
          <input
            type="checkbox"
            checked={share}
            onChange={(e) => permit(e.target.checked)}
            aria-label="允许回传汇总"
          />
          <span>
            <b>允许模型解读数值汇总</b>
            <small>
              {share
                ? '批准分析后，会发送所选统计量和计数。小样本也可能被识别，审批时请核对返回范围。'
                : '当前仅在本机查看结果。模型只会知道分析成功或失败。'}
            </small>
          </span>
        </label>
        <p className="lya-muted">
          选用会保存本机加密快照并切至执行模式，不立即分析。发出问题后，仍需确认每一次运行。
        </p>
        {(problem || error) && (
          <p role="alert" className="alert-panel">
            {problem || error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function AnalysisPicker(props: AnalysisPickerProps) {
  const { scope: owner, close, file, workbookId } = props
  const [source, set] = useState<Source>()
  const [busy, wait] = useState(false)
  const [error, issue] = useState('')
  const [books, list] = useState<StudioSummary[]>()
  const [recent, shelf] = useState<AnalysisCard[]>()
  const [open, view] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const revision = useRef(0)
  function back() {
    revision.current++
    set(undefined)
    list(undefined)
    shelf(undefined)
    issue('')
    wait(false)
  }
  async function load<T>(work: () => Promise<T>, ready: (value: T) => void) {
    const attempt = ++revision.current
    wait(true)
    issue('')
    try {
      const result = await work()
      if (attempt !== revision.current) return
      current(owner)
      ready(result)
    } catch (e) {
      if (attempt === revision.current) issue(safeError(e))
    } finally {
      if (attempt === revision.current) wait(false)
    }
  }
  const ready = (incoming: Source) => {
    if (!incoming.tables.some((table) => table.rows))
      throw new Error('请选用带表头且至少有一行记录的表格。')
    set(incoming)
  }
  const pick = (f: File) =>
    load(async () => ({ tables: await fromFile(f), title: f.name, example: false }), ready)
  const book = (id: string, title?: string) =>
    load(async () => {
      const tables = await fromWorkbook(owner, id)
      return { tables, title: title || tables[0].name, example: false }
    }, ready)
  const archive = () => load(() => savedAnalyses(owner), shelf)
  useEffect(() => {
    if (file) void pick(file)
    else if (workbookId) void book(workbookId)
    return () => {
      revision.current++
    }
  }, [file, workbookId, owner])
  if (source) return <Selection {...props} source={source} back={back} />
  return (
    <Modal
      title={books ? '选择已有工作簿' : recent ? '本机分析项目' : '本机分析表格'}
      close={close}
      extra="lya-modal"
      hint={
        recent ? '保存在本账号的分析快照。打开项目不会重新执行代码。' : '只读取你选中的文件，原表保持不变。'
      }
    >
      <div className="form-stack">
        {(books || recent) && (
          <button className="text-btn" onClick={back}>
            <ChevronLeft size={14} />
            返回数据来源
          </button>
        )}
        {busy ? (
          <div className="lya-busy">
            <Spinner />
            正在读取本机资料
          </div>
        ) : books ? (
          books.length ? (
            <div className="group-list">
              {books.map((item) => (
                <Row
                  key={item.id}
                  icon={FileSpreadsheet}
                  title={item.title}
                  note={item.preview}
                  onClick={() => void book(item.id, item.title)}
                />
              ))}
            </div>
          ) : (
            <p>尚无已保存的灵元工作簿。</p>
          )
        ) : recent ? (
          recent.length ? (
            <div className="group-list">
              {recent.map((item) => (
                <Row
                  key={item.id}
                  icon={ChartColumn}
                  title={item.title}
                  note={when(item.at) + ' · ' + item.rows + ' 行' + (item.example ? ' · 合成示例' : '')}
                  onClick={() => view('python:' + item.id)}
                />
              ))}
            </div>
          ) : (
            <p>批准并完成分析后，可在这里打开结果和复跑副本。</p>
          )
        ) : (
          <>
            <input
              ref={input}
              type="file"
              hidden
              accept=".csv,.tsv,.xlsx"
              onChange={(e) => {
                const chosen = e.currentTarget.files?.[0]
                if (chosen) void pick(chosen)
                e.currentTarget.value = ''
              }}
            />
            <div className="group-list">
              <Row
                icon={Upload}
                title="选取本机文件"
                note="CSV、TSV 或 XLSX · 12 MiB 以内"
                onClick={() => input.current?.click()}
              />
              <Row
                icon={FileSpreadsheet}
                title="已有灵元工作簿"
                note="选择一张工作表，使用公式的计算结果"
                onClick={() =>
                  void load(async () => {
                    const { listStudioItems } = await import('../../studio/library')
                    return (await listStudioItems(owner)).filter((item) => item.kind === 'sheet')
                  }, list)
                }
              />
              <Row
                icon={History}
                title="本机分析项目"
                note="查看已保存的结果、代码和复跑副本"
                onClick={() => void archive()}
              />
            </div>
            <div className="lya-info">
              <LockKeyhole size={15} />
              原始行不发给模型。下一步先选列，执行前再审批。XLSX 只读可见工作表，含公式时需已保存计算结果。
            </div>
            <details className="lya-practice">
              <summary>练习</summary>
              <div className="group-list">
                <Row
                  icon={FlaskConical}
                  title="合成课堂示例"
                  note="14 行模拟前后测，可练习配对分析或线性回归"
                  onClick={() =>
                    set({ tables: [classroom()], example: true, title: '课堂示例 · 模拟阅读训练' })
                  }
                />
              </div>
            </details>
          </>
        )}
        {error && (
          <p role="alert" className="alert-panel">
            {error}
          </p>
        )}
      </div>
      {open && (
        <ResultDialog
          scope={owner}
          reference={open}
          close={() => view(undefined)}
          navigate={close}
          removed={() => void archive()}
        />
      )}
    </Modal>
  )
}
