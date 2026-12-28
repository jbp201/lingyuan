import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import {
  BookCheck,
  CheckCheck,
  ChevronLeft,
  ClipboardList,
  Download,
  FolderOpen,
  LibraryBig,
  LoaderCircle,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { errorText } from '../../studio/model'
import { Dialog, ErrorLine } from '../ui'
import {
  addStudies,
  candidate,
  changeRow,
  makeReview,
  material,
  uuid,
  type Candidate,
  type Review,
  type ReviewSummary,
  type WorkspaceProps,
} from './model'
import { listReviews, loadReview, removeReview, saveReview } from './library'
import { ReviewSession } from './session'
import { Settings } from './Settings'
import { Matrix } from './Matrix'
import { StudyPane } from './StudyPane'
import { ReviewOutput } from './ReviewOutput'
import { CheckCitations } from './CheckCitations'
import { AddStudies } from './AddStudies'
import './workspace.css'
import { remember, resumeReview, forgetReview } from './return-point'

type Screen = 'settings' | 'sources' | 'citations' | 'output'
type EditorProps = {
  api: WorkspaceProps
  session: ReviewSession
  leave: () => void
  copy: (review: Review) => Promise<void>
  id: string
  pick: (id: string) => void
}
const statusNames = { saved: '已保存到本机', dirty: '待保存', writing: '保存中', error: '未保存' }

function Editor({ api, session, leave, copy, id, pick }: EditorProps) {
  const { review, status, error } = useSyncExternalStore(session.subscribe, session.read)
  const [screen, open] = useState<Screen>()
  const [message, set] = useState('')
  const [warning, fail] = useState('')
  const row = review.rows.find((r) => r.id === id)
  const close = () => open(undefined)
  const edit = (id: string) => {
    pick(id)
    close()
    set('')
    fail('')
  }
  const add = (items: Candidate[]) => {
    const { next, newRows, skipped } = addStudies(session.read().review, items)
    session.write(next)
    close()
    set('新增 ' + newRows.length + ' 条' + (skipped ? '，跳过 ' + skipped + ' 条重复记录。' : '。'))
  }
  const original = (open: () => void) => {
    void session
      .flush()
      .then(() => {
        remember(api.scope, review.id, id)
        open()
      })
      .catch((error) => fail(errorText(error)))
  }
  const guarded: WorkspaceProps = {
    ...api,
    open: (kind, id, locator) => original(() => api.open(kind, id, locator)),
    openNote: api.openNote ? (id) => original(() => api.openNote!(id)) : undefined,
  }
  return (
    <>
      <div className="lyr-top">
        <button className="icon-btn" aria-label="返回综述列表" title="返回综述列表" onClick={leave}>
          <ChevronLeft size={18} />
        </button>
        <div className="row-data">
          <strong>{review.title}</strong>
          <small>
            {status === 'saved' && <CheckCheck size={13} />} {statusNames[status]}
          </small>
        </div>
        <button className="btn sm" onClick={() => open('sources')}>
          <Plus size={15} />
          添加资料
        </button>
        <button className="btn sm primary" disabled={!review.rows.length} onClick={() => open('output')}>
          <Download size={15} />
          核验与输出
        </button>
      </div>
      <div className="lyr-actions">
        <button className="text-btn" onClick={() => open('settings')}>
          <ClipboardList size={15} />
          范围与标准
        </button>
        <button className="text-btn" disabled={!review.rows.length} onClick={() => open('citations')}>
          <BookCheck size={15} />
          引文回查
        </button>
        {message && (
          <span role="status" className="lyr-caption">
            {message}
          </span>
        )}
      </div>
      {error && (
        <div className="alert-panel" role="alert">
          <span className="flex-1">{error}</span>
          <button className="btn sm" onClick={() => void copy(review)}>
            另存副本
          </button>
        </div>
      )}
      <ErrorLine message={warning} clear={() => fail('')} />
      {row ? (
        <StudyPane
          key={row.id}
          api={guarded}
          review={review}
          row={row}
          go={edit}
          back={() => edit('')}
          change={(patch) => session.write((value) => changeRow(value, row.id, patch))}
          remove={() => {
            session.write((value) => ({ ...value, rows: value.rows.filter((r) => r.id !== row.id) }))
            edit('')
          }}
        />
      ) : (
        <Matrix review={review} edit={edit} add={() => open('sources')} />
      )}
      {screen === 'settings' && (
        <Settings
          initial={review}
          close={close}
          save={(patch) => {
            session.write(patch)
            close()
          }}
        />
      )}
      {screen === 'sources' && <AddStudies api={guarded} review={review} submit={add} close={close} />}
      {screen === 'citations' && <CheckCitations api={guarded} review={review} edit={edit} close={close} />}
      {screen === 'output' && <ReviewOutput api={guarded} review={review} edit={edit} close={close} />}
    </>
  )
}

function Shelf({
  api,
  items,
  submit,
  erase,
  busy,
}: {
  api: WorkspaceProps
  items: ReviewSummary[]
  submit: (id: string, newTitle: string, question: string, add: boolean) => void
  erase: (id: string) => void
  busy: boolean
}) {
  const [title, name] = useState(api.seed ? api.seed.title + ' · 综述' : '')
  const [question, ask] = useState('')
  const [remove, confirm] = useState<ReviewSummary>()
  const seeds = api.seed?.items.length || new Set(api.picks?.map((h) => h.source.id)).size
  const [include, check] = useState(!!seeds)
  return (
    <div className="lyr-shelf">
      <section className="lyr-start">
        <div className="lyr-intro">
          <span>
            <LibraryBig size={23} />
          </span>
          <div>
            <h2>建立一份可回查的综述</h2>
            <p>逐篇筛选，给研究问题、样本、方法、结果和局限关联证据。整理后可输出到 Word 或 Excel。</p>
          </div>
        </div>
        {!!seeds && (
          <label className="lyr-check">
            <input type="checkbox" checked={include} onChange={(e) => check(e.target.checked)} />
            <span>
              {api.seed
                ? '将本次选择的 ' + seeds + ' 条题录加入打开的综述。'
                : '加入已选摘录对应的 ' + seeds + ' 份资料。可在证据夹中逐条关联摘录。'}
            </span>
          </label>
        )}
        <label className="field">
          <span>综述名称</span>
          <input
            placeholder="例如，数字化课堂的形成性评价"
            maxLength={100}
            value={title}
            onChange={(e) => name(e.target.value)}
          />
        </label>
        <label className="field">
          <span>研究问题</span>
          <textarea
            rows={3}
            value={question}
            onChange={(e) => ask(e.target.value)}
            maxLength={2000}
            placeholder="明确对象、场景、比较条件和关注指标。"
          />
        </label>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() => submit('', title, question, include)}
        >
          <Plus size={16} />
          {include ? '新建并加入' : '新建综述矩阵'}
        </button>
        <p className="lyr-caption">
          本机加密保存，当前账号独立使用。综述工作记录与导出的成果文件分开保存。
        </p>
      </section>
      <section className="lyr-recent">
        <h3>我的综述 · {items.length}</h3>
        {!items.length && (
          <div className="lyr-empty">
            <FolderOpen size={22} />
            <p>创建后可以随时回来补写和核验。</p>
          </div>
        )}
        {items.map((item) => (
          <div className="lyr-work" key={item.id}>
            <button disabled={busy} onClick={() => submit(item.id, '', '', include)}>
              <strong>{item.title}</strong>
              <small>
                {item.count} 条记录 · 纳入 {item.included} 条 ·{' '}
                {new Date(item.revision).toLocaleDateString('zh-CN')}
              </small>
              {include && <span>打开并加入本次选择</span>}
            </button>
            <button
              className="icon-btn"
              disabled={busy}
              aria-label={'移除 ' + item.title}
              onClick={() => confirm(item)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </section>
      {remove && (
        <Dialog
          title="删除综述"
          close={() => confirm(undefined)}
          footer={
            <>
              <button className="btn" onClick={() => confirm(undefined)}>
                取消
              </button>
              <button
                className="btn negative"
                onClick={() => {
                  erase(remove.id)
                  confirm(undefined)
                }}
              >
                确认删除
              </button>
            </>
          }
        >
          <p>
            将删除「{remove.title}」的筛选、字段和全部摘录。原始题录、笔记和文件会保留。此操作无法撤销。
          </p>
        </Dialog>
      )}
    </div>
  )
}

export default function ReviewWorkspace(api: WorkspaceProps) {
  const { scope } = api
  const [returning] = useState(() => resumeReview(scope))
  const [session, begin] = useState<ReviewSession>()
  const [rowId, pickRow] = useState('')
  const [items, list] = useState<ReviewSummary[]>([])
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const root = useRef<HTMLDialogElement>(null)
  const live = useRef(false)
  const work = useRef<ReviewSession | undefined>(undefined)
  const seed = useMemo(
    () =>
      api.seed?.items.map((s) => candidate(s, api.seed!.workId, api.seed!.title)) || [
        ...new Map((api.picks || []).map((h) => [h.source.id, material(h.source)])).values(),
      ],
    [api.seed, api.picks],
  )
  const refresh = async () => {
    const rows = await listReviews(scope)
    if (live.current) list(rows)
  }
  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    wait(true)
    fail('')
    try {
      await fn()
    } catch (error) {
      if (live.current) fail(errorText(error))
    } finally {
      if (live.current) wait(false)
    }
  }
  const mount = (review: Review) => {
    if (!live.current) return
    const next = new ReviewSession(scope, review)
    work.current = next
    pickRow('')
    begin(next)
  }
  const submit = (id: string, title: string, question: string, include: boolean) =>
    void run(async () => {
      const initial = id ? await loadReview(scope, id) : makeReview(title, question, api.seed?.style)
      const { next, newRows } = addStudies(initial, include ? seed : [])
      const current = !id || newRows.length ? await saveReview(scope, next) : initial
      mount(current)
    })
  const leave = () =>
    void run(async () => {
      await session?.flush()
      work.current = undefined
      pickRow('')
      begin(undefined)
      await refresh()
    })
  const finish = () =>
    void run(async () => {
      await session?.flush()
      forgetReview()
      api.close()
    })
  const erase = (id: string) =>
    void run(async () => {
      await removeReview(scope, id)
      await refresh()
    })
  useEffect(() => {
    live.current = true
    const dialog = root.current!
    dialog.showModal()
    let valid = true
    void refresh().catch((e) => fail(errorText(e)))
    if (returning) {
      forgetReview()
      void loadReview(scope, returning.review)
        .then((saved) => {
          if (!valid) return
          mount(saved)
          if (saved.rows.some((row) => row.id === returning.row)) pickRow(returning.row)
        })
        .catch((e) => {
          if (valid) fail(errorText(e))
        })
    }
    const hide = () => {
      if (document.hidden) void work.current?.flush().catch(() => {})
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      valid = false
      live.current = false
      document.removeEventListener('visibilitychange', hide)
      dialog.close()
      void work.current?.flush().catch(() => {})
    }
  }, [scope])
  useEffect(() => {
    const back = (event: Event) => {
      if (
        event.defaultPrevented ||
        Array.from(document.querySelectorAll('dialog[open]')).at(-1) !== root.current
      )
        return
      event.preventDefault()
      if (rowId) pickRow('')
      else if (session) leave()
      else finish()
    }
    window.addEventListener('lingyuan:back', back)
    return () => window.removeEventListener('lingyuan:back', back)
  })
  return createPortal(
    <dialog
      className="lyr-root"
      aria-label="综述工作台"
      ref={root}
      onCancel={(e) => {
        e.preventDefault()
        if (e.target === e.currentTarget) {
          if (rowId) pickRow('')
          else finish()
        }
      }}
    >
      <header className="lyr-header">
        <h2>
          <LibraryBig size={19} />
          综述工作台
        </h2>
        <button className="icon-btn" aria-label="关闭综述工作台" onClick={finish}>
          <X size={19} />
        </button>
      </header>
      <ErrorLine message={error} clear={() => fail('')} />
      {session ? (
        <Editor
          api={api}
          id={rowId}
          pick={pickRow}
          session={session}
          key={session.read().review.id}
          leave={leave}
          copy={(review) =>
            run(async () =>
              mount(
                await saveReview(scope, {
                  ...review,
                  title: review.title + ' · 副本',
                  id: uuid(),
                  revision: 0,
                }),
              ),
            )
          }
        />
      ) : (
        <Shelf api={api} items={items} busy={busy} submit={submit} erase={erase} />
      )}
      {busy && (
        <div className="lyr-overlay" role="status">
          <LoaderCircle className="spin" size={22} />
          正在保存或打开…
        </div>
      )}
    </dialog>,
    document.body,
  )
}
