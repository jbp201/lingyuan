import { useMemo, useState } from 'react'
import { Send, Trash2 } from 'lucide-react'
import { safeError } from '../core/app'
import type { Binding } from '../core/types'
import { Modal, errorCaption } from '../ui/primitives'
import { maxText, prepare, type Plan, type Topic } from './model'
import type { Room } from './session'

export type Submission = { topic: Topic; plan: Plan; binding: Binding }
export function preview(topic: Topic, binding?: Binding, resume = false) {
  if (!resume && topic.draft.length > maxText) return { error: '问题超过 60,000 字符，请缩短后再发。' }
  if (!binding || (!resume && !topic.draft.trim())) return {}
  try {
    return { value: prepare(topic, binding, resume) }
  } catch (e) {
    return { error: safeError(e) }
  }
}
export function scopeText(topic: Topic, plan?: Plan) {
  const parts = ['问题']
  if (topic.useClip && topic.clip)
    parts.push('选段 ' + topic.clip.text.length.toLocaleString('zh-CN') + ' 字符')
  const count = plan?.history ?? (topic.history ? topic.turns.filter((t) => t.state === 'done').length : 0)
  if (count) parts.push('侧聊前文 ' + count + ' 轮')
  if (plan?.follows) parts.push('暂停片段')
  return parts.join(' · ')
}

export function Scope({
  room,
  topic,
  binding,
  resume,
  close,
  submit,
}: {
  room: Room
  topic: Topic
  binding?: Binding
  resume: boolean
  close: () => void
  submit: (v: Submission) => void
}) {
  const [text, write] = useState(topic.clip?.text ?? '')
  const [history, include] = useState(topic.history)
  const [attach, select] = useState(topic.useClip)
  const [error, fail] = useState('')
  const portion = useMemo(
    () => (text.trim() ? (text === topic.clip?.text ? topic.clip : { text: text.trim() }) : undefined),
    [text, topic.clip],
  )
  const included = !!portion && attach
  const draft = useMemo(
    () => ({ ...topic, history, clip: portion, useClip: included }),
    [topic, history, portion, included],
  )
  const content = useMemo(() => preview(draft, binding, resume), [draft, binding, resume])
  const plan = content.value
  const total = topic.turns.filter((t) => t.state === 'done').length
  const invalid = text.length > maxText
  function finish(send: boolean) {
    if (invalid) return
    try {
      room.edit(topic.id, { clip: portion, useClip: included, history })
      if (send && plan && binding) submit({ topic: draft, plan, binding })
      close()
    } catch (e) {
      fail(safeError(e))
    }
  }
  return (
    <Modal
      title={resume ? '继续上次回答' : '发送范围'}
      close={close}
      extra="lyscx-modal"
      foot={
        <>
          <button
            className="btn"
            onClick={resume ? close : () => finish(false)}
            disabled={!resume && invalid}
          >
            {resume ? '取消' : '应用'}
          </button>
          <button
            className="btn primary"
            disabled={!plan || !binding || invalid}
            onClick={() => finish(true)}
          >
            <Send size={15} />
            {resume ? '确认继续' : '确认发送'}
          </button>
        </>
      }
    >
      <div className="lyscx-stack">
        {binding ? (
          <div className="lyscx-plan">
            <b>{binding.name}</b>
            <span>{binding.route.model}</span>
          </div>
        ) : (
          <p className="lyscx-alert">当前模型方案不可用，请在主对话选择可用方案。</p>
        )}
        {resume && (
          <p className="lyscx-alert">
            上次请求已结束。继续会发起新的模型请求，可能再次计费。当前侧聊草稿会保留。
          </p>
        )}
        <section className="lyscx-input">
          <div className="lyscx-between">
            <label className="lyscx-check">
              <input
                type="checkbox"
                checked={included}
                disabled={!portion}
                onChange={(e) => select(e.target.checked)}
              />
              带入参考文字
            </label>
            {!!text && (
              <button
                className="text-btn"
                onClick={() => {
                  write('')
                  select(false)
                }}
              >
                <Trash2 size={14} />
                清除片段
              </button>
            )}
          </div>
          <textarea
            className="input"
            aria-label="参考文字"
            rows={4}
            value={text}
            onChange={(e) => {
              write(e.target.value)
              if (!text.trim()) select(true)
            }}
            placeholder="可粘贴需要一起核对的片段"
          />
          {invalid ? (
            <p role="alert" className="lyscx-alert">
              片段超过 60,000 字符，请缩短后应用。
            </p>
          ) : (
            <small>这里只取所显示的文字。关闭此项不会移除以往回答里已包含的内容。</small>
          )}
        </section>
        {total > 0 && (
          <section className="lyscx-input">
            <label className="lyscx-check">
              <input type="checkbox" checked={history} onChange={(e) => include(e.target.checked)} />
              带入本话题已完成的前文
            </label>
            <small>
              带入此前的问题和回答原文。参考文字仅在上方勾选时单独附上。
              {!resume ? '未完成的回答不计入前文。' : ''}
            </small>
          </section>
        )}
        {plan ? (
          <details className="lyscx-context" open={resume || undefined}>
            <summary>查看本次发送文字 · {plan.count.toLocaleString('zh-CN')} 字符</summary>
            {plan.messages.map((m, i) => (
              <div key={i}>
                <b>
                  {m.role === 'assistant'
                    ? '侧聊回答'
                    : i === plan.messages.length - 1
                      ? '本轮提问'
                      : '侧聊提问'}
                </b>
                <p className="lyscx-plain">{m.content}</p>
              </div>
            ))}
          </details>
        ) : null}
        {!!plan?.omitted && <p className="lyscx-alert">受上下文容量限制，最早 {plan.omitted} 轮不发送。</p>}
        <p className="lyscx-muted">
          范围设置对本话题后续提问生效。另有固定的基础对话提示，不附带主对话记录、附件、项目权限或全局自定义指令。侧聊不调用工具。
        </p>
        {errorCaption(error || content.error || '')}
      </div>
    </Modal>
  )
}
