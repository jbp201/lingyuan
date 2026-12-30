import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, GitBranch, LocateFixed, MessagesSquare, Search } from 'lucide-react'
import { openThread, scope, show, toast, ui, useData } from '../core/app'
import type { Thread } from '../core/types'
import { Modal } from '../ui/primitives'
import { hasNeighbour, related, type Related } from './model'
import './branches.css'

function label({ thread, source, turn }: Related) {
  const link = thread.localBranch
  if (!link || !source) return '原对话'
  return (turn ? '第 ' + turn + ' 轮 · ' : '') + (link.kind === 'rewrite' ? '改写提问' : '从回答继续')
}

function Browser({ thread, rows, close }: { thread: Thread; rows: Related[]; close: () => void }) {
  const [owner] = useState(scope)
  const [value, search] = useState('')
  useEffect(() => {
    window.addEventListener('lingyuan:scope-leave', close)
    return () => window.removeEventListener('lingyuan:scope-leave', close)
  }, [close])
  const needle = value.trim().toLocaleLowerCase()
  const visible = rows.filter((r) =>
    [r.thread.title, label(r), r.source?.title].join(' ').toLocaleLowerCase().includes(needle),
  )
  function visit(target: Thread, entry?: string) {
    if (scope() !== owner || ui().thread !== thread.id) return close()
    const now = useData.getState().threads
    const latest = now.find((t) => t.id === thread.id)
    const destination = latest && related(now, latest).find((row) => row.thread.id === target.id)?.thread
    if (!destination || (entry && !destination.entries.some((m) => m.id === entry))) {
      close()
      toast('对话或分支位置已变化。', 'alert')
      return
    }
    close()
    if (target.id !== thread.id) openThread(target.id, entry)
    else if (entry) show({ focusEntry: entry })
  }
  return (
    <Modal
      title="对话分支"
      extra="ly-branch-dialog"
      small
      close={close}
      hint="点标题切换对话，点右侧图标回到分支起点。"
    >
      {(rows.length > 5 || value) && (
        <label className="ly-branch-query">
          <Search size={16} />
          <input
            type="search"
            aria-label="查找对话分支"
            value={value}
            placeholder="搜索对话名称"
            onChange={(e) => search(e.target.value)}
          />
        </label>
      )}
      <div className="ly-branch-tree">
        {visible.map((row) => {
          const { thread: item, depth, source, position } = row
          const here = item.id === thread.id
          const Icon = depth ? GitBranch : MessagesSquare
          return (
            <div
              key={item.id}
              className="ly-branch-link"
              data-here={here}
              style={{ marginInlineStart: Math.min(depth, 4) * 12 }}
            >
              <button
                className="ly-branch-name"
                type="button"
                onClick={() => visit(item)}
                aria-current={here ? 'page' : undefined}
              >
                <Icon size={16} />
                <span>
                  <b>{item.title}</b>
                  <small>
                    {label(row)}
                    {source && ' · ' + source.title}
                  </small>
                </span>
                {here && <Check size={16} aria-label="当前对话" />}
              </button>
              {source && position && (
                <button
                  className="ly-branch-locate"
                  type="button"
                  title={'回到分支起点 · ' + source.title}
                  aria-label={'回到「' + item.title + '」的分支起点'}
                  onClick={() => visit(source, position.id)}
                >
                  <LocateFixed size={16} />
                </button>
              )}
            </div>
          )
        })}
        {!visible.length && <p className="footnote">未找到相关对话</p>}
      </div>
    </Modal>
  )
}

export default function BranchTitle({ thread, children }: { thread: Thread; children: ReactNode }) {
  const [open, toggle] = useState(false)
  const visible = useData((s) => hasNeighbour(s.threads, thread))
  const threads = useData((s) => (open ? s.threads : null))
  const rows = useMemo(() => (threads && open ? related(threads, thread) : []), [thread, threads, open])
  useEffect(() => {
    if (!visible) toggle(false)
  }, [visible])
  if (!visible) return <>{children}</>
  return (
    <>
      <button
        type="button"
        className="title-label ly-branch-switch"
        title={'切换对话分支 · ' + thread.title}
        aria-label={thread.title + '，切换对话分支'}
        aria-haspopup="dialog"
        onClick={() => toggle(true)}
      >
        <GitBranch size={15} />
        <span>{thread.title}</span>
        <small>分支</small>
        <ChevronDown size={14} />
      </button>
      {open &&
        createPortal(<Browser thread={thread} rows={rows} close={() => toggle(false)} />, document.body)}
    </>
  )
}
