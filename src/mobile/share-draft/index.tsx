import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronRight,
  CircleCheck,
  LockKeyhole,
  MessagesSquare,
  MessageSquarePlus,
  Plus,
  Search,
} from 'lucide-react'
import { scope, safeError, toast, useData, useStoreStatus, useUI, when } from '../../core/app'
import { useDraftList } from '../../core/drafts'
import { Modal, Spinner } from '../../ui/primitives'
import { appendTo, destinations, materialIssue, stillSame, targetIssue, type Target } from './model'
import './share-draft.css'

type Props = {
  files?: File[]
  text: string
  disabled?: boolean
  lock?: (state: boolean) => void
  close: () => void
}
const noFiles: File[] = []
function summary(target: Target) {
  return [
    target.where,
    target.private ? '仅本机' : '',
    target.draft.draft.trim() ? '有未发文字' : '',
    target.draft.attachments.length ? '已有 ' + target.draft.attachments.length + ' 份材料' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
const normalize = (s: string) => s.normalize('NFKC').toLocaleLowerCase().trim()
export default function ShareDraft({ files = noFiles, text, disabled, lock, close }: Props) {
  const state = useData(),
    view = useUI(),
    records = useDraftList((s) => s.items)
  const ready = useStoreStatus((s) => s.ready)
  const [owner] = useState(scope)
  const { here, list, fresh } = useMemo(() => destinations(view, state, records), [view, state, records])
  const [anchor] = useState(here?.key)
  const switched = anchor !== here?.key
  const [picker, open] = useState(false)
  const [picked, select] = useState<Target>()
  const [query, search] = useState('')
  const [limit, extend] = useState(20)
  const [message, problem] = useState('')
  const [progress, stage] = useState(0)
  const active = useRef<AbortController | undefined>(undefined)
  const [cancelled, cancelling] = useState(false)
  useLayoutEffect(
    () => () => {
      active.current?.abort()
      active.current = undefined
    },
    [],
  )
  useLayoutEffect(() => {
    problem('')
  }, [files, text])
  const input = { files, text }
  const invalid = materialIssue(files)
  const hereIssue = switched
    ? '当前对话已切换，请重新选择加入位置。'
    : here && !invalid
      ? targetIssue(here, input)
      : ''
  const newIssue = targetIssue(fresh, input)
  const rows = useMemo(() => {
    const term = normalize(query)
    return term ? list.filter((t) => normalize(t.title + ' ' + t.where).includes(term)) : list
  }, [list, query])
  const valid =
    picked &&
    stillSame(
      picked,
      list.find((t) => t.key === picked.key),
    )
  const selectedIssue = picked
    ? valid
      ? targetIssue(picked, input)
      : '目标或草稿有变化，请重新选择。'
    : ''
  const blocked = disabled || !!progress || !ready || !!invalid
  const more = list.some((t) => switched || !t.current)
  const cancel = () => {
    if (!active.current) return
    cancelling(true)
    active.current.abort()
  }
  const back = () => {
    if (active.current) {
      cancel()
      return
    }
    open(false)
    select(undefined)
    search('')
    problem('')
    extend(20)
  }
  const add = async (target: Target) => {
    if (blocked || active.current || scope() !== owner) return
    const controller = new AbortController()
    active.current = controller
    lock?.(true)
    cancelling(false)
    problem('')
    try {
      const truncated = await appendTo(target, input, controller.signal, stage)
      if (active.current !== controller || scope() !== owner) return
      close()
      if (truncated)
        toast(
          '已加入 ' + files.length + ' 份材料，其中 ' + truncated + ' 份仅读取前 12 万字，请核对。',
          'alert',
        )
      else toast(files.length ? '已加入 ' + files.length + ' 份材料，可继续补写。' : '文字已加入草稿。')
    } catch (error) {
      if (active.current === controller && scope() === owner)
        problem(controller.signal.aborted ? '已取消，原草稿没有改动。' : safeError(error))
    } finally {
      if (active.current === controller) {
        active.current = undefined
        stage(0)
        lock?.(false)
      }
    }
  }
  const loading = progress > 0 && (
    <div className="ly-sd-loading">
      <span role="status">
        <Spinner /> {cancelled ? '正在取消…' : '正在读取 ' + progress + ' / ' + files.length}
      </span>
      <button type="button" disabled={cancelled} onClick={cancel}>
        取消读取
      </button>
    </div>
  )
  return (
    <section className="ly-sd" aria-label="加入对话草稿">
      {!picker && loading}
      {!progress && here && !switched && (
        <button
          type="button"
          className="ly-sd-here"
          disabled={blocked || !!hereIssue}
          onClick={() => void add(here)}
        >
          <span className="ly-sd-symbol">
            <Plus size={18} />
          </span>
          <span>
            <b>{files.length ? (here.thread ? '加入当前对话' : '加入当前草稿') : '追加到当前输入框'}</b>
            <small>{[here.title, summary(here)].filter(Boolean).join(' · ')}</small>
          </span>
          <ChevronRight size={17} />
        </button>
      )}
      {!progress && (
        <div className="ly-sd-actions">
          <button type="button" disabled={blocked || !!newIssue} onClick={() => void add(fresh)}>
            <MessageSquarePlus size={17} />
            {here || list.length ? '另起对话' : '放入新对话'}
          </button>
          {more && (
            <button
              type="button"
              disabled={blocked}
              aria-haspopup="dialog"
              onClick={() => {
                problem('')
                open(true)
              }}
            >
              <MessagesSquare size={17} />
              选择对话
            </button>
          )}
        </div>
      )}
      {!picker && !progress && !message && !invalid && !hereIssue && !newIssue && (
        <small className="ly-sd-hint">只加入草稿，不自动发送。</small>
      )}
      {!picker && (message || invalid || hereIssue || newIssue) && (
        <p className="ly-sd-error" role="alert">
          {message || invalid || hereIssue || newIssue}
        </p>
      )}
      {picker &&
        createPortal(
          <Modal
            title="选择本机对话"
            extra={list.length > 5 ? 'ly-sd-picker ly-sd-long' : 'ly-sd-picker'}
            small
            close={back}
            hint={
              files.length
                ? '加入 ' + files.length + ' 份材料' + (text.trim() ? '和随附文字' : '') + '，保留原草稿。'
                : '追加分享文字，保留原草稿与附件。'
            }
            foot={
              loading || (
                <>
                  {picked && (
                    <div className="ly-sd-target" role="status">
                      <strong>{valid ? '将加入「' + picked.title + '」' : '请重新核对目标'}</strong>
                      {valid && (
                        <small>
                          {[summary(picked), picked.updated ? when(picked.updated) : '']
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      )}
                    </div>
                  )}
                  {(selectedIssue || message) && (
                    <p className="ly-sd-error" role="alert">
                      {selectedIssue || message}
                    </p>
                  )}
                  <button type="button" className="btn" onClick={back}>
                    返回
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={blocked || !valid || !!selectedIssue}
                    onClick={() => {
                      if (picked) void add(picked)
                    }}
                  >
                    加入草稿
                  </button>
                </>
              )
            }
          >
            <label className="ly-sd-find">
              <Search size={17} />
              <input
                type="search"
                value={query}
                aria-label="搜索对话、项目或文件夹"
                placeholder="搜索对话、项目或文件夹"
                disabled={!!progress}
                onChange={(e) => {
                  e.currentTarget.closest('.modal-scroll')?.scrollTo({ top: 0 })
                  search(e.currentTarget.value)
                  select(undefined)
                  problem('')
                  extend(20)
                }}
              />
            </label>
            <div className="ly-sd-list" role="group" aria-label="本机对话列表">
              {rows.slice(0, limit).map((t) => {
                const chosen = !!valid && picked?.key === t.key
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={chosen}
                    disabled={!!progress}
                    onClick={() => {
                      select(t)
                      problem('')
                    }}
                  >
                    <span>
                      <span className="ly-sd-row">
                        <strong>
                          {t.private && <LockKeyhole size={13} />}
                          {t.title}
                        </strong>
                        {t.updated && <time>{when(t.updated)}</time>}
                      </span>
                      {(t.current || summary(t)) && (
                        <small>{[t.current ? '当前' : '', summary(t)].filter(Boolean).join(' · ')}</small>
                      )}
                    </span>
                    {chosen && <CircleCheck size={20} />}
                  </button>
                )
              })}
              {!rows.length && <p>没有匹配的本机对话，试试其他标题或项目名。</p>}
              {limit < rows.length && (
                <button type="button" disabled={!!progress} onClick={() => extend(limit + 30)}>
                  显示更多对话
                </button>
              )}
            </div>
            <p className="footnote">只列出本机可追加的对话。点击「加入草稿」后仍需手动发送。</p>
          </Modal>,
          document.body,
        )}
    </section>
  )
}
