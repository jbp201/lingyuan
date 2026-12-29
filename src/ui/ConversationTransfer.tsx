import { useState } from 'react'
import { ArrowRight, Check, ChevronLeft, SendHorizontal } from 'lucide-react'
import type { Thread } from '../core/types'
import { answeredText } from '../core/questions'
import type { Mode } from '../engine'
import { scope, short, toast, ui, when, safeError } from '../core/app'
import { modeLabels } from '../core/runner'
import { builtin } from '../core/skills'
import { peerKey, redactShare } from '../sync/wire'
import { handOver, useHub } from '../sync/coordinator'
import { Modal, Field, Spinner, errorCaption } from './primitives'
import './conversation-transfer.css'

export default function ConversationTransfer({ thread, close }: { thread: Thread; close: () => void }) {
  const peers = useHub((s) => s.peers).filter((p) => p.permission.share)
  const [key, choose] = useState(() => {
    const first = peers.find((p) => p.online) ?? peers[0]
    return first ? peerKey(first) : ''
  })
  const peer = peers.find((p) => peerKey(p) === key)
  const [rows] = useState(() =>
    thread.entries
      .filter((m) => !m.state || m.state === 'done')
      .map((m) =>
        m.questions?.length ? { ...m, text: [answeredText(m), m.text].filter(Boolean).join('\n\n') } : m,
      )
      .filter((m) => m.text.trim())
      .reverse(),
  )
  const [limit, more] = useState(16)
  const [marked, mark] = useState(() => new Set(rows.slice(0, 2).map((r) => r.id)))
  const [task, edit] = useState(() => (thread.id === ui().thread ? redactShare(ui().draft) : ''))
  const [mode, setMode] = useState<Mode>('chat')
  const [skill, setSkill] = useState(() =>
    builtin.some((s) => s.id === thread.skill) ? thread.skill || '' : '',
  )
  const [raw, setText] = useState<string>()
  const [review, preview] = useState(false)
  const [saving, wait] = useState(false)
  const [error, fail] = useState('')
  const excerpts = () =>
    redactShare(
      rows
        .filter((r) => marked.has(r.id))
        .reverse()
        .map((r) => (r.role === 'user' ? '用户' : '灵元') + ' · ' + when(r.at) + '\n' + r.text)
        .join('\n\n'),
    )
  const toggle = (id: string) => {
    const next = new Set(marked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    mark(next)
    setText(undefined)
  }
  const owner = scope()
  const send = async () => {
    if (!peer || !raw || saving) return
    wait(true)
    try {
      await handOver(peer, thread.id, task, raw, mode, skill)
      if (scope() !== owner) return
      close()
      toast('已交给 ' + peer.name + '，可以从本对话的回执跟进。')
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const disabled =
    !peer ||
    !marked.size ||
    (review && (!raw?.trim() || !task.trim() || raw.length > 36000 || task.length > 14000))
  return (
    <Modal
      title={review ? '核对交接内容' : '交给另一台设备继续'}
      extra="ly-transfer-chat"
      hint={
        review
          ? '在对方设备建立独立任务。原对话和未发草稿保留。'
          : '带入勾选的对话正文和其中的补答。附件原件、思考过程、操作记录与审批信息留在本机。'
      }
      close={() => {
        if (!saving) close()
      }}
      foot={
        <>
          <button
            className="text-btn"
            disabled={saving}
            onClick={() => (review ? preview(false) : close())}
          >
            {review ? (
              <>
                <ChevronLeft size={15} />
                返回选择
              </>
            ) : (
              '取消'
            )}
          </button>
          <span className="flex-1" />
          <button
            className="btn primary"
            disabled={saving || disabled}
            onClick={() => {
              if (review) void send()
              else {
                setText(raw ?? excerpts())
                preview(true)
                fail('')
              }
            }}
          >
            {saving ? <Spinner /> : review ? <SendHorizontal size={16} /> : <ArrowRight size={16} />}
            {review ? '发送交接任务' : '预览 ' + marked.size + ' 条'}
          </button>
        </>
      }
    >
      <div className="ly-transcript">
        <Field label="目标设备">
          <select value={peer ? key : ''} onChange={(e) => choose(e.target.value)} disabled={saving}>
            {!peer && <option value="">请选择已配对且允许共享的设备</option>}
            {peers.map((p) => (
              <option key={peerKey(p)} value={peerKey(p)}>
                {p.name} · {p.channel === 'lan' ? '局域网' : '账号'} · {p.online ? '在线' : '离线排队'}
              </option>
            ))}
          </select>
        </Field>
        {review ? (
          <div className="stack">
            <Field label="请对方接下来做什么">
              <textarea
                rows={3}
                value={task}
                maxLength={14000}
                disabled={saving}
                onChange={(e) => edit(e.currentTarget.value)}
                placeholder="例如，结合摘录中的要求，整理一份汇报文稿。"
              />
            </Field>
            <div className="ly-transfer-choices">
              <Field label="执行模式">
                <select value={mode} onChange={(e) => setMode(e.target.value as Mode)} disabled={saving}>
                  {Object.entries(modeLabels).map(([id, v]) => (
                    <option key={id} value={id}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="内置技能">
                <select value={skill} onChange={(e) => setSkill(e.target.value)} disabled={saving}>
                  <option value="">通用助手</option>
                  {builtin.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field
              label="接力对话摘录"
              hint={(raw?.length || 0).toLocaleString() + ' / 36,000 字符 · 可在发送前精简和改写'}
            >
              <textarea
                className="ly-recap-text"
                rows={7}
                value={raw || ''}
                disabled={saving}
                onChange={(e) => setText(e.currentTarget.value)}
              />
            </Field>
            {(raw?.length || 0) > 36000 && errorCaption('摘录超过 36,000 字符，请删减后再交接。')}
            <p className="footnote">
              摘录只作为第一轮的文字附件。目标设备如已允许自动执行，收到后可立即使用它的模型额度。新任务按目标设备的偏好同步，回复里可能包含原文。请先移除敏感信息，并确认两台设备均支持对话交接。
            </p>
          </div>
        ) : (
          <>
            <div className="ly-recap-title">
              <strong>选择要交接的内容</strong>
              <button
                className="text-btn"
                onClick={() => {
                  mark(new Set(rows.slice(0, 4).map((m) => m.id)))
                  setText(undefined)
                }}
              >
                最近四条
              </button>
              <button
                className="text-btn"
                onClick={() => {
                  mark(new Set())
                  setText(undefined)
                }}
              >
                清空
              </button>
            </div>
            {raw !== undefined && (
              <small className="footnote">调整勾选会重新生成摘录，替换预览中的改写。</small>
            )}
            {rows.length === 0 && <p>暂时没有可以交接的完整消息。</p>}
            <div className="ly-recap-list">
              {rows.slice(0, limit).map((m) => (
                <label key={m.id} data-active={marked.has(m.id)}>
                  <input type="checkbox" checked={marked.has(m.id)} onChange={() => toggle(m.id)} />
                  <span className="ly-recap-mark">{marked.has(m.id) && <Check size={14} />}</span>
                  <span>
                    <b>
                      {m.role === 'user' ? '我' : '灵元'} · {when(m.at)} · {m.text.length.toLocaleString()}{' '}
                      字符
                    </b>
                    <span>{short(redactShare(m.text), 146)}</span>
                  </span>
                </label>
              ))}
            </div>
            {rows.length > limit && (
              <button className="text-btn" onClick={() => more(limit + 24)}>
                显示更早消息
              </button>
            )}
          </>
        )}
        {errorCaption(error)}
      </div>
    </Modal>
  )
}
