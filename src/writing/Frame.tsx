import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  BookOpenText,
  Columns2,
  FolderTree,
  FolderOpen,
  MessageSquare,
  MessagesSquare,
  NotebookPen,
  X,
} from 'lucide-react'
import type { Thread } from '../core/types'
import { useUI } from '../core/app'
import { IconButton, Spinner } from '../ui/primitives'
import {
  choosePaper,
  chooseSide,
  consumeSelection,
  choosePreview,
  chooseFiles,
  useWriter,
  changeTarget,
  closeWriter,
  type Target,
} from './state'
import { SelectionTools } from '../side-chat/Selection'
import { previews } from '../work-preview/model'
import './view-switch.css'
import './writing.css'

const WritingPane = lazy(() => import('./Pane'))
const SideChat = lazy(() => import('../side-chat'))
const WorkPane = lazy(() => import('../work-preview/Pane'))
const ProjectPane = lazy(() => import('../project-preview'))

function activeView(target?: Target) {
  if (target?.side) return 'side'
  if (target?.files) return 'files'
  return target?.preview ? 'work' : 'paper'
}
export function WritingToggle({ thread }: { thread: Thread }) {
  const target = useWriter((s) => (s.target?.thread === thread.id ? s.target : undefined))
  if (thread.origin) return null
  const files = !!thread.workspace
  const title = target
    ? target.side
      ? '收起侧聊'
      : target.files
        ? '收起项目文件'
        : target.preview
          ? '收起作品预览'
          : '收起文稿'
    : files
      ? '项目文件'
      : '打开并排写作'
  return (
    <IconButton
      icon={target ? Columns2 : files ? FolderTree : NotebookPen}
      active={!!target}
      label={title}
      onClick={() => {
        if (target) closeWriter()
        else if (files) chooseFiles(thread.id)
        else choosePaper(thread.id, thread.openPapers?.[0])
      }}
    />
  )
}
function SideViews({ thread, target, narrow }: { thread: Thread; target: Target; narrow: boolean }) {
  const recent = useMemo(() => previews(thread), [thread])
  const kind = activeView(target)
  const chat = narrow && target.mobile === 'chat'
  const options = [
    ...(thread.workspace
      ? [
          {
            key: 'files',
            name: narrow ? '文件' : '项目文件',
            icon: FolderTree,
            act: () => chooseFiles(thread.id),
          },
        ]
      : []),
    {
      key: 'paper',
      name: '文稿',
      icon: NotebookPen,
      act: () => choosePaper(thread.id, thread.openPapers?.[0]),
    },
    { key: 'side', name: '侧聊', icon: MessagesSquare, act: () => chooseSide(thread.id) },
    ...(recent.length
      ? [
          {
            key: 'work',
            name: '作品',
            icon: BookOpenText,
            act: () => choosePreview(thread.id, recent[0].id),
          },
        ]
      : []),
  ]
  if (!narrow && options.length < 2) return null
  return (
    <div role="group" aria-label="切换工作侧栏" className="ly-pane-switch">
      {narrow && (
        <button type="button" aria-pressed={chat} onClick={() => changeTarget({ mobile: 'chat' })}>
          <MessageSquare size={14} />
          对话
        </button>
      )}
      {options.map(({ key, name, icon: Icon, act }) => (
        <button
          type="button"
          key={key}
          aria-pressed={!chat && key === kind}
          onClick={() => {
            if (key === kind) {
              if (narrow) changeTarget({ mobile: 'paper' })
              return
            }
            act()
          }}
        >
          <Icon size={14} />
          {name}
        </button>
      ))}
    </div>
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
  useEffect(
    () => () => {
      const last = useWriter.getState().target
      if (last?.thread === thread.id && last.side) closeWriter()
    },
    [thread.id],
  )
  const remember = (v: number) => {
    resize(clamp(v))
    localStorage.setItem(layoutKey, String(clamp(v)))
  }
  useEffect(() => {
    if (target?.files && target.files.folder !== thread.workspace?.id) closeWriter()
  }, [target?.files, thread.workspace?.id])
  useEffect(() => {
    if (thread.origin || !thread.workspace) return
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        !(e.ctrlKey || e.metaKey) ||
        !e.shiftKey ||
        e.altKey ||
        e.key.toLowerCase() !== 'e' ||
        document.querySelector('dialog[open]')
      )
        return
      e.preventDefault()
      if (target?.files && (!narrow || target.mobile === 'paper')) closeWriter()
      else if (target?.files) changeTarget({ mobile: 'paper' })
      else chooseFiles(thread.id)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [thread.id, thread.workspace, thread.origin, target, narrow])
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
          <SideViews thread={thread} target={target} narrow />
          {target.document && (
            <IconButton icon={FolderOpen} label="换文稿" size={17} onClick={() => choosePaper(thread.id)} />
          )}
          <IconButton
            icon={X}
            size={16}
            label={
              target.side
                ? '关闭侧聊'
                : target.files
                  ? '关闭项目文件'
                  : target.preview
                    ? '关闭作品预览'
                    : '关闭并排写作'
            }
            onClick={closeWriter}
          />
        </div>
      )}
      <div className="ly-writing-chat" aria-hidden={mobile && target.mobile === 'paper'}>
        {children}
        {!thread.origin && (!mobile || target.mobile === 'chat') && (
          <SelectionTools root={ref} thread={thread.id} key={thread.id} />
        )}
      </div>
      {active && (
        <>
          {!mobile && (
            <div
              role="separator"
              className="ly-writing-separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={
                target.side
                  ? '调整对话和侧聊宽度'
                  : target.files
                    ? '调整对话和文件宽度'
                    : target.preview
                      ? '调整对话和作品宽度'
                      : '调整对话和文稿宽度'
              }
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
            aria-label={
              target.side
                ? '对话侧栏'
                : target.files
                  ? '项目文件侧栏'
                  : target.preview
                    ? '并排查看作品'
                    : '并排写作'
            }
          >
            {!mobile && <SideViews thread={thread} target={target} narrow={false} />}
            <Suspense
              fallback={
                <div className="ly-writing-loading">
                  <Spinner />
                  {target.side
                    ? '正在打开侧聊…'
                    : target.files
                      ? '正在打开项目文件…'
                      : target.preview
                        ? '正在读取本机作品…'
                        : '正在打开本机文稿…'}
                </div>
              }
            >
              {target.side ? (
                <SideChat
                  key={thread.id + '-' + target.side.key}
                  thread={thread}
                  narrow={mobile}
                  seed={target.side.seed}
                  consumed={() => consumeSelection(thread.id, target.side!.key)}
                  close={closeWriter}
                  toChat={() => changeTarget({ mobile: 'chat' })}
                />
              ) : target.files ? (
                <ProjectPane
                  thread={thread}
                  narrow={mobile}
                  initialPath={target.files.path}
                  request={target.files}
                  key={thread.id + '-' + target.files.folder}
                  close={closeWriter}
                  toChat={() => changeTarget({ mobile: 'chat' })}
                />
              ) : target.preview ? (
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
