import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, ChevronRight, FileCode2, RefreshCw } from 'lucide-react'
import { safeError, useStoreStatus } from '../../core/app'
import { useCode } from '../../core/workspace'
import { Modal, Spinner } from '../../ui/primitives'
import { taskPosition, type TaskRecordProps } from './origin'
import { reviewSession, type Session } from './navigation'
import type { Diagnostic } from './versions'
import type { Review } from './preview'
import './locations.css'

const noChanges = () => () => {}
const caption = {
  match: '当前源码与任务结束后的保存版一致。',
  changed: '保存版已变化。旧行列可能已指向别处。',
  unknown: '没有可比的版本记录。旧行列仅供参考。',
}
function ReviewSource({ session, close }: { session: Session; close: () => void }) {
  const { issue } = session
  const [review, show] = useState<Review>()
  const [failure, fail] = useState('')
  const [busy, wait] = useState(!session.legacy)
  const inflight = useRef(false)
  const box = useRef<HTMLDivElement>(null)
  const focus = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const host = box.current,
      point = focus.current
    if (!host || !point || host.scrollHeight <= host.clientHeight) return
    host.scrollTop +=
      point.getBoundingClientRect().top -
      host.getBoundingClientRect().top -
      (host.clientHeight - point.offsetHeight) / 2
  }, [review])
  async function run(jump = false) {
    if (inflight.current || !session.live()) return
    inflight.current = true
    wait(true)
    fail('')
    try {
      if (jump && review) {
        await session.open(review)
        close()
        return
      }
      const found = await session.read()
      if (session.live()) show(found)
    } catch (error) {
      if (session.live()) {
        show(undefined)
        fail(safeError(error))
      }
    } finally {
      inflight.current = false
      if (session.live()) wait(false)
    }
  }
  useEffect(() => {
    // Leave all older unbound records idle until the user explicitly
    // chooses the named project. New previews follow the location click.
    if (session.legacy) return
    const timer = window.setTimeout(() => void run(), 0)
    return () => clearTimeout(timer)
  }, [session])
  return (
    <Modal
      title="核对诊断位置"
      hint={'当前项目 · ' + session.project}
      close={close}
      extra="ly-task-location"
      wide
      foot={
        <>
          <button type="button" className="btn" onClick={close}>
            取消
          </button>
          {review ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={(e) => {
                if (e.nativeEvent.isTrusted) void run(true)
              }}
            >
              <ArrowUpRight size={15} />
              {review.status === 'match' ? '在编程台定位' : '已核对，按旧行列定位'}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={(e) => {
                if (e.nativeEvent.isTrusted) void run()
              }}
            >
              {busy ? <Spinner /> : failure ? <RefreshCw size={15} /> : <FileCode2 size={15} />}
              {failure ? '重新核对保存版' : '查看当前保存版'}
            </button>
          )}
        </>
      }
    >
      <div className="ly-task-point">
        <bdi dir="ltr">{issue.path}</bdi>
        <strong>
          第 {issue.line} 行 · 第 {issue.column} 列{issue.code ? ' · ' + issue.code : ''}
        </strong>
      </div>
      <div className="ly-task-attempt">
        <code>{session.task}</code>
        <span>{session.retry ? '当前查看较早的记录' : session.failed ? '当时未通过' : '当时退出码 0'}</span>
        {session.retry && <span>{session.retry}</span>}
      </div>
      {busy && !review && (
        <div role="status" className="loading">
          <Spinner />
          正在本机核对…
        </div>
      )}
      {failure && (
        <p role="alert" className="alert-panel">
          {failure}
        </p>
      )}
      {session.legacy && !review && !busy && !failure && (
        <p className="ly-task-notice">
          这条旧记录没有项目版本凭据。请先核对上方项目和相对路径，只查看当前已授权项目的同名文件。
        </p>
      )}
      {review && (
        <>
          <p className="ly-task-notice" data-same={review.status === 'match'}>
            {caption[review.status]}
          </p>
          <div
            className="ly-task-source"
            ref={box}
            role="region"
            aria-label="当前已保存的源码片段"
            tabIndex={0}
            dir="ltr"
          >
            {review.lines.map((row) => (
              <div key={row.line} data-focus={row.mark !== undefined}>
                <b>{row.line}</b>
                <code>
                  {row.croppedLeft ? '…' : ''}
                  {row.left}
                  {row.mark !== undefined && <mark ref={focus}>{row.mark || '行尾'}</mark>}
                  {row.right}
                  {row.croppedRight ? '…' : ''}
                </code>
              </div>
            ))}
          </div>
          <p className="footnote">
            位置来自当时的输出，未重新运行任务。列号从 1 开始，按 UTF-16 计算。源码仅在本机显示。
          </p>
        </>
      )}
    </Modal>
  )
}

