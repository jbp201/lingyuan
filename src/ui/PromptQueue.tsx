import { maskText } from '../shared/credential-preview'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  ChevronRight,
  CornerUpLeft,
  ListOrdered,
  Pause,
  Pencil,
  Play,
  Trash2,
} from 'lucide-react'
import { openThread, safeError, scope, show, threadById, toast, ui, useData } from '../core/app'
import { dequeue, editQueueItem, holdQueue, moveQueueItem, resumeQueue } from '../core/runner'
import { holdNames, localEditable, queueOf } from '../core/prompt-queue'
import { marked, scheduleSupplement, supplementTarget } from '../core/supplement'
import type { ChatEntry, Thread } from '../core/types'
import { effortNames } from '../engine/effort'
import { restoreQuestion } from '../conversation-context/fresh'
import { IconButton, Modal, errorCaption } from './primitives'
import './prompt-queue.css'

type Props = {
  thread: Thread
  edit?: (item: ChatEntry) => void
}
type Review = { item: ChatEntry; value: string; automatic: boolean; kind: 'edit' | 'remove' }

function restoreDraft(thread: Thread, item: ChatEntry, edit?: Props['edit']) {
  if (edit) {
    if (item.attachments?.length) {
      holdQueue(thread.id, 'manual')
      openThread(thread.id)
      toast('已切到主对话，可在这里一起取回附件。')
      return true
    }
    if (!dequeue(thread.id, item.id)) return false
    edit(item)
    return true
  }
  if (ui().thread !== thread.id) return false
  const { draft, attachments } = ui()
  const files = item.attachments || []
  const returned = files.filter((file) => !attachments.some((other) => other.id === file.id))
  const combined = [...attachments, ...returned]
  const tables = combined.filter((file) => file.analysis)
  const text = restoreQuestion(item, draft, '\n')
  if (text.length > 60000) throw Error('合并后超过输入长度。请先保存当前草稿。')
  if (
    combined.length > 10 ||
    tables.length > 3 ||
    (!!tables.length && tables.length !== combined.length) ||
    files.some((file) => attachments.some((other) => other.id === file.id && other !== file))
  )
    throw Error('两组附件不适合一起发送，请先处理输入框里的附件。')
  if (!dequeue(thread.id, item.id)) return false
  show({ draft: text, attachments: combined, mode: tables.length ? 'execute' : ui().mode })
  requestAnimationFrame(() => {
    if (ui().thread === thread.id) document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()
  })
  return true
}

