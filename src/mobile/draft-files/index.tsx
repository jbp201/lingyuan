import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { show, threadById, ui, useData, useStoreStatus, useUI } from '../../core/app'
import type { Attachment } from '../../core/types'
import { isAndroid } from '../../platform'
import { formatBytes } from '../../shared/lan'
import { MaterialChip } from '../../ui/Materials'
import { Modal } from '../../ui/primitives'
import './files.css'

type Props = { files: Attachment[]; execute: boolean; loading: boolean; remote: boolean }

export function DraftFiles({ files, execute, loading, remote }: Props) {
  const chips = files.map((file) => <MaterialChip key={file.id} file={file} execute={execute} />)
  // Keep analysis tables and revision targets on their existing dedicated path.
  if (
    !isAndroid ||
    remote ||
    files.length < 2 ||
    files.some((f) => f.analysis || f.work || f.sourceVersion || f.evidence)
  )
    return chips
  return (
    <Rail files={files} loading={loading}>
      {chips}
    </Rail>
  )
}

function Rail({ files, loading, children }: Pick<Props, 'files' | 'loading'> & { children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null)
  const previous = useRef(0)
  const [editing, edit] = useState<Attachment[]>()
  const close = useCallback(() => edit(undefined), [])
  useLayoutEffect(() => {
    if (loading || editing !== files) close()
  }, [loading, editing, files, close])
  useLayoutEffect(() => {
    const el = strip.current
    if (el && files.length > previous.current) el.scrollLeft = el.scrollWidth
    previous.current = files.length
  }, [files])
  return (
    <div className="ly-draft-files">
      <button
        type="button"
        className="ly-draft-arrange"
        aria-label={'整理 ' + files.length + ' 份附件'}
        aria-haspopup="dialog"
        disabled={loading}
        onClick={() => edit(files)}
      >
        整理 {files.length} 份
      </button>
      <div className="ly-draft-rail" role="group" aria-label="草稿附件，可左右滑动" ref={strip}>
        {children}
      </div>
      {!loading && editing === files && <Arrange files={files} close={close} />}
    </div>
  )
}

function description(f: Attachment) {
  const kind = f.image ? '图片' : f.kind === 'note' ? '笔记' : f.kind === 'studio' ? '作品' : '文件'
  return [kind, f.excerpt ? '选段' : '', f.reuse === false ? '仅本轮' : '', formatBytes(f.size)]
    .filter(Boolean)
    .join(' · ')
}

function Arrange({ files, close }: { files: Attachment[]; close: () => void }) {
  const [order, arrange] = useState(files)
  const [skip, omit] = useState(() => new Set<Attachment>())
  const moved = useRef<HTMLSelectElement | null>(null)
  useLayoutEffect(() => {
    const field = moved.current
    moved.current = null
    if (!field?.isConnected || !field.closest('dialog[open]')) return
    field.focus({ preventScroll: true })
    field.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [order])
  const left = order.filter((f) => !skip.has(f))
  const changed = skip.size > 0 || order.some((f, i) => f !== files[i])

  // Capture this exact draft. An unrelated edit to the question can coexist.
  // A replacement file (even with the same ID), a new draft or a scope switch cannot.
  const [target] = useState(() => {
    const session = useStoreStatus.getState()
    const { page, thread, project, nextWorkspace } = ui()
    const created = threadById(thread)?.created
    return {
      stale: false,
      current() {
        const s = ui()
        if (
          this.stale ||
          !session.ready ||
          session !== useStoreStatus.getState() ||
          s.page !== page ||
          s.thread !== thread ||
          s.project !== project ||
          s.nextWorkspace !== nextWorkspace ||
          s.attachments !== files
        )
          return false
        if (!thread) return page === 'home'
        const item = threadById(thread)
        return (
          page === 'thread' && !!item && item.created === created && !item.origin && !item.sourceUnavailable
        )
      },
    }
  })
  useLayoutEffect(() => {
    const leave = () => {
      target.stale = true
      close()
    }
    const check = () => {
      if (!target.current()) leave()
    }
    const off = [useUI.subscribe(check), useStoreStatus.subscribe(check), useData.subscribe(check)]
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    check()
    return () => {
      off.forEach((stop) => stop())
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }, [target, close])

  function apply() {
    // Retain each original object, including local PDF references.
    if (changed && target.current()) show({ attachments: left })
    close()
  }

  return (
    <Modal
      title="整理附件"
      hint="点序号换位置，取消勾选可移除。"
      extra="ly-draft-order"
      small
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button type="button" className={left.length ? 'btn primary' : 'btn negative'} onClick={apply}>
            {!changed ? '完成' : left.length ? '保留 ' + left.length + ' 份' : '移除全部附件'}
          </button>
        </>
      }
    >
      <div className="ly-draft-tally" role="status" aria-atomic="true">
        已保留 {left.length} / {files.length} 份
      </div>
      <ol>
        {order.map((file, index) => (
          <li key={file.id}>
            <select
              value={index}
              aria-label={'调整位置 ' + file.name}
              onChange={(e) => {
                const next = order.slice()
                next.splice(index, 1)
                next.splice(Number(e.target.value), 0, file)
                moved.current = e.currentTarget
                arrange(next)
              }}
            >
              {order.map((_, i) => (
                <option key={i} value={i}>
                  {i + 1}
                </option>
              ))}
            </select>
            <label>
              {file.image && <img src={file.image} alt="" />}
              <span>
                <bdi>{file.name}</bdi>
                <small>
                  {description(file)} · {skip.has(file) ? <b>待移除</b> : '已保留'}
                </small>
              </span>
              <input
                type="checkbox"
                aria-label={file.name + (skip.has(file) ? '，待移除，点按保留' : '，已保留，点按移除')}
                checked={!skip.has(file)}
                onChange={(e) => {
                  const next = new Set(skip)
                  if (e.target.checked) next.delete(file)
                  else next.add(file)
                  omit(next)
                }}
              />
            </label>
          </li>
        ))}
      </ol>
    </Modal>
  )
}
