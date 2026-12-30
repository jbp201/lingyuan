import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, FileCheck2, MapPin, RefreshCw, TriangleAlert } from 'lucide-react'
import { openStudio, patchThread, safeError, scope, threadById, useStoreStatus } from '../../core/app'
import type { Artifact, ChatEntry, Thread } from '../../core/types'
import { Modal, Spinner } from '../../ui/primitives'
import { formatBytes } from '../../shared/lan'
import type { OfficeIssue, OfficeReport } from '../check/contract'
import type { ExportLink } from './lane'
import './reports.css'

const formats = { document: 'DOCX', sheet: 'XLSX', slides: 'PPTX' }
const names = { checked: '核对范围内未发现异常', blocked: '导出还有问题', attention: '有细节需要确认' }

export default function ReviewExport({
  thread,
  entry,
  item,
}: {
  thread: Thread
  entry: ChatEntry
  item: Artifact
}) {
  const [open, show] = useState(false)
  const link = entry.exportLinks?.find((l) => l.version.id === item.id && l.version.kind === item.kind)
  if (!link || thread.origin || entry.origin || entry.windowTask) return null
  const report = link.report
  const generating = entry.state === 'running' || entry.state === 'review'
  const issues = report ? report.errors + report.warnings : 0
  const action = report ? '查看检查结果' : '导出检查'
  return (
    <>
      <button
        type="button"
        className="ly-revise-copy ly-export-action"
        aria-haspopup="dialog"
        title={generating && !report ? '任务结束后可在本机单独核查' : action}
        data-status={report?.status}
        disabled={generating && !report}
        onClick={() => show(true)}
      >
        {issues ? <TriangleAlert size={15} /> : <FileCheck2 size={15} />}
        {action}
        {issues > 0 && <small>{issues}</small>}
      </button>
      {open && (
        <Review
          key={link.version.digest}
          title={item.title}
          thread={thread.id}
          turn={entry.id}
          link={link}
          busy={generating}
          close={() => show(false)}
        />
      )}
    </>
  )
}

