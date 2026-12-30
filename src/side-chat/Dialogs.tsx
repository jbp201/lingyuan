import { useRef, useState } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import { safeError, scope, ui } from '../core/app'
import { IconButton, Modal, errorCaption } from '../ui/primitives'
import { addQuote, copyQuestion, included, makeConversation } from './handoff'
import { displayState, empty, maxText, shortTitle, titleOf, type Threads, type Topic } from './model'
import type { Room } from './session'

export function Topics({ room, state, close }: { room: Room; state: Threads; close: () => void }) {
  const [drop, remove] = useState<string>()
  const [problem, report] = useState('')
  const topic = state.topics.find((t) => t.id === drop)
  function act(fn: () => void) {
    try {
      fn()
      close()
    } catch (e) {
      report(safeError(e))
    }
  }
  if (drop)
    return (
      <Modal
        title={topic ? '删除这个话题？' : '清空本对话的侧聊？'}
        small
        extra="lyscx-modal"
        close={close}
        foot={
          <>
            <button className="btn" onClick={() => remove(undefined)}>
              取消
            </button>
            <button
              className="btn negative"
              onClick={() => act(() => room.remove(drop === '*' ? undefined : drop))}
            >
              {topic ? '删除话题' : '确认清空'}
            </button>
          </>
        }
      >
        <div className="lyscx-stack">
          <p>
            {topic ? '「' + titleOf(topic) + '」' : '当前主对话下的全部临时话题'}
            及其侧聊草稿和片段会被清除，无法恢复。
          </p>
          <p className="lyscx-muted">主草稿、已另存的普通对话和用量回执保持不变。</p>
          {errorCaption(problem)}
        </div>
      </Modal>
    )
  return (
    <Modal
      title="侧聊话题"
      extra="lyscx-modal"
      close={close}
      hint="仅在本次运行期间保留。退出应用、切换账号或删除原对话后清空。"
      foot={
        <>
          <button className="btn" disabled={state.topics.every(empty)} onClick={() => remove('*')}>
            清空全部
          </button>
          <button className="btn primary" onClick={() => act(() => room.startTopic())}>
            <Plus size={15} />
            新话题
          </button>
        </>
      }
    >
      <div className="lyscx-topics">
        {state.topics.map((t) => (
          <div key={t.id} data-current={state.active === t.id}>
            <button
              className="lyscx-topic-name"
              aria-pressed={state.active === t.id}
              onClick={() => act(() => room.switchTo(t.id))}
            >
              <span>
                <b>{titleOf(t)}</b>
                <small>
                  {t.turns.length} 轮{t.draft.trim() ? ' · 有草稿' : ''}
                  {t.clip ? ' · 有选段' : ''}
                </small>
              </span>
              {state.active === t.id && <Check size={15} />}
            </button>
            {!empty(t) && (
              <IconButton
                label={'删除 ' + titleOf(t)}
                icon={Trash2}
                onClick={() => remove(t.id)}
                size={15}
              />
            )}
          </div>
        ))}
        {errorCaption(problem)}
      </div>
    </Modal>
  )
}

export function Quote({
  room,
  topic,
  text,
  close,
  toChat,
}: {
  room: Room
  topic: string
  text: string
  close: () => void
  toChat: () => void
}) {
  const expected = useRef(ui().draft)
  const [value, edit] = useState(text)
  const [problem, fail] = useState('')
  const finish = () => {
    try {
      if (ui().draft !== expected.current) {
        expected.current = ui().draft
        fail('主对话的草稿已更新。再次确认会保留最新草稿并在末尾追加。')
        return
      }
      const draft = addQuote(room, topic, expected.current, value)
      close()
      toChat()
      requestAnimationFrame(() => {
        if (
          scope() !== room.owner ||
          ui().thread !== room.thread ||
          ui().page !== 'thread' ||
          ui().draft !== draft
        )
          return
        const input = document.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
        if (input && input.value === draft) {
          input.focus({ preventScroll: true })
          input.setSelectionRange(draft.length, draft.length)
        }
      })
    } catch (e) {
      fail(safeError(e))
    }
  }
  return (
    <Modal
      title="引用到主草稿"
      extra="lyscx-modal"
      close={close}
      hint="核对后追加到原对话的输入框，保留原文字和附件。不会自动发送。"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!value.trim() || value.length > maxText}
            onClick={finish}
          >
            追加到草稿
          </button>
        </>
      }
    >
      <div className="lyscx-stack">
        <textarea
          aria-label="待引用的文字"
          className="input"
          rows={8}
          value={value}
          onChange={(e) => edit(e.target.value)}
        />
        <small>
          {value.length.toLocaleString('zh-CN')}{' '}
          字符。作为主对话正文发送后，模型和已授权同步的设备可能看到这段文字。
        </small>
        {errorCaption(problem || (value.length > maxText ? '摘录过长，请先缩短。' : ''))}
      </div>
    </Modal>
  )
}

