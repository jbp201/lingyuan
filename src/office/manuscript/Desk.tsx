import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { safeError, threadById, useData, useStoreStatus, useUI } from '../../core/app'
import { Modal, Spinner } from '../../ui/primitives'
import { changeEvent, listStudioItems } from '../../studio/library'
import type { PaperVersion, Work } from '../../studio/model'
import { candidates, linked, localSession, type Context, type LocalItem, type OfficeText } from './access'
import './compare.css'

export type CompareProps = Context & { close: () => void }
export type View<T extends OfficeText> = {
  current: Work<T>
  older?: Work<T>
  version?: PaperVersion
  busy: boolean
  check: (run: () => void) => void
  verify: () => Promise<void>
}
type Previous<T extends OfficeText> = { older: Work<T> } | { version: PaperVersion }
type Group = 'thread' | 'history' | 'shelf'
export function stamp(t?: number) {
  return t
    ? new Date(t).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
}
export default function Desk<T extends OfficeText>({
  id,
  thread,
  close,
  kind,
  title,
  children,
}: CompareProps & { kind: T['kind']; title: string; children: (view: View<T>) => ReactNode }) {
  const [session] = useState(() => localSession<T>({ id, thread }, kind))
  const [current, load] = useState<Work<T>>()
  const [previous, select] = useState<Previous<T>>()
  const [recent, list] = useState<LocalItem[]>([])
  const [shelf, catalog] = useState<LocalItem[]>()
  const [tab, choose] = useState<Group>('thread')
  const [query, filter] = useState('')
  const [max, expand] = useState(30)
  const [error, alert] = useState('')
  const [stale, invalidate] = useState(false)
  const [pending, wait] = useState(true)
  const serial = useRef(0)
  const live = useStoreStatus((s) => s.ready && s.scope === session.owner)
  const local = useData((s) =>
    linked(
      s.threads.find((t) => t.id === thread),
      id,
      kind,
    ),
  )
  const active = useUI((s) => s.page === 'thread' && s.thread === thread)
  const data = current?.content
  const versions = data?.kind === 'document' ? (data.review?.versions ?? []) : []
  const kindName = kind === 'document' ? '文稿' : '工作簿'
  const oldName = kind === 'document' ? '旧稿' : '旧表'
  const newName = kind === 'document' ? '现稿' : '现表'

  function guard(job: () => Promise<() => void>) {
    const epoch = ++serial.current
    wait(true)
    alert('')
    void job()
      .then((apply) => {
        if (epoch !== serial.current || !session.active()) return
        wait(false)
        apply()
      })
      .catch((reason) => {
        if (epoch === serial.current && session.active()) {
          wait(false)
          alert(safeError(reason))
        }
      })
  }
  function reset() {
    select(undefined)
    load(undefined)
    invalidate(false)
    catalog(undefined)
    filter('')
    expand(30)
    guard(async () => {
      const next = await session.load(id)
      const rows = candidates(threadById(thread)!, session.owner, id, kind)
      return () => {
        load(next)
        list(rows)
        choose(
          !rows.length && next.content.kind === 'document' && next.content.review?.versions.length
            ? 'history'
            : 'thread',
        )
      }
    })
  }
  function group(key: Group) {
    filter('')
    choose(key)
    expand(30)
    alert('')
    if (key === 'shelf' && !shelf)
      guard(async () => {
        const summaries = await listStudioItems(session.owner)
        session.guard()
        const rows = summaries
          .filter((s) => s.id !== id && s.kind === kind)
          .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))
        return () => catalog(rows)
      })
  }
  function compare(key?: string, version?: PaperVersion) {
    if (!current || pending || stale) return
    guard(async () => {
      await session.verify(current)
      if (version) return () => select({ version })
      if (!key || key === current.id) throw Error('请选择另一份已保存的作品。')
      const older = await session.load(key)
      await session.verify(current)
      return () => select({ older })
    })
  }
  async function verify() {
    const epoch = serial.current
    if (!current || !previous || pending || stale) throw Error('选择已变化，请重新载入后核对。')
    session.guard()
    if ('older' in previous) await session.verify(previous.older)
    await session.verify(current)
    if (epoch !== serial.current) throw Error('选择已变化，请重新载入后核对。')
    session.guard()
  }
  function check(run: () => void) {
    if (!current || !previous || pending || stale) return
    guard(async () => {
      await verify()
      return run
    })
  }

  useEffect(() => {
    reset()
    return () => {
      serial.current++
    }
  }, [])
  useEffect(() => {
    const changed = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (
        detail?.scope !== session.owner ||
        (detail.id !== current?.id &&
          (!previous || !('older' in previous) || detail.id !== previous.older.id))
      )
        return
      serial.current++
      wait(false)
      invalidate(true)
      alert('')
    }
    window.addEventListener(changeEvent, changed)
    return () => window.removeEventListener(changeEvent, changed)
  }, [current, previous, session])
  if (!live || !active || !local || !session.active()) return null

  const needle = query.trim().toLowerCase()
  const candidatesForTab = tab === 'thread' ? recent : (shelf ?? [])
  const choices = candidatesForTab.filter((o) => o.title.toLowerCase().includes(needle))
  const resetButton = (
    <button type="button" className="text-btn" onClick={reset}>
      <RefreshCw size={14} />
      重新载入
    </button>
  )
  const history = previous && 'version' in previous
  return (
    <Modal
      title={title}
      hint={current ? newName + ' · ' + current.title : undefined}
      close={close}
      extra={'ly-mcmp' + (previous ? ' ly-mcmp-wide' : '')}
      wide={!!previous}
    >
      {pending && (
        <div role="status" className="loading">
          <Spinner />
          正在核对本机版本
        </div>
      )}
      {error && (
        <div role="alert" className="alert-panel">
          {error} {resetButton}
        </div>
      )}
      {stale ? (
        <p role="alert" className="alert-panel">
          作品已更新，请重新选择后比较。 {resetButton}
        </p>
      ) : (
        current &&
        (previous ? (
          <>
            <div className="ly-mcmp-pair">
              <button
                type="button"
                className="text-btn"
                disabled={pending}
                onClick={() => {
                  alert('')
                  select(undefined)
                }}
              >
                <ArrowLeft size={15} />
                另选{oldName}
              </button>
              <div>
                <strong>{history ? previous.version.name : previous.older.title}</strong>
                <small>
                  {history
                    ? '历史正文 · ' + stamp(previous.version.created)
                    : oldName + ' · ' + stamp(previous.older.updatedAt)}
                  {'　→　' + newName + ' · ' + stamp(current.updatedAt)}
                </small>
              </div>
            </div>
            {history && (
              <p className="ly-mcmp-note">
                历史版本只保存正文。可核对文字和标记，无法比对当时的题录字段与原图。
              </p>
            )}
            {children({ current, ...previous, busy: pending, check, verify })}
          </>
        ) : (
          <>
            <p className="ly-mcmp-note">
              选择{kind === 'sheet' ? '旧工作簿' : '一份旧稿'}。只在本机比较已保存的内容，不合并、不覆盖。
            </p>
            <div className="ly-mcmp-tabs" role="group" aria-label={oldName + '来源'}>
              <button
                type="button"
                disabled={pending}
                aria-pressed={tab === 'thread'}
                onClick={() => group('thread')}
              >
                本对话
              </button>
              {kind === 'document' && !!versions.length && (
                <button
                  type="button"
                  disabled={pending}
                  aria-pressed={tab === 'history'}
                  onClick={() => group('history')}
                >
                  历史正文
                </button>
              )}
              <button
                type="button"
                disabled={pending}
                aria-pressed={tab === 'shelf'}
                onClick={() => group('shelf')}
              >
                科研办公
              </button>
            </div>
            {tab === 'history' ? (
              <>
                <small className="ly-mcmp-note">仅比较正文，历史版本不含当时的插图与题录副本。</small>
                <div className="ly-mcmp-list">
                  {versions.map((v, i) => (
                    <button type="button" disabled={pending} key={i} onClick={() => compare(undefined, v)}>
                      <span>
                        <b>{v.name}</b>
                        <small>
                          {stamp(v.created)} · {v.text.length.toLocaleString()} 字符
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                {candidatesForTab.length > 6 && (
                  <input
                    value={query}
                    onChange={(e) => {
                      filter(e.target.value)
                      expand(30)
                    }}
                    aria-label={'查找旧' + kindName}
                    placeholder="按名称查找"
                    className="input"
                    type="search"
                  />
                )}

                <div className="ly-mcmp-list">
                  {choices.slice(0, max).map((v) => (
                    <button type="button" disabled={pending} key={v.id} onClick={() => compare(v.id)}>
                      <span>
                        <b>{v.title}</b>
                        <small>
                          {v.updatedAt ? stamp(v.updatedAt) : stamp(v.messageTime) + ' · 使用当前保存版本'}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
                {choices.length > max && (
                  <button type="button" className="text-btn" onClick={() => expand(max + 30)}>
                    显示更多
                  </button>
                )}
                {!pending && !choices.length && (
                  <p className="ly-mcmp-note">
                    {query
                      ? '没有符合条件的' + kindName + '。'
                      : tab === 'thread'
                        ? '本对话中没有其他' + kindName + '，可从科研办公选择。'
                        : '当前资料空间没有其他' + kindName + '。'}
                  </p>
                )}
              </>
            )}
          </>
        ))
      )}
    </Modal>
  )
}