export default function PromptQueue({ thread, edit }: Props) {
  const [opened, showList] = useState(false)
  const [review, inspect] = useState<Review>()
  const [error, fail] = useState('')
  const [owner] = useState(scope)
  const bindings = useData((s) => s.bindings)
  const rows = queueOf(thread)
  const id = thread.id
  const held = thread.queueHold
  useEffect(
    () => () => {
      if (scope() === owner && threadById(id)?.queueHold === 'editing') holdQueue(id, 'manual')
    },
    [id, owner],
  )
  const active = review && rows.some((m) => m.id === review.item.id) ? review : undefined
  useEffect(() => {
    if (review && !active) {
      inspect(undefined)
      if (scope() === owner && threadById(id)?.queueHold === 'editing') holdQueue(id, 'manual')
    }
  }, [review, active, id, owner])
  if (!rows.length || thread.origin || scope() !== owner) return null
  const toggle = () => {
    fail('')
    if (held) resumeQueue(id)
    else holdQueue(id, 'manual')
  }
  const begin = (item: ChatEntry, kind: Review['kind']) => {
    if (!held) holdQueue(id, 'editing')
    inspect({ item, kind, automatic: !held, value: item.text })
    fail('')
  }
  const finish = (apply: boolean, closing = false) => {
    if (scope() !== owner) return
    try {
      if (active) {
        if (apply && active.kind === 'edit')
          editQueueItem(id, active.item.id, active.item.text, active.value)
        if (apply && active.kind === 'remove' && !dequeue(id, active.item.id))
          throw Error('当前条目已变化，请重新核对。')
        inspect(undefined)
        // A stop or failure while this editor is open keeps the queue paused.
        if (active.automatic && threadById(id)?.queueHold === 'editing') resumeQueue(id)
      }
      fail('')
      if (closing) showList(false)
    } catch (e) {
      fail(safeError(e))
    }
  }
  const take = (item: ChatEntry) => {
    if (scope() !== owner) return
    try {
      if (restoreDraft(thread, item, edit)) {
        showList(false)
        fail('')
      } else fail('这条要求已变化，请查看最新任务。')
    } catch (e) {
      fail(safeError(e))
    }
  }
  const join = (item: ChatEntry) => {
    try {
      scheduleSupplement(thread.id, item.id, !!item.supplementFor)
      fail('')
      if (!item.supplementFor) showList(false)
    } catch (e) {
      if (opened) fail(safeError(e))
      else toast(safeError(e), 'alert')
    }
  }
  const label = held ? '继续队列' : '暂停队列'
  const reason = held ? holdNames[held] : ''
  const supplement = marked(thread)
  const top = supplement ?? rows[0]
  return (
    <>
      <div className="ly-queue-strip" data-held={!!held} role="group" aria-label="待发队列">
        <button
          type="button"
          className="ly-queue-expand"
          onClick={() => showList(true)}
          aria-label={'查看待发队列，共 ' + rows.length + ' 条'}
          aria-haspopup="dialog"
        >
          <ListOrdered size={15} />
          <strong aria-live="polite" aria-atomic="true">
            {held ? '待发' : supplement ? '待补充' : '排队中'} · {rows.length}
          </strong>
          <span>
            {held && held !== 'manual' ? reason + ' · ' : ''}
            {(top.freshTurn ? '不带上文 · ' : '') + maskText(top.text)}
          </span>
          <ChevronRight size={14} />
        </button>
        {(supplement || (rows.length === 1 && supplementTarget(thread, top))) && (
          <button
            type="button"
            className="ly-queue-shortcut"
            title={
              supplement ? '改回单独排队' : '不打断已有操作，在下一次模型请求时补入。未赶上时保留并暂停。'
            }
            onClick={() => join(top)}
          >
            {supplement ? '取消补充' : '补充本轮'}
          </button>
        )}
        <button
          type="button"
          aria-label={label}
          title={held && rows.length > 1 ? '依次发送所有待发消息' : label}
          onClick={toggle}
        >
          {held ? <Play size={14} /> : <Pause size={14} />}
          {held ? (rows.length > 1 ? '继续全部' : '继续') : '暂停'}
        </button>
      </div>
      {opened &&
        createPortal(
          <Modal
            title={'待发队列 · ' + rows.length}
            close={() => finish(false, true)}
            hint={
              active
                ? active.kind === 'edit'
                  ? '保存后沿用这条要求的模型和附件。'
                  : '只移除这条要求，保留原文件。'
                : held
                  ? reason + '。继续后依次发送，保留每条消息原来的模型。'
                  : '按顺序发送。暂停队列不影响当前任务。'
            }
            extra="ly-queue-modal"
            foot={
              active ? (
                <>
                  <button className="btn" onClick={() => finish(false)}>
                    取消
                  </button>
                  <button
                    className={active.kind === 'edit' ? 'btn primary' : 'btn danger'}
                    disabled={
                      active.kind === 'edit' && (!active.value.trim() || active.value.trim().length > 60000)
                    }
                    onClick={() => finish(true)}
                  >
                    {active.kind === 'edit' ? '保存修改' : '确认移除'}
                  </button>
                </>
              ) : (
                <>
                  <button className="btn" onClick={() => finish(false, true)}>
                    关闭
                  </button>
                  <button className={held ? 'btn primary' : 'btn'} onClick={toggle}>
                    {held ? <Play size={15} /> : <Pause size={15} />}
                    {label}
                  </button>
                </>
              )
            }
          >
            {errorCaption(error)}
            {active ? (
              <div className="ly-queue-edit">
                {active.kind === 'edit' ? (
                  <>
                    <textarea
                      className="input"
                      autoFocus
                      rows={6}
                      aria-label="编辑排队要求"
                      value={active.value}
                      onChange={(e) => inspect({ ...active, value: e.currentTarget.value })}
                    />
                    <small>{active.value.trim().length.toLocaleString()} / 60,000</small>
                  </>
                ) : (
                  <p>{maskText(active.item.text)}</p>
                )}
                {active.automatic && thread.queueHold === 'editing' && (
                  <p className="footnote">操作期间暂缓发送，关闭后继续。</p>
                )}
              </div>
            ) : (
              <ol className="ly-queue-items">
                {rows.map((item, i) => {
                  const plan = bindings.find((b) => b.id === item.bindingId)
                  const files = item.attachments || []
                  const local = localEditable(item)
                  return (
                    <li key={item.id}>
                      <div className="ly-queue-label">
                        <b>{i + 1}</b>
                        <span>
                          {[
                            item.origin,
                            item.freshTurn ? '本轮不带上文' : undefined,
                            plan?.name || '原方案不可用',
                            item.effort && (item.effortOnce || item.effort !== 'auto')
                              ? (item.effortOnce ? '单次 · ' : '') + effortNames[item.effort]
                              : undefined,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      <p>{maskText(item.text)}</p>
                      {!!files.length && <small>{files.map((f) => f.name).join('、')}</small>}
                      {(item.supplementFor || (!supplement && supplementTarget(thread, item))) && (
                        <div className="ly-queue-join" data-selected={!!item.supplementFor}>
                          <small>
                            {item.supplementFor
                              ? '等待下一次模型请求。未赶上时保留并暂停。'
                              : '在下一次模型请求前加入，不打断已开始的操作。'}
                          </small>
                          <button type="button" onClick={() => join(item)}>
                            {item.supplementFor ? '取消补充' : '补充本轮'}
                          </button>
                        </div>
                      )}
                      <div className="ly-queue-row">
                        {rows.length > 1 && (
                          <>
                            {i > 1 && (
                              <IconButton
                                label={'第 ' + (i + 1) + ' 条移到最前'}
                                icon={ArrowUpToLine}
                                size={15}
                                onClick={() => moveQueueItem(id, item.id, 0)}
                              />
                            )}
                            <IconButton
                              label={'上移第 ' + (i + 1) + ' 条'}
                              icon={ArrowUp}
                              size={15}
                              disabled={!i}
                              onClick={() => moveQueueItem(id, item.id, i - 1)}
                            />
                            <IconButton
                              label={'下移第 ' + (i + 1) + ' 条'}
                              icon={ArrowDown}
                              size={15}
                              disabled={i === rows.length - 1}
                              onClick={() => moveQueueItem(id, item.id, i + 1)}
                            />
                          </>
                        )}
                        <span className="flex-1" />
                        {local && (
                          <button
                            type="button"
                            aria-label={'编辑第 ' + (i + 1) + ' 条'}
                            className="text-btn"
                            onClick={() => begin(item, 'edit')}
                          >
                            <Pencil size={14} />
                            编辑
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={'取回第 ' + (i + 1) + ' 条'}
                          className="text-btn"
                          onClick={() => take(item)}
                        >
                          <CornerUpLeft size={14} />
                          {edit && files.length ? '去对话取回' : '取回'}
                        </button>
                        <IconButton
                          label={'移除第 ' + (i + 1) + ' 条'}
                          icon={Trash2}
                          size={15}
                          onClick={() => begin(item, 'remove')}
                        />
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </Modal>,
          document.body,
        )}
    </>
  )
}