export function Promote({
  room,
  topic,
  close,
  leave,
}: {
  room: Room
  topic: Topic
  close: () => void
  leave: () => void
}) {
  const turns = included(topic)
  const [edited, rename] = useState<string>()
  const [selected, pick] = useState(() => new Set(turns.map((t) => t.id)))
  const name = edited ?? shortTitle(turns.find((t) => selected.has(t.id))?.question ?? '')
  const [clip, attach] = useState(false)
  const [draft, carry] = useState(false)
  const [problem, report] = useState('')
  const saved = useRef(false)
  const finish = () => {
    if (saved.current) return
    try {
      saved.current = true
      makeConversation(room, topic.id, { name, selected, includeClip: clip, includeDraft: draft })
      leave()
    } catch (e) {
      saved.current = false
      report(safeError(e))
    }
  }
  return (
    <Modal
      title="另存为新对话"
      extra="lyscx-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!selected.size || !name.trim()} onClick={finish}>
            保存并打开
          </button>
        </>
      }
    >
      <div className="lyscx-stack">
        <p className="lyscx-plan">
          <b>保存到本机，不自动同步</b>
          <span>
            新对话使用普通对话模式和当前模型方案。不会复制项目、附件或工具权限。以后若允许同步这条对话，已授权的设备可能看到之前的消息。
          </span>
        </p>
        <label className="lyscx-input">
          对话名称
          <input
            className="input"
            aria-label="新对话名称"
            value={name}
            maxLength={120}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <div className="lyscx-between">
          <b>
            选择问答 · {selected.size} / {turns.length}
          </b>
          <button
            className="text-btn"
            onClick={() =>
              pick(selected.size === turns.length ? new Set() : new Set(turns.map((t) => t.id)))
            }
          >
            {selected.size === turns.length ? '取消全选' : '全选'}
          </button>
        </div>
        <div className="lyscx-copy-list">
          {turns.map((t, i) => (
            <div key={t.id}>
              <label className="lyscx-check">
                <input
                  type="checkbox"
                  aria-label={'保存第 ' + (i + 1) + ' 组问答'}
                  checked={selected.has(t.id)}
                  onChange={(e) => {
                    const next = new Set(selected)
                    if (e.target.checked) next.add(t.id)
                    else next.delete(t.id)
                    pick(next)
                  }}
                />
                <span>{t.question}</span>
              </label>
              <details className="lyscx-context">
                <summary>查看问答 {displayState(t)}</summary>
                <div className="lyscx-plain">{copyQuestion(t, clip)}</div>
                <div className="lyscx-plain">{t.reply}</div>
              </details>
            </div>
          ))}
        </div>
        {turns.some((t) => !!t.clip) && (
          <label className="lyscx-check">
            <input type="checkbox" checked={clip} onChange={(e) => attach(e.target.checked)} />
            附上各轮当时的参考文字
          </label>
        )}
        {!!topic.draft.trim() && (
          <label className="lyscx-check">
            <input type="checkbox" checked={draft} onChange={(e) => carry(e.target.checked)} />
            把侧聊输入也复制到新草稿
          </label>
        )}
        <small>
          只保存有回答文字的问答，未完成的回答会标为已停止。回答中可能包含原文。主对话及其草稿保持不变。
        </small>
        {errorCaption(problem)}
      </div>
    </Modal>
  )
}
