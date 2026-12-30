import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { RefreshCw } from 'lucide-react'
import type { Draft } from '../../studio/session'
import type { StudioLocator } from '../../studio/contract'
import { changeEvent } from '../../studio/library'
import { Modal, Spinner } from '../../ui/primitives'
import type { OfficeIssue, OfficeReport } from '../check/contract'
import { Result } from '../verification/Result'
import { inspectSaved, locateSaved, LocalCheckError } from './saved'

type Props = {
  draft: Draft
  requested?: number
  close: () => void
  locate: (locator: StudioLocator) => void
}

export default function EditorCheck({ draft, requested, close, locate }: Props) {
  const { work, status } = useSyncExternalStore(draft.subscribe, draft.read)
  const current = useRef<AbortController | null>(null)
  const [report, show] = useState<OfficeReport>()
  const [busy, setBusy] = useState('')
  const [error, fail] = useState('')
  const format = work.kind === 'document' ? 'DOCX' : work.kind === 'sheet' ? 'XLSX' : 'PPTX'
  const title = Array.from(work.title)
  const ready = status === 'ready'

  function stop() {
    current.current?.abort()
    current.current = null
  }
  function exit() {
    stop()
    close()
  }
  async function run(issue?: OfficeIssue) {
    if (current.current || !ready) return
    const task = new AbortController()
    current.current = task
    fail('')
    setBusy(issue ? '正在核对保存版本…' : '正在本机生成并检查 ' + format + '…')
    try {
      if (issue && report) {
        const location = await locateSaved(draft, work, report, issue, task.signal)
        if (task.signal.aborted) return
        locate(location)
        exit()
      } else {
        const result = await inspectSaved(draft, work, task.signal)
        if (!task.signal.aborted) show(result)
      }
    } catch (e) {
      if (!task.signal.aborted)
        fail(
          e instanceof LocalCheckError ? e.message : '无法完成本机检查。请确认作品仍在当前空间并已保存。',
        )
    } finally {
      if (current.current === task) {
        current.current = null
        setBusy('')
      }
    }
  }

  useEffect(() => {
    const changed = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.scope !== draft.scope || detail.id !== work.id || draft.read().status !== 'ready') return
      stop()
      setBusy('')
      fail('作品已在别处更新或移除。请返回编辑器核对后再检查。')
    }
    window.addEventListener(changeEvent, changed)
    window.addEventListener('lingyuan:scope-leave', exit)
    window.addEventListener('lingyuan:sign-out', exit)
    // A single explicit menu action checks the saved version already on screen.
    // Finishing a pending save or making another edit never starts a new job.
    if (ready && requested === work.revision) void run()
    return () => {
      stop()
      window.removeEventListener(changeEvent, changed)
      window.removeEventListener('lingyuan:scope-leave', exit)
      window.removeEventListener('lingyuan:sign-out', exit)
    }
  }, [draft, requested])

  const previous = !!report && (!ready || work.revision !== report.version.revision || !!error)
  const savedWhileOpen = !busy && ready && !report && !error
  return createPortal(
    <Modal
      title="检查导出"
      hint={format + ' · ' + (title.length > 48 ? title.slice(0, 47).join('') + '…' : work.title)}
      extra="ly-export-sheet"
      close={exit}
      foot={
        <>
          {!busy && ready && (report || error) && (
            <button className="btn" type="button" onClick={() => void run()}>
              <RefreshCw size={15} />
              重新检查
            </button>
          )}
          <button className={savedWhileOpen ? 'btn' : 'btn primary'} type="button" onClick={exit}>
            {busy ? '取消' : ready && report && !previous ? '完成' : '返回编辑器'}
          </button>
          {savedWhileOpen && (
            <button className="btn primary" type="button" onClick={() => void run()}>
              检查已保存版本
            </button>
          )}
        </>
      }
    >
      {busy ? (
        <div className="loading" role="status">
          <Spinner />
          {busy}
        </div>
      ) : (
        <>
          {!ready && (
            <p role="status" className="footnote">
              {status === 'error'
                ? '当前修改尚未保存。请返回编辑器查看原因，解决后点「重试」，保存成功后再检查。'
                : '正在等待编辑器保存。完成后可检查已保存版本。'}
            </p>
          )}
          {error && (
            <p role="alert" className="alert-panel">
              {error}
            </p>
          )}
          {report && <Result report={report} previous={previous} target={run} embedded />}
          {savedWhileOpen && <p role="status">已保存到本机，可以检查当前版本。</p>}
        </>
      )}
      <div className="ly-check-tail">本机检查默认导出，不另存，不请求模型。</div>
    </Modal>,
    document.body,
  )
}
