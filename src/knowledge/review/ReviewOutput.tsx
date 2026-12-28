import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, Download, FileText, LoaderCircle, Table2 } from 'lucide-react'
import { errorText } from '../../studio/model'
import { Dialog, ErrorLine } from '../ui'
import { issues } from './audit'
import { fields, type Review, type WorkspaceProps } from './model'
import { countChecked, included, outline, output, type Destination } from './output'
import { verify, type Verification } from './verify'

const stamp = (state: Verification) =>
  JSON.stringify([[...state.records].map(([id, record]) => [id, record.current]), [...state.proofs]])
export function ReviewOutput({
  api,
  review,
  edit,
  close,
}: {
  api: WorkspaceProps
  review: Review
  edit: (id: string) => void
  close: () => void
}) {
  const [kind, choose] = useState<Destination>('sheet')
  const [quotes, include] = useState(false)
  const [screening, log] = useState(false)
  const [progress, wait] = useState('正在核对…')
  const [state, show] = useState<Verification>()
  const [success, done] = useState('')
  const [error, fail] = useState('')
  const [writing, setWriting] = useState(false)
  const active = useRef<AbortController | null>(null)
  const rows = useMemo(() => included(review), [review])
  const options = { quotes, screening }
  const current = useMemo(
    () => (state && kind === 'document' ? outline(review, state, { quotes, screening }) : undefined),
    [review, state, quotes, screening, kind],
  )
  async function run(file?: boolean) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    fail('')
    done('')
    try {
      wait('正在回查材料')
      const check = await verify({ scope: api.scope, notes: api.notes, signal, progress: wait }, rows)
      if (signal.aborted) return
      show(check)
      if (file === undefined) return
      if (!state || stamp(state) !== stamp(check))
        throw new Error('来源或摘录核对结果发生变化，请先复核最新提示。')
      wait('正在生成成果')
      setWriting(true)
      await output(api, review, check, options, kind, file)
      if (file) done('已保存到本机。')
    } catch (e) {
      if (!signal.aborted) fail(errorText(e))
    } finally {
      if (active.current === controller) {
        wait('')
        setWriting(false)
        active.current = null
      }
    }
  }
  useEffect(() => {
    if (rows.length) void run()
    else wait('')
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [rows])
  const disabled = !!progress || !state || !rows.length
  const checks = state
    ? rows.map((row) => ({ row, items: issues(row, state) })).filter((x) => x.items.length)
    : []
  const dismiss = () => {
    if (!writing) close()
  }
  return (
    <Dialog
      title="核验与输出"
      wide
      close={dismiss}
      footer={
        <>
          {!!api.saveFile && (
            <button className="btn" disabled={disabled} onClick={() => void run(true)}>
              <Download size={16} />
              保存 {kind === 'sheet' ? 'XLSX' : 'DOCX'}
            </button>
          )}
          <button className="btn primary" disabled={disabled} onClick={() => void run(false)}>
            在办公区编辑 <ArrowRight size={16} />
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="switch-tabs">
          <button
            data-active={kind === 'sheet'}
            disabled={writing}
            onClick={() => {
              choose('sheet')
              done('')
            }}
          >
            <Table2 size={15} /> Excel 矩阵
          </button>
          <button
            data-active={kind === 'document'}
            disabled={writing}
            onClick={() => {
              choose('document')
              done('')
            }}
          >
            <FileText size={15} /> Word 提纲
          </button>
        </div>
        {!rows.length && <p className="lyr-note">请先将准备采用的题录或资料标记为「纳入」。</p>}
        {progress && (
          <p role="status" className="row lyr-caption">
            <LoaderCircle className="spin" size={16} />
            {progress}
          </p>
        )}
        <ErrorLine message={error} />
        {!!success && (
          <p className="success row" role="status">
            <CheckCircle2 size={15} />
            {success}
          </p>
        )}
        {state && (
          <>
            <div className="lyr-facts">
              <div>
                <strong>{rows.length}</strong>
                <span>纳入记录</span>
              </div>
              <div>
                <strong>{countChecked(review, state)}</strong>
                <span>可回查字段</span>
              </div>
              <div>
                <strong>{state.stale}</strong>
                <span>失效或不可访问</span>
              </div>
            </div>
            <p className="lyr-note">
              {kind === 'sheet'
                ? '保留纳入记录中填写的全部字段，并将检查结果分表列出。未核对的记录也会显示。'
                : '提纲按主题归组。只将已人工确认、仍能回查原句的字段写入相应段落。其余留作待复核项。'}
              原文匹配只说明摘录位置可回查，不能证明论断正确。
            </p>
            <div className="stack">
              <label className="lyr-check">
                <input
                  type="checkbox"
                  disabled={writing}
                  checked={quotes}
                  onChange={(e) => include(e.target.checked)}
                />
                {kind === 'sheet' ? '附上仍可定位的摘录原文（包括辅助材料）' : '附上可用于提纲的摘录原文'}
              </label>
              {kind === 'sheet' && (
                <label className="lyr-check">
                  <input
                    type="checkbox"
                    disabled={writing}
                    checked={screening}
                    onChange={(e) => log(e.target.checked)}
                  />
                  附全部筛选记录，含未纳入的题名和排除理由
                </label>
              )}
            </div>
            {current ? (
              <details className="lyr-output-view" open>
                <summary>提纲预览 · {current.references.length} 条正式题录</summary>
                <textarea
                  className="input"
                  readOnly
                  rows={9}
                  value={current.text}
                  aria-label="综述提纲预览"
                />
              </details>
            ) : (
              <div className="lyr-output-view">
                <strong>工作簿结构</strong>
                <p>研究提取矩阵 · 逐条证据 · 核查清单 · 范围与口径{screening ? ' · 筛选记录' : ''}</p>
                <small>
                  矩阵包含题名、作者、年份、期刊、DOI、主题、{Object.values(fields).join('、')}及证据位置。
                </small>
              </div>
            )}
            {checks.length > 0 && (
              <details className="lyr-output-view">
                <summary>查看 {checks.length} 条待核对的记录</summary>
                {checks.map(({ row, items }) => (
                  <button className="lyr-fix" key={row.id} disabled={writing} onClick={() => edit(row.id)}>
                    <strong>{row.label}</strong>
                    <span>{items.join('。')}</span>
                  </button>
                ))}
              </details>
            )}
            <small className="lyr-caption">
              核查时间　{new Date(state.time).toLocaleString('zh-CN')}
              。输出时会再次核查。请自行确认摘录的引用范围和使用权限。
            </small>
          </>
        )}
      </div>
    </Dialog>
  )
}
