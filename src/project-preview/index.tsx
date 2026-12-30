import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  Copy,
  FolderClosed,
  FolderOpen,
  PanelLeft,
  RefreshCw,
  X,
} from 'lucide-react'
import { go, safeError, scope, ui, useData, useStoreStatus, useUI } from '../core/app'
import type { Thread } from '../core/types'
import { copyText } from '../core/clipboard'
import { useCode } from '../core/workspace'
import type { CodeState } from '../code/workspace'
import { readChoice, type Lines, type ProjectQuote } from '../materials/mentions/project'
import { IconButton, Spinner } from '../ui/primitives'
import { directory, initialTarget, type Item } from './directory'
import {
  acquire,
  check,
  exact,
  excerpt,
  moved,
  sameThread,
  verifySnapshot,
  type Chosen,
  type Context,
  type Snapshot,
} from './source'
import type { Area } from './lines'
import Navigator, { type Focus } from './Navigator'
import { FileTabs } from './FileTabs'
import { byUse, opened, tabLimit, type ReadingPlace, type ReadingTab } from './tabs'
import './pane.css'

const FileView = lazy(() => import('./FileView'))
const ConfirmQuote = lazy(() => import('./ConfirmQuote'))
type Props = {
  thread: Thread
  narrow: boolean
  initialPath?: string
  request?: { folder: string; key: string }
  close: () => void
  toChat: () => void
}
// The writer keeps its current request across mobile view changes.
// Re-mounting a prior thread must not replay a consumed file read.
const consumed = new WeakSet<NonNullable<Props['request']>>()
type Work = {
  ctx: Context
  state: CodeState
  folders: () => Promise<void>
  initial: { current?: string; request?: Props['request'] }
} & Pick<Props, 'narrow' | 'close' | 'toChat'>
type Shown = { source: Snapshot; initial?: Lines; key: number; place: ReadingPlace }
type Message = { text: string; problem?: boolean }
const noState = () => undefined
const noListen = () => () => {}
const resumeLabel = '核对目录授权'

function Header({
  name,
  narrow,
  close,
  refresh,
  busy,
}: {
  name: string
  narrow: boolean
  close: () => void
  refresh?: () => void
  busy?: boolean
}) {
  return (
    <div className="lypf-heading">
      <FolderOpen size={17} aria-hidden />
      <strong title={name}>{name}</strong>
      {refresh && (
        <IconButton label="刷新项目目录" icon={RefreshCw} disabled={busy} size={16} onClick={refresh} />
      )}
      {!narrow && <IconButton label="关闭项目文件" icon={X} onClick={close} />}
    </div>
  )
}

/** This surface only uses an existing authorized project. Reopening a
 * workspace can restore many editor tabs, so it remains a separate explicit
 * decision in the ordinary folder manager, never part of rendering. */
export default function ProjectPreview(props: Props) {
  // The surrounding route may be torn down during an account change.
  return props.thread ? <BoundPreview {...props} /> : null
}
function BoundPreview({ thread, narrow, initialPath, request, close, toChat }: Props) {
  const [owner] = useState(scope)
  const id = thread.workspace?.id
  const initial = useMemo(
    () => ({
      current: request && (request.folder !== id || consumed.has(request)) ? undefined : initialPath,
      request,
    }),
    [request, initialPath, id, thread.id],
  )
  const active = useUI((s) => s.page === 'thread' && s.thread === thread.id)
  const bound = useData((s) =>
    s.threads.some((t) => t.id === thread.id && !t.origin && !!id && t.workspace?.id === id),
  )
  const ready = useStoreStatus((s) => s.ready && s.scope === owner)
  const work = useCode((s) => (s.owner === owner && bound && !thread.origin ? s.workspace : null))
  const state = useSyncExternalStore(work?.subscribe ?? noListen, work?.getState ?? noState)
  const [failure, error] = useState('')
  const allowed = active && ready && bound && !thread.origin
  useEffect(() => {
    if (!request || !initial.current) return
    const discard = () => {
      initial.current = undefined
      consumed.add(request)
    }
    if (!allowed) discard()
    return () => {
      if (!id || !sameThread(owner, thread.id, id)) discard()
    }
  }, [allowed, owner, thread.id, id, request, initial])
  const project = allowed && id && state?.project?.id === id && !state.opening ? state.project : undefined
  const context = useMemo(
    () => (work && project ? { owner, project, work, thread: thread.id } : undefined),
    [owner, project, work, thread.id],
  )
  if (state && context)
    return (
      <Browser
        key={JSON.stringify([owner, thread.id, context.project.id, context.project.lease])}
        ctx={context}
        state={state}
        narrow={narrow}
        close={close}
        toChat={toChat}
        initial={initial}
        folders={folders}
      />
    )
  async function folders() {
    try {
      const { openFolders } = await import('../folders/state')
      if (id && sameThread(owner, thread.id, id))
        openFolders({ intent: 'bind', threadId: thread.id, folderId: id })
    } catch (e) {
      if (active && scope() === owner) error(safeError(e))
    }
  }
  return (
    <section className="lypf" aria-label="项目文件">
      <Header name="项目文件" narrow={narrow} close={close} />
      <div className="lypf-empty">
        {allowed && state?.opening ? (
          <>
            <Spinner />
            正在打开项目…
          </>
        ) : allowed ? (
          <>
            <FolderClosed size={24} />
            <strong>{thread.workspace?.name || '关联文件夹'}</strong>
            <span>请在本机打开此对话关联的文件夹。</span>
            <button className="btn primary sm" onClick={() => void folders()}>
              项目文件夹
            </button>
            {failure && <span role="alert">{failure}</span>}
          </>
        ) : (
          <>
            <span>当前对话没有可查看的本机项目。</span>
            <button className="text-btn" onClick={close}>
              关闭
            </button>
          </>
        )}
      </div>
    </section>
  )
}

