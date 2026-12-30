import { useEffect, useRef, useState } from 'react'
import { Columns2, ArrowLeft } from 'lucide-react'
import { scope, safeError, useStoreStatus } from '../../core/app'
import { isAndroid } from '../../platform'
import { Modal, Spinner, errorCaption } from '../../ui/primitives'
import { limits, type Sources, type Job, type Progress } from './model'
import Choose, { Library } from './Choose'
import Review from './Review'
import './compare.css'

export default function ComparePdf({
  initial,
  close,
  onLeave,
}: {
  initial: [File?, File?]
  close: () => void
  onLeave: () => void
}) {
  const [owner] = useState(scope)
  const [cap] = useState(() =>
    limits(isAndroid || matchMedia('(pointer:coarse) and (max-width:760px)').matches),
  )
  const [files, set] = useState<Sources>([
    { file: initial[0], range: '' },
    { file: initial[1], range: '' },
  ])
  const [session, display] = useState<Job>()
  const [issue, report] = useState('')
  const [notice, tell] = useState('')
  const [picker, pick] = useState<0 | 1>()
  const [progress, step] = useState<Progress>()
  const current = useRef<Job | undefined>(undefined)
  const top = useRef<HTMLDivElement>(null)
  const stop = useRef<AbortController | undefined>(undefined)
  const live = useRef(true)
  const end = useRef(onLeave)
  end.current = onLeave
  const busy = !!progress
  const linked = files.some((p) => p.file && initial.includes(p.file))
  useEffect(() => {
    if (busy || issue || notice) top.current?.closest('.modal-scroll')?.scrollTo({ top: 0 })
  }, [busy, issue, notice])
  useEffect(() => {
    live.current = true
    function clear() {
      live.current = false
      stop.current?.abort()
      current.current?.release()
      current.current = undefined
    }
    const leave = () => {
      clear()
      end.current()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    return () => {
      clear()
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }, [])
  function setFiles(data: Sources) {
    if (stop.current) return
    set(data)
    report('')
    tell('')
  }
  function back() {
    current.current?.release()
    current.current = undefined
    display(undefined)
    report('')
    tell('')
  }
  async function run(example: boolean) {
    if (stop.current) return
    const controller = (stop.current = new AbortController())
    const { signal } = controller
    const allowed = () =>
      live.current && !signal.aborted && owner === scope() && useStoreStatus.getState().ready
    const update = (p: Progress) => {
      if (allowed()) step(p)
    }
    report('')
    tell('')
    update({ label: example ? '在本机制作虚构练习材料' : '准备两版 PDF', current: 0, total: 0 })
    try {
      if (!allowed()) return
      if (example) {
        const study = await (await import('./sample')).example(signal)
        if (allowed()) {
          set(study)
          tell('已载入两份虚构材料，包含插页、文字变化、图片变更和删页。')
        }
      } else {
        const { inspect } = await import('./reader')
        if (!allowed()) return
        const value = await inspect(files, cap, signal, update)
        if (allowed()) {
          current.current = value
          display(value)
        } else value.release()
      }
    } catch (e) {
      if (live.current && scope() === owner) {
        if (signal.aborted) tell('已停止，保留所选文件和页码。')
        else report(safeError(e))
      }
    } finally {
      if (stop.current === controller) stop.current = undefined
      if (live.current) {
        step(undefined)
        if (signal.aborted) tell('已停止，保留所选文件和页码。')
      }
    }
  }
  function dismiss() {
    if (stop.current) stop.current.abort()
    else close()
  }
  if (session) return <Review owner={owner} job={session} back={back} exit={close} />
  return (
    <Modal
      title="两版 PDF 对照"
      hint="自动匹配对应页，查看增删页、文字和画面变化。"
      wide
      close={dismiss}
      extra="lypc lypc-setup"
      foot={
        <div className="lypc-footer">
          {busy ? (
            <button className="btn" onClick={dismiss}>
              停止
            </button>
          ) : (
            <>
              <button className="btn sm" onClick={close}>
                <ArrowLeft size={15} />
                文字对照
              </button>
              <button
                className="btn primary sm"
                disabled={!files[0].file || !files[1].file}
                onClick={() => void run(false)}
              >
                <Columns2 size={15} />
                开始核对
              </button>
            </>
          )}
        </div>
      }
    >
      <div ref={top} className="lypc-feedback">
        {errorCaption(issue)}
        {notice && (
          <p role="status" className="lypc-status">
            {notice}
          </p>
        )}
        {progress && (
          <div className="lypc-progress" role="status">
            <span>
              <Spinner />
              {progress.label}
              {progress.total ? ' · ' + progress.current + ' / ' + progress.total : ''}
            </span>
            <progress max={progress.total || 1} value={progress.total ? progress.current : undefined} />
          </div>
        )}
      </div>
      <Choose
        cap={cap}
        sources={files}
        update={setFiles}
        pick={pick}
        busy={busy}
        linked={linked}
        example={() => void run(true)}
      />
      {picker !== undefined && (
        <Library
          owner={owner}
          cap={cap}
          close={() => pick(undefined)}
          select={(file) => {
            const next: Sources = [...files]
            next[picker] = { file, range: '' }
            setFiles(next)
            pick(undefined)
          }}
        />
      )}
    </Modal>
  )
}