export default function Locations(props: TaskRecordProps & { issues: Diagnostic[] }) {
  const { thread, entry, step, issues } = props
  const [session, select] = useState<Session>()
  const [error, fail] = useState('')
  const release = useRef<() => void>(undefined)
  const owner = useStoreStatus((s) => (s.ready ? s.scope : undefined))
  const work = useCode((s) => (owner && s.owner === owner ? s.workspace : null))
  const ready = useSyncExternalStore(work?.subscribe ?? noChanges, () => {
    if (
      work?.desktop &&
      work.project?.kind === 'desktop' &&
      work.project.id === thread.workspace?.id &&
      !work.getState().opening
    )
      return work.project.lease
  })
  useEffect(
    () => () => {
      release.current?.()
      release.current = undefined
    },
    [work, ready, step],
  )
  function close() {
    release.current?.()
    release.current = undefined
    select(undefined)
  }
  function open(index: number) {
    if (release.current) return
    fail('')
    try {
      const next = reviewSession(props, index)
      release.current = next.watch(close)
      select(next)
    } catch (e) {
      fail(safeError(e))
    }
  }
  const settled = entry.state === 'done' || entry.state === 'failed'
  const active = issues.map((_, i) => !!ready && !!taskPosition(props, i))
  const note = !ready
    ? '请先在原电脑打开关联项目。'
    : !settled
      ? '请在本轮结束后核对位置。'
      : !active.some(Boolean)
        ? step.taskFiles && step.taskFiles.project !== thread.workspace?.id
          ? '项目关联已改变，请回到原项目核对。'
          : '没有可在本项目核对的源码位置。'
        : !step.taskFiles
          ? '旧记录未留版本，请先核对当前项目。'
          : '点选历史位置，在本机核对当前保存版。'

  return (
    <>
      <ul aria-label="任务报告的位置">
        {issues.map((issue, index) => {
          const position = issue.path + ':' + issue.line + ':' + issue.column
          const content = (
            <>
              <code dir="ltr">{position}</code>
              {issue.code && <small>{issue.code}</small>}
            </>
          )
          return (
            <li key={index}>
              {active[index] ? (
                <button
                  type="button"
                  className="ly-task-spot"
                  title={'核对 ' + position}
                  aria-label={'核对 ' + position + (issue.code ? ' ' + issue.code : '')}
                  onClick={(e) => {
                    if (!e.nativeEvent.isTrusted) return
                    const selected = window.getSelection()
                    if (selected && !selected.isCollapsed && selected.containsNode(e.currentTarget, true))
                      return
                    open(index)
                  }}
                >
                  {content}
                  <ChevronRight size={15} />
                </button>
              ) : (
                content
              )}
            </li>
          )
        })}
      </ul>
      <small>{note}</small>
      {error && (
        <p role="alert" className="ly-task-error">
          {error}
        </p>
      )}
      {session &&
        session.live() &&
        createPortal(<ReviewSource session={session} close={close} />, document.body)}
    </>
  )
}
