import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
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
import './pane.css'

const FileView = lazy(() => import('./FileView'))
const ConfirmQuote = lazy(() => import('./ConfirmQuote'))
type Props = {
  thread: Thread
  narrow: boolean
  initialPath?: string
  close: () => void
  toChat: () => void
}
type Work = { ctx: Context; state: CodeState; initial?: { current?: string } } & Pick<
  Props,
  'narrow' | 'close' | 'toChat'
>
type Shown = { source: Snapshot; initial?: Lines; key: number }
type Message = { text: string; problem?: boolean }
const noState = () => undefined
const noListen = () => () => {}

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
function BoundPreview({ thread, narrow, initialPath, close, toChat }: Props) {
  const [owner] = useState(scope)
  const id = thread.workspace?.id
  const initial = useRef(initialPath)
  const active = useUI((s) => s.page === 'thread' && s.thread === thread.id)
  const bound = useData((s) =>
    s.threads.some((t) => t.id === thread.id && !t.origin && !!id && t.workspace?.id === id),
  )
  const ready = useStoreStatus((s) => s.ready && s.scope === owner)
  const work = useCode((s) => (s.owner === owner && bound && !thread.origin ? s.workspace : null))
  const state = useSyncExternalStore(work?.subscribe ?? noListen, work?.getState ?? noState)
  const [failure, error] = useState('')
  const allowed = active && ready && bound && !thread.origin
  const project = allowed && id && state?.project?.id === id && !state.opening ? state.project : undefined
  const context = useMemo(
    () => (work && project ? { owner, project, work, thread: thread.id } : undefined),
    [owner, project, work, thread.id],
  )
  if (state && context)
    return (
      <Browser
        key={context.project.lease}
        ctx={context}
        state={state}
        narrow={narrow}
        close={close}
        toChat={toChat}
        initial={initial}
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

function Browser({ ctx, state, narrow, close, toChat, initial }: Work) {
  const { work, project } = ctx
  const root = useRef<HTMLElement>(null)
  const live = useRef(true)
  const task = useRef<AbortController | undefined>(undefined)
  const serial = useRef(0)
  const [wide, layout] = useState(false)
  const [column, change] = useState<'auto' | 'files' | 'reader'>('auto')
  const [shown, show] = useState<Shown>()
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
  const split = !narrow && wide
  const browsing = !view || column === 'files' || (split && column !== 'reader')
  const open = !!view && (!browsing || split)
  const current = view ? tree.files.get(view.path) : undefined
  const stale = !!view && moved(view, tree, state)
  const fresh = !!current && !stale
  const blocked = state.writing || !!pending
  const ctxAt = useRef(ctx)
  ctxAt.current = ctx
  useLayoutEffect(() => {
    const host = root.current
    if (!host) return
    const measure = () => layout(host.clientWidth >= 625)
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    measure()
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      task.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!notice || notice.problem) return
    const id = setTimeout(() => tell(undefined), 2600)
    return () => clearTimeout(id)
  }, [notice])

  function problem(e: unknown) {
    tell({ text: safeError(e), problem: true })
  }
  function guard() {
    if (!live.current || ctxAt.current.project.lease !== ctx.project.lease) throw Error('此预览已关闭。')
    return check(ctx)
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
  function select(item: Item, lines?: Lines) {
    if (task.current) return
    void run(
      '读取 ' + item.name,
      async (signal) => {
        const choice = exact(ctx, item.choice)
        if (choice.kind === 'document') {
          const receipt = await readChoice(work, choice, { term: '', lines }, () => {
            signal.throwIfAborted()
            guard()
          })
          signal.throwIfAborted()
          guard()
          confirm(receipt)
          return
        }
        const source = await acquire(ctx, item, signal)
        signal.throwIfAborted()
        guard()
        show({ source, initial: lines, key: ++serial.current })
        change('auto')
      },
      item.path,
    )
  }
  const opener = useRef(select)
  opener.current = select
  useEffect(() => {
    if (!initial?.current) return
    const timer = setTimeout(() => {
      const raw = initial.current
      if (!live.current || !raw) return
      initial.current = undefined
      const result = initialTarget(raw, tree)
      if (result?.entry) {
        reveal({ path: result.entry.path })
        opener.current(result.entry, result.lines)
      } else if (result?.folder) reveal({ path: result.folder.path, folder: true })
      else tell({ text: '未在当前可用清单中找到该路径。请刷新目录或重新选择。', problem: true })
    }, 0)
    return () => clearTimeout(timer)
  }, [initial, tree])
  function refresh() {
    void run('更新目录与最近写入', async (signal) => {
      if (state.writing || state.running) throw Error('请等待项目任务结束后再刷新。')
      await work.checkFolder()
      signal.throwIfAborted()
      guard()
      await work.refresh()
      signal.throwIfAborted()
      guard()
      tell({ text: '目录已更新。' })
    })
  }
  function copy(content: string, label: string) {
    try {
      guard()
      if (!current || stale) throw Error('请先重新读取文件。')
      exact(ctx, current.choice)
      void copyText(content)
        .then(() => {
          if (live.current && sameThread(ctx.owner, ctx.thread, project.id))
            tell({ text: '已' + label + '。' })
        })
        .catch((e) => {
          if (live.current) problem(e)
        })
    } catch (e) {
      problem(e)
    }
  }
  function cite(picked: Chosen) {
    if (!view || !current || !fresh || blocked) return
    try {
      guard()
      const choice = exact(ctx, current.choice)
      const signal = new AbortController().signal
      confirm(
        excerpt(view, picked, project.id, async () => {
          if (guard().writing) throw Error('项目正在写入，请完成后重新核对。')
          await verifySnapshot(ctx, choice, view, signal)
          guard()
        }),
      )
    } catch (e) {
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
      await work.checkFolder()
      signal.throwIfAborted()
      guard()
      await flushProjectChat()
      signal.throwIfAborted()
      guard()
      await prepareProjectChat(project)
      await verifySnapshot(ctx, current.choice, view, signal)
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
  return (
    <section className="lypf" ref={root} aria-label="项目文件">
      {!(narrow && open) && (
        <Header
          name={project.name}
          narrow={narrow}
          close={close}
          refresh={refresh}
          busy={blocked || state.running}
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
          busy={!!pending}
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
                disabled={!fresh}
                onClick={() => copy(view.path, '复制路径')}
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
          <ConfirmQuote ctx={ctx} quote={review} close={() => confirm(undefined)} toChat={toChat} />
        </Suspense>
      )}
    </section>
  )
}
