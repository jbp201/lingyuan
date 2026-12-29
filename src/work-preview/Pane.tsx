import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Columns2, FilePenLine, RefreshCcw, X } from 'lucide-react'
import { choosePreview, changeTarget, closeWriter } from '../writing/state'
import { id as uid, openStudio, safeError, scope, show, threadById, toast, ui } from '../core/app'
import { selected } from '../core/material'
import { kindLabels } from '../core/tools'
import type { Attachment, Thread } from '../core/types'
import { changeEvent, flushStudioItem, loadWork } from '../studio/library'
import type { Work } from '../studio/model'
import type { WorkSelection } from '../office/selection'
import { isEditable } from '../office/follow'
import { IconButton, Spinner, errorCaption } from '../ui/primitives'
import { previews, sameWork, type ViewActions, type Position, type Excerpt } from './model'
import './view.css'

const WorkbookPane = lazy(() => import('./Workbook'))
const Pages = lazy(() => import('./Pages'))
const RevisionSheet = lazy(() => import('../office/RevisionSheet'))
const MaterialPreview = lazy(() => import('../ui/MaterialPreview'))

export default function WorkPane({ thread, id, narrow }: { thread: Thread; id: string; narrow: boolean }) {
  const [owner] = useState(scope)
  const items = useMemo(() => previews(thread), [thread])
  const current = items.find((i) => i.id === id)
  const [loaded, setLoaded] = useState<Work>()
  const [loading, wait] = useState(false)
  const [issue, fail] = useState('')
  const [retry, reload] = useState(0)
  const [revise, review] = useState<true | false | { selection: WorkSelection; revision: number }>(false)
  const [picked, pick] = useState<{ file: Attachment; revision: number }>()
  const positions = useRef(new Map<string, Position>())
  const currentKind = current?.kind
  const work = current && loaded?.id === current.id && loaded.kind === current.kind ? loaded : undefined
  const placeholder = (
    <div className="ly-writing-loading">
      <Spinner />
      正在打开作品…
    </div>
  )
  useEffect(() => {
    let dead = false,
      seq = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    setLoaded(undefined)
    fail('')
    pick(undefined)
    review(false)
    if (!currentKind) return
    const run = async () => {
      const own = ++seq
      const active = () => !dead && seq === own && scope() === owner
      wait(true)
      try {
        await flushStudioItem(id, owner)
        const next = await loadWork(id, owner)
        if (
          next.kind !== currentKind ||
          next.content.kind !== currentKind ||
          !current ||
          !sameWork(threadById(thread.id), current)
        )
          throw Error('作品与消息不再对应。')
        if (active()) {
          fail('')
          setLoaded(next)
        }
      } catch (e) {
        if (active()) {
          setLoaded(undefined)
          fail(safeError(e))
        }
      } finally {
        if (active()) wait(false)
      }
    }
    const touched = (event: Event) => {
      const data = (event as CustomEvent<{ id: string; scope: string }>).detail
      if (data.scope !== owner || data.id !== id) return
      clearTimeout(timer)
      timer = setTimeout(() => void run(), 160)
    }
    window.addEventListener(changeEvent, touched)
    void run()
    return () => {
      dead = true
      clearTimeout(timer)
      window.removeEventListener(changeEvent, touched)
    }
  }, [id, currentKind, thread.id, owner, retry])

  const atHome = () =>
    scope() === owner &&
    ui().thread === thread.id &&
    ui().page === 'thread' &&
    !!current &&
    sameWork(threadById(thread.id), current)
  const quote = (source: Excerpt) => {
    if (!work || !atHome()) return
    const text = source.text.trim()
    if (!text) return toast('这一处没有可引用的文字。', 'alert')
    if (text.length > 24000) return toast('摘录超过 24,000 字符。请缩小范围或在编辑器中选段。', 'alert')
    pick({
      file: {
        id: uid(),
        name: work.title + ' · ' + source.label,
        size: new Blob([text]).size,
        text,
        reuse: false,
        excerpt: true,
        kind: 'file',
      },
      revision: work.revision,
    })
  }
  const actions: ViewActions = {
    quote,
    revise: (selection) => {
      if (work && atHome()) review({ selection, revision: work.revision })
    },
    open: (locator) => {
      if (work && atHome()) openStudio({ kind: work.kind, itemId: work.id, locator })
    },
    remember: (value) => {
      positions.current.set(id, value)
    },
    initial: positions.current.get(id),
  }
  function finish(file: Attachment, inline = false) {
    if (!picked || !atHome()) throw Error('对话已切换，未加入摘录。')
    if (inline) {
      const draft = [ui().draft, '【' + file.name + '】\n' + file.text].filter(Boolean).join('\n\n')
      if (draft.length > 60000) throw Error('提问太长，请改用文字附件。')
      show({ draft })
    } else selected(file)
    changeTarget({ mobile: 'chat' })
    pick(undefined)
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
  }
  const check = async (_view: Attachment, file: Attachment) => {
    if (!picked || !atHome()) throw Error('对话已切换。')
    await flushStudioItem(id, owner)
    const fresh = await loadWork(id, owner)
    if (!atHome() || fresh.revision !== picked.revision) throw Error('原件已更新，请返回预览后重新选择。')
    return file
  }
  return (
    <div className="ly-side-work">
      <div className="ly-side-top">
        <Columns2 size={18} />
        <select
          aria-label="选择对话里的作品"
          value={current ? id : ''}
          onChange={(e) => choosePreview(thread.id, e.target.value)}
        >
          {!current && (
            <option value="" disabled>
              作品已移除
            </option>
          )}
          {items.map((item, i) => (
            <option key={item.id} value={item.id}>
              {i === 0 && items.length > 1 ? '最近 · ' : ''}
              {kindLabels[item.kind]} · {item.id === id && work ? work.title : item.title}
            </option>
          ))}
        </select>
        {!narrow && <IconButton label="关闭作品预览" icon={X} onClick={closeWriter} />}
      </div>
      {!current || issue ? (
        <div className="ly-side-issue">
          {errorCaption(issue || '这份作品已从对话中移除，可以切换到其他作品。')}
          {current && (
            <button className="text-btn" onClick={() => reload(retry + 1)}>
              <RefreshCcw size={15} />
              重新读取
            </button>
          )}
        </div>
      ) : loading || !work ? (
        placeholder
      ) : (
        <Suspense fallback={placeholder}>
          {work.content.kind === 'sheet' ? (
            <WorkbookPane key={id} book={work.content} {...actions} />
          ) : (
            <Pages key={id} owner={owner} work={work} {...actions} />
          )}
        </Suspense>
      )}
      {work && current && isEditable(current) && (
        <div className="ly-side-revise">
          <small>需要调整整份作品？</small>
          <button className="text-btn" onClick={() => review(true)}>
            <FilePenLine size={15} />
            修订副本
          </button>
        </div>
      )}
      {picked &&
        createPortal(
          <Suspense fallback={null}>
            <MaterialPreview
              file={picked.file}
              quote={{ source: '作品摘录', check, inline: (file) => finish(file, true) }}
              change={(file) => finish(file)}
              close={() => pick(undefined)}
            />
          </Suspense>,
          document.body,
        )}
      {revise &&
        current &&
        isEditable(current) &&
        createPortal(
          <Suspense fallback={null}>
            <RevisionSheet
              thread={thread}
              items={[current]}
              part={revise === true ? undefined : revise}
              close={() => {
                review(false)
                if (ui().attachments.some((a) => a.id === id && a.work?.focused))
                  changeTarget({ mobile: 'chat' })
              }}
            />
          </Suspense>,
          document.body,
        )}
    </div>
  )
}
