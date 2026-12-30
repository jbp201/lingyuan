import { useEffect, useRef, useState } from 'react'
import { FileCheck2, RefreshCw, TriangleAlert } from 'lucide-react'
import { openStudio, patchThread, safeError, scope, threadById, useStoreStatus } from '../../core/app'
import type { Artifact, ChatEntry, Thread } from '../../core/types'
import { Modal, Spinner } from '../../ui/primitives'
import { Result } from './Result'
import type { OfficeIssue } from '../check/contract'
import type { ExportLink } from './lane'

const formats = { document: 'DOCX', sheet: 'XLSX', slides: 'PPTX' }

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
