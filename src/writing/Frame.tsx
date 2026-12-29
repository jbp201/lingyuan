import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { BookOpenText, Columns2, FolderOpen, MessageSquare, NotebookPen, X } from 'lucide-react'
import type { Thread } from '../core/types'
import { useUI } from '../core/app'
import { IconButton, Spinner } from '../ui/primitives'
import { choosePaper, useWriter, changeTarget, closeWriter } from './state'
import './writing.css'

const WritingPane = lazy(() => import('./Pane'))
const WorkPane = lazy(() => import('../work-preview/Pane'))
export function WritingToggle({ thread }: { thread: Thread }) {
  const active = useWriter((s) => s.target?.thread === thread.id)
  const preview = useWriter((s) => s.target?.preview)
  if (thread.origin) return null
  return (
    <IconButton
      icon={active ? Columns2 : NotebookPen}
      active={active}
      label={active ? (preview ? '收起作品预览' : '收起文稿') : '打开并排写作'}
      onClick={() => {
        if (active) closeWriter()
        else choosePaper(thread.id, thread.openPapers?.[0])
      }}
    />
  )
}

const layoutKey = 'ly-writer-width'
const clamp = (v: number) => Math.max(35, Math.min(65, v))
function saved() {
  const raw = Number(localStorage.getItem(layoutKey))
  return Number.isFinite(raw) && raw >= 35 ? clamp(raw) : 50
}
export default function WritingFrame({ thread, children }: { thread: Thread; children: ReactNode }) {
  const target = useWriter((s) => (s.target?.thread === thread.id ? s.target : undefined))
  const [width, resize] = useState(saved)
  const [narrow, compact] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const active = !!target && !thread.origin
  const remember = (v: number) => {
    resize(clamp(v))
    localStorage.setItem(layoutKey, String(clamp(v)))
  }
  const count = thread.entries.length
  useEffect(() => {
    if (!ref.current || !active) return
    const outer = ref.current
    compact(outer.clientWidth < 945)
    const observer = new ResizeObserver(([event]) => compact(event.contentRect.width < 945))
    observer.observe(outer)
    return () => observer.disconnect()
  }, [active])
  useEffect(() => {
    if (!active) return
    const close = (event: Event) => {
      const state = useUI.getState()
      if (
        event.defaultPrevented ||
        state.sidebar ||
        state.activeDialog ||
        state.search ||
        document.querySelector('dialog[open]')
      )
        return
      event.preventDefault()
      if (target.result) changeTarget({ result: undefined })
      else if (narrow && target.mobile === 'paper') changeTarget({ mobile: 'chat' })
      else closeWriter()
    }
    window.addEventListener('lingyuan:back', close)
    return () => window.removeEventListener('lingyuan:back', close)
  }, [active, target, narrow])
  const move = (x: number) => {
    const rect = ref.current?.getBoundingClientRect()
    if (rect && rect.width) resize(clamp((100 * (x - rect.left)) / rect.width))
  }
  const mobile = active && narrow
  return (
    <div
      ref={ref}
      className="ly-writing-frame"
      data-open={active}
      data-mobile={mobile}
      data-tab={target?.mobile}
      style={
        active && !mobile
          ? { gridTemplateColumns: 'minmax(0,' + width + 'fr) 10px minmax(0,' + (100 - width) + 'fr)' }
          : undefined
      }
    >
      {mobile && (
        <div className="ly-writing-tabs">
          <div role="group" aria-label={target.preview ? '对话与作品' : '对话与文稿'}>
            <button
              aria-pressed={target.mobile === 'chat'}
              onClick={() => changeTarget({ mobile: 'chat' })}
            >
              <MessageSquare size={15} />
              对话 <small>{count}</small>
            </button>
            <button
              aria-pressed={target.mobile === 'paper'}
              onClick={() => changeTarget({ mobile: 'paper' })}
            >
              <BookOpenText size={15} />
              {target.preview ? '作品' : '文稿'}
            </button>
          </div>
          {target.document && (
            <IconButton icon={FolderOpen} label="换文稿" size={17} onClick={() => choosePaper(thread.id)} />
          )}
          <IconButton
            icon={X}
            size={16}
            label={target.preview ? '关闭作品预览' : '关闭并排写作'}
            onClick={closeWriter}
          />
        </div>
      )}
      <div className="ly-writing-chat" aria-hidden={mobile && target.mobile === 'paper'}>
        {children}
      </div>
      {active && (
        <>
          {!mobile && (
            <div
              role="separator"
              className="ly-writing-separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={target.preview ? '调整对话和作品宽度' : '调整对话和文稿宽度'}
              aria-valuemin={35}
              aria-valuemax={65}
              aria-valuenow={Math.round(width)}
              title="拖动调宽度，双击恢复均分"
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                e.preventDefault()
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e.clientX)
              }}
              onLostPointerCapture={() => remember(width)}
              onDoubleClick={() => remember(50)}
              onKeyDown={(e) => {
                const key = e.key
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(key)) return
                e.preventDefault()
                remember(
                  key === 'Home'
                    ? 35
                    : key === 'End'
                      ? 65
                      : key === 'Enter'
                        ? 50
                        : width + (key === 'ArrowRight' ? 3 : -3),
                )
              }}
            />
          )}
          <aside
            className="ly-writing-side"
            aria-hidden={mobile && target.mobile === 'chat'}
            aria-label={target.preview ? '并排查看作品' : '并排写作'}
          >
            <Suspense
              fallback={
                <div className="ly-writing-loading">
                  <Spinner />
                  {target.preview ? '正在读取本机作品…' : '正在打开本机文稿…'}
                </div>
              }
            >
              {target.preview ? (
                <WorkPane key={thread.id} thread={thread} id={target.preview} narrow={mobile} />
              ) : (
                <WritingPane key={thread.id} thread={thread} target={target} />
              )}
            </Suspense>
          </aside>
        </>
      )}
    </div>
  )
}