function Review({
  title,
  thread,
  turn,
  link,
  busy,
  close,
}: {
  title: string
  thread: string
  turn: string
  link: ExportLink
  busy: boolean
  close: () => void
}) {
  const [owner] = useState(scope)
  const [incarnation] = useState(useStoreStatus.getState)
  const [running, set] = useState(true)
  const [failure, alert] = useState('')
  const [stale, flag] = useState(false)
  const active = useRef<AbortController | null>(null)
  const { version, report } = link
  const linked = () => {
    if (owner !== scope() || useStoreStatus.getState() !== incarnation) return false
    const t = threadById(thread)
    const m = t?.entries.find((x) => x.id === turn)
    return (
      !!m &&
      !m.windowTask &&
      !m.origin &&
      !t?.origin &&
      !!m.artifacts?.some((x) => x.id === version.id && x.kind === version.kind) &&
      !!m.exportLinks?.some(
        (x) => x.version.digest === version.digest && x.version.id === version.id && x.key === link.key,
      )
    )
  }
  const exit = () => {
    active.current?.abort()
    active.current = null
    close()
  }
  const run = async (action: 'verify' | 'open' | 'check', issue?: OfficeIssue) => {
    if (active.current || !linked()) return
    const ctl = new AbortController()
    const current = () => active.current === ctl && !ctl.signal.aborted && linked()
    const after = () => {
      if (active.current === ctl) active.current = null
    }
    active.current = ctl
    set(true)
    alert('')
    try {
      const { recheckOffice, checkOfficeLocation } = await import('../check')
      if (!current()) return
      if (action === 'check') {
        if (busy) throw Error('请等待本轮生成结束。')
        const reviewed = await recheckOffice(owner, version, ctl.signal)
        if (!current()) return
        patchThread(thread, (t) => ({
          entries: t.entries.map((row) =>
            row.id === turn
              ? {
                  ...row,
                  exportLinks: row.exportLinks?.map((x) =>
                    x.version.id === version.id && x.version.digest === version.digest
                      ? { ...x, report: reviewed.report, checkedAt: Date.now(), via: 'local' as const }
                      : x,
                  ),
                }
              : row,
          ),
        }))
      } else {
        const target = await checkOfficeLocation(owner, version, issue?.locator, ctl.signal)
        if (!current()) return
        if (action === 'open') {
          exit()
          openStudio(target)
          return
        }
      }
      flag(false)
    } catch (e) {
      if (!current()) return
      if (action === 'verify' || action === 'open') flag(true)
      alert(safeError(e))
    } finally {
      if (current()) set(false)
      after()
    }
  }
  useEffect(() => {
    void run(report ? 'verify' : 'check')
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [owner, thread, turn, version.digest])
  if (!linked()) return null
  return (
    <Modal
      title="导出检查"
      hint={formats[version.kind] + ' · ' + title}
      close={exit}
      extra="ly-export-sheet"
      foot={
        <>
          <button
            className="btn"
            type="button"
            disabled={busy || running}
            onClick={() => void run('check')}
          >
            <RefreshCw size={15} />
            重新检查
          </button>
          <button className="btn primary" type="button" onClick={exit}>
            完成
          </button>
        </>
      }
    >
      {running && (
        <div className="loading" role="status">
          <Spinner />
          {report ? '正在核对作品版本…' : '正在本机生成并检查导出文件…'}
        </div>
      )}
      {failure && (
        <p role="alert" className="alert-panel">
          {failure}
        </p>
      )}
      {report && !running && (
        <Result
          report={report}
          previous={stale || !!failure}
          target={(issue) => void run('open', issue)}
          checked={link.checkedAt}
        />
      )}
      <div className="ly-check-tail">此处检查生成时的默认版本，不改原件，不请求模型。</div>
    </Modal>
  )
}

function Result({
  report,
  previous,
  target,
  checked,
}: {
  report: OfficeReport
  previous: boolean
  target: (issue?: OfficeIssue) => void
  checked?: number
}) {
  const Mark = report.status === 'checked' ? CheckCircle2 : TriangleAlert
  const count = report.errors + report.warnings
  return (
    <div className="ly-export-report" data-previous={previous}>
      <div className="ly-check-head" data-status={report.status}>
        <Mark size={20} aria-hidden />
        <div>
          <strong>{previous ? '仅供回看的上次结果' : names[report.status]}</strong>
          <small>
            {[
              checked ? new Date(checked).toLocaleString('zh-CN', { hour12: false }) : '',
              report.bytes ? formatBytes(report.bytes) : '',
              report.errors ? report.errors + ' 项错误' : '',
              report.warnings ? report.warnings + ' 项提醒' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
      </div>
      {!!report.metrics.length && (
        <dl aria-label="文件检查数据">
          {report.metrics.map((m, i) => (
            <div key={i}>
              <dt>{m.label}</dt>
              <dd>
                {m.value.toLocaleString('zh-CN')}
                {m.unit || ''}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {!!report.issues.length && (
        <ol className="ly-check-issues" aria-label="需要核对的位置">
          {report.issues.map((issue, i) => (
            <li key={i}>
              <div>
                <b data-level={issue.severity}>
                  {issue.severity === 'error' ? '错误' : '提醒'}
                  {issue.address ? ' · ' + issue.address : ''}
                </b>
                <p>{issue.message}</p>
              </div>
              {issue.locator && !previous && (
                <button
                  className="text-btn"
                  type="button"
                  title={'定位到' + (issue.address || '作品')}
                  onClick={() => target(issue)}
                >
                  <MapPin size={15} />
                  定位
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      {count > report.issues.length && <small>当前列出前 {report.issues.length} 项。</small>}
      <p className="footnote">{report.note}</p>
      {!previous && (
        <button type="button" className="text-btn" onClick={() => target()}>
          打开这份作品
        </button>
      )}
    </div>
  )
}