function Browser({ ctx, state, narrow, close, toChat, initial, folders }: Work) {
  const { work, project } = ctx
  const root = useRef<HTMLElement>(null)
  const readerKey = useRef<((event: KeyboardEvent<HTMLElement>) => void) | null>(null)
  const live = useRef(true)
  const task = useRef<AbortController | undefined>(undefined)
  const reviewTask = useRef<AbortController | undefined>(undefined)
  const serial = useRef(0)
  const [size, layout] = useState<'hidden' | 'list' | 'wide'>('hidden')
  const [away, suspend] = useState(document.hidden)
  const returning = useRef(false)
  const hidden = away || size === 'hidden'
  const [column, change] = useState<'auto' | 'files' | 'reader'>('auto')
  const [shown, show] = useState<Shown>()
  const [tabs, setTabs] = useState<ReadingTab[]>([])
  const [invalid, flag] = useState<number>()
  const [revoked, lock] = useState(false)
  const [focus, reveal] = useState<Focus>()
  const [review, confirm] = useState<ProjectQuote>()
  const [notice, tell] = useState<Message>()
  const [pending, busy] = useState<{ label: string; path?: string }>()
  const tree = useMemo(
    () => directory(state, project),
    [
      project,
      state.files,
      state.documents,
      state.tabs,
      state.active,
      state.truncated,
      state.documentsTruncated,
      state.history,
    ],
  )
  const view = shown?.source
  const split = !narrow && size === 'wide'
  const browsing = !view || column === 'files' || (split && column !== 'reader')
  const open = !!view && (!browsing || split)
  const current = view ? tree.files.get(view.path) : undefined
  const stale = !!view && (shown?.key === invalid || moved(view, tree, state))
  const fresh = !!current && !stale
  const blocked = state.writing || !!pending
  const visible = useMemo(
    () =>
      tabs.filter((tab) => {
        const item = tree.files.get(tab.path)
        return item && item.choice.kind !== 'document'
      }),
    [tabs, tree],
  )
  const strip = visible.length > 1 || (visible.length === 1 && !open)
  const ctxAt = useRef(ctx)
  ctxAt.current = ctx
  useLayoutEffect(() => {
    const host = root.current
    if (!host) return
    const measure = () => layout(!host.clientWidth ? 'hidden' : host.clientWidth >= 625 ? 'wide' : 'list')
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    measure()
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    live.current = true
    const visibility = () => suspend(document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      live.current = false
      task.current?.abort()
      reviewTask.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!notice || notice.problem) return
    const id = setTimeout(() => tell(undefined), 2600)
    return () => clearTimeout(id)
  }, [notice])
  useLayoutEffect(() => {
    if (visible.length !== tabs.length) {
      setTabs(visible)
      if (view && !visible.some((tab) => tab.path === view.path)) {
        show(undefined)
        closeReview()
        change('files')
        tell({ text: '文件不在当前清单，已收起原预览。请刷新目录后重新选择。', problem: true })
      }
    }
  }, [visible, tabs, view])

  function problem(e: unknown) {
    tell({ text: safeError(e), problem: true })
  }
  function closeReview() {
    reviewTask.current?.abort()
    reviewTask.current = undefined
    confirm(undefined)
  }
  function guard() {
    if (!live.current || ctxAt.current.project.lease !== ctx.project.lease) throw Error('此预览已关闭。')
    return check(ctx)
  }
  async function authorized(signal: AbortSignal) {
    signal.throwIfAborted()
    guard()
    try {
      await work.checkFolder()
    } catch (error) {
      if (!signal.aborted && live.current) {
        lock(true)
        setTabs([])
        show(undefined)
        closeReview()
        change('files')
      }
      throw error
    }
    signal.throwIfAborted()
    return guard()
  }
  async function verifyCurrent(signal: AbortSignal) {
    if (!view || !current || stale) throw Error('请先重新读取文件。')
    if (guard().writing) throw Error('项目正在写入，请完成后重新核对。')
    try {
      await verifySnapshot(ctx, current.choice, view, signal)
    } catch (error) {
      if (!signal.aborted && live.current) {
        await authorized(signal)
        flag(shown?.key)
      }
      throw error
    }
    signal.throwIfAborted()
    if (guard().writing) throw Error('文件正在更新，请稍后重新核对。')
  }
  async function run(label: string, doWork: (signal: AbortSignal) => Promise<void>, path?: string) {
    if (task.current) return
    const token = (task.current = new AbortController())
    tell(undefined)
    busy({ label, path })
    try {
      guard()
      await doWork(token.signal)
    } catch (e) {
      if (!token.signal.aborted && live.current) problem(e)
    } finally {
      if (task.current === token) {
        task.current = undefined
        if (live.current) busy(undefined)
      }
    }
  }
  function cancel() {
    task.current?.abort()
    task.current = undefined
    busy(undefined)
  }
  function select(item: Item, lines?: Lines, before: ReadingTab[] = visible) {
    if (task.current || state.writing || review) return
    void run(
      '读取 ' + item.name,
      async (signal) => {
        await authorized(signal)
        try {
          if (item.choice.kind === 'document') {
            const choice = exact(ctx, item.choice)
            const receipt = await readChoice(work, choice, { term: '', lines }, () => {
              signal.throwIfAborted()
              guard()
            })
            signal.throwIfAborted()
            guard()
            reviewTask.current = task.current
            confirm(receipt)
            return
          }
          const source = await acquire(ctx, item, signal)
          signal.throwIfAborted()
          const now = guard()
          if (now.writing || moved(source, now === state ? tree : directory(now, project), now))
            throw Error('读取期间文件状态已变化，请再次选择。')
          const key = ++serial.current
          const next = opened(before, source, now, key, !!lines)
          setTabs(next.tabs)
          show({ source, initial: lines, key, place: next.place })
          if (column !== 'reader' || !split) change('auto')
          if (next.changed)
            tell({
              text: lines
                ? '内容已变化，已按本次指定的行号重新定位。'
                : '内容或草稿已变化，已打开新版本并清除旧位置。',
            })
          else if (next.removed)
            tell({ text: '已保留最近 ' + tabLimit + ' 份预览，原文件和编程台标签均不变。' })
        } catch (error) {
          if (!signal.aborted && live.current) await authorized(signal)
          if (!signal.aborted && live.current && view?.path === item.path) {
            show(undefined)
            change('files')
          }
          throw error
        }
      },
      item.path,
    )
  }
  function switchTo(path: string) {
    const item = tree.files.get(path)
    if (item && !blocked && !review && item.choice.kind !== 'document') select(item)
  }
  function closeTab(path: string) {
    if (blocked || review) return
    const next = visible.filter((item) => item.path !== path)
    setTabs(next)
    if (path !== view?.path) return
    show(undefined)
    tell(undefined)
    const previous = byUse(next)[0]
    const item = previous && tree.files.get(previous.path)
    if (open && item) select(item, undefined, next)
    else change('files')
  }
  const opener = useRef(select)
  opener.current = select
  // Keep the reader mounted behind the mobile chat. Only check its
  // directory grant when it becomes visible again. Never prefetch tabs.
  useLayoutEffect(() => {
    if (hidden) {
      returning.current = !!tabs.length
      return
    }
    if (!returning.current) return
    returning.current = false
    if (revoked || task.current || review || initial.current) return
    void run(resumeLabel, async (signal) => {
      await authorized(signal)
    })
  }, [hidden, tabs.length, initial, review, revoked])
  const previousRequest = useRef(initial)
  useLayoutEffect(() => {
    if (initial === previousRequest.current) return
    previousRequest.current = initial
    cancel()
    closeReview()
    if (!initial.current) change('files')
  }, [initial])
  useEffect(() => {
    if (!initial.current || state.writing || pending || hidden) return
    const timer = setTimeout(() => {
      const raw = initial.current
      if (!live.current || !raw) return
      initial.current = undefined
      if (initial.request) {
        if (initial.request.folder !== project.id || consumed.has(initial.request)) return
        consumed.add(initial.request)
      }
      if (revoked) return
      const result = initialTarget(raw, tree)
      if (result?.entry) {
        reveal({ path: result.entry.path })
        opener.current(result.entry, result.lines)
      } else if (result?.folder) {
        reveal({ path: result.folder.path, folder: true })
        change('files')
      } else tell({ text: '未在当前可用清单中找到该路径。请刷新目录或重新选择。', problem: true })
    }, 0)
    return () => clearTimeout(timer)
  }, [initial, tree, state.writing, pending, project.id, hidden, revoked])
  function refresh() {
    void run('更新目录与最近写入', async (signal) => {
      if (state.writing || state.running) throw Error('请等待项目任务结束后再刷新。')
      await authorized(signal)
      await work.refresh()
      signal.throwIfAborted()
      guard()
      lock(false)
      tell({ text: '目录已更新。' })
    })
  }
  function copy(content: string, label: string, pathOnly = false) {
    if (!fresh || blocked || !current) return
    void run('核对文件', async (signal) => {
      await authorized(signal)
      if (pathOnly) exact(ctx, current.choice)
      else await verifyCurrent(signal)
      signal.throwIfAborted()
      guard()
      await copyText(content)
      if (!signal.aborted && live.current && sameThread(ctx.owner, ctx.thread, project.id))
        tell({ text: '已' + label + '。' })
    })
  }
  function cite(picked: Chosen) {
    if (!view || !current || !fresh || blocked) return
    try {
      guard()
      exact(ctx, current.choice)
      const signal = (reviewTask.current = new AbortController()).signal
      confirm(
        excerpt(view, picked, project.id, async () => {
          if (guard().writing) throw Error('项目正在写入，请完成后重新核对。')
          await authorized(signal)
          await verifyCurrent(signal)
          guard()
        }),
      )
    } catch (e) {
      closeReview()
      problem(e)
    }
  }
  function edit(area?: Area) {
    if (!view || !current || !fresh || blocked) return
    void run('定位编程台', async (signal) => {
      const { flushProjectChat, prepareProjectChat, showCodeThread, projectReady } =
        await import('../core/project-chat')
      signal.throwIfAborted()
      guard()
      await authorized(signal)
      await flushProjectChat()
      signal.throwIfAborted()
      guard()
      await prepareProjectChat(project)
      await verifyCurrent(signal)
      signal.throwIfAborted()
      const state = guard()
      if (state.writing || state.opening) throw Error('项目正在更新，请稍后再试。')
      const existing = state.tabs.find((t) => t.path === view.path)
      if (existing && existing.text !== view.doc.text)
        throw Error('编程台标签与当前文件不同。请在编程台核对后再打开。')
      const length = area && area.lines.from === area.lines.to ? area.to - area.from : 0
      await work.openFile(view.path, area?.lines.from ?? 1, area?.column ?? 1, false, length, view.doc.text)
      signal.throwIfAborted()
      const latest = guard()
      if (latest.active !== view.path || work.active?.text !== view.doc.text)
        throw Error('编程台目标已变化，请重新定位。')
      if (!projectReady(project)) throw Error('项目对话已切换，请重新打开。')
      if (latest.repositoryView) work.closeRepository()
      showCodeThread(ctx.thread)
      if (ui().thread === ctx.thread) go('code')
    })
  }
  if (revoked)
    return (
      <section className="lypf" ref={root} aria-label="项目文件">
        <Header name="项目文件" narrow={narrow} close={close} />
        <div className="lypf-empty">
          <FolderClosed size={24} />
          <strong role="alert">无法确认目录授权，原预览已关闭。</strong>
          <span>请核对目录是否仍在原处，或重新选择项目文件夹。</span>
          <button
            className="btn primary sm"
            type="button"
            disabled={blocked || state.running}
            onClick={refresh}
          >
            {pending ? <Spinner /> : <RefreshCw size={15} />}重新核对目录
          </button>
          <button className="text-btn" type="button" disabled={blocked} onClick={() => void folders()}>
            项目文件夹
          </button>
        </div>
      </section>
    )
  return (
    <section
      className="lypf"
      ref={root}
      aria-label="项目文件"
      data-rechecking={hidden || pending?.label === resumeLabel}
      onKeyDownCapture={(event) => {
        if (
          open &&
          !blocked &&
          !review &&
          event.target instanceof Element &&
          event.target.closest('.lypf-tabs,.lypf-path') &&
          !event.target.closest('dialog')
        )
          readerKey.current?.(event)
      }}
    >
      {!(narrow && open) && (
        <Header
          name={project.name}
          narrow={narrow}
          close={close}
          refresh={refresh}
          busy={blocked || state.running}
        />
      )}
      {strip && (
        <FileTabs
          tabs={visible}
          tree={tree}
          active={open ? view?.path : undefined}
          disabled={blocked || !!review}
          select={switchTo}
          close={closeTab}
        />
      )}
      {pending ? (
        <div role="status" className="lypf-status">
          <Spinner />
          <span>{pending.label}</span>
          {pending.path && (
            <button className="text-btn" onClick={cancel}>
              停止
            </button>
          )}
        </div>
      ) : (
        notice && (
          <div role={notice.problem ? 'alert' : 'status'} className="lypf-status">
            <span>{notice.text}</span>
            <IconButton label="收起提示" size={14} icon={X} onClick={() => tell(undefined)} />
          </div>
        )
      )}
      <div className="lypf-columns" data-split={browsing && open}>
        <Navigator
          tree={tree}
          active={view?.path}
          pending={pending?.path}
          hidden={!browsing}
          busy={blocked || !!review}
          open={select}
          reveal={focus}
        />
        {shown && view && (
          <div className="lypf-document" hidden={!open}>
            <header className="lypf-path">
              <IconButton
                label={!split ? '返回文件列表' : browsing ? '收起目录' : '显示目录'}
                icon={split ? PanelLeft : ChevronLeft}
                active={split && browsing}
                onClick={() => change(browsing ? 'reader' : 'files')}
              />
              <button
                className="lypf-path-label"
                title={view.path}
                aria-label={'在目录中定位 ' + view.path}
                onClick={() => {
                  reveal({ path: view.path })
                  change('files')
                }}
              >
                <b dir="ltr">{view.path.slice(view.path.lastIndexOf('/') + 1)}</b>
                <small dir="ltr">
                  {narrow ? project.name + ' / ' : ''}
                  {view.path.includes('/') ? view.path.slice(0, view.path.lastIndexOf('/')) : view.source}
                </small>
              </button>
              {view.dirty && <small className="lypf-caution">未保存</small>}
              <IconButton
                label="复制相对路径"
                icon={Copy}
                size={15}
                disabled={!fresh || blocked}
                onClick={() => copy(view.path, '复制路径', true)}
              />
              <IconButton
                label="重新读取文件"
                icon={RefreshCw}
                size={15}
                disabled={blocked || !current}
                onClick={() => {
                  if (current) select(current)
                }}
              />
              {!strip && (
                <IconButton
                  icon={X}
                  label={'关闭预览 ' + view.path}
                  size={15}
                  disabled={blocked}
                  onClick={() => closeTab(view.path)}
                />
              )}
            </header>
            {stale ? (
              <div className="lypf-warn" role="status">
                {current ? '内容或状态已变化。请重新读取后引用。' : '文件不在当前清单中，无法继续使用。'}
                {current && (
                  <button className="text-btn" disabled={blocked} onClick={() => select(current)}>
                    重新读取
                  </button>
                )}
              </div>
            ) : (
              view.editorDiff && (
                <div className="lypf-warn">已保存的文件与编程台标签不同，当前显示已保存内容。</div>
              )
            )}
            {current ? (
              <Suspense
                fallback={
                  <div className="lypf-empty">
                    <Spinner />
                    准备预览…
                  </div>
                }
              >
                <FileView
                  key={shown.key}
                  source={view}
                  initial={shown.initial}
                  place={shown.place}
                  readerKey={readerKey}
                  blocked={blocked}
                  stale={stale}
                  narrow={narrow}
                  copy={copy}
                  quote={cite}
                  edit={edit}
                />
              </Suspense>
            ) : (
              <div className="lypf-empty">
                <button
                  className="btn sm"
                  onClick={() => {
                    show(undefined)
                    change('files')
                  }}
                >
                  <ArrowLeft size={15} />
                  返回目录
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {review && (
        <Suspense
          fallback={
            <div className="lypf-status">
              <Spinner />
              准备核对…
            </div>
          }
        >
          <ConfirmQuote ctx={ctx} quote={review} close={closeReview} toChat={toChat} />
        </Suspense>
      )}
    </section>
  )
}
