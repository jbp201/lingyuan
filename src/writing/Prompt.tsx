import { useState } from 'react'
import { AlertCircle, Check, ChevronDown, Send } from 'lucide-react'
import { safeError, show, useData } from '../core/app'
import type { Thread } from '../core/types'
import { useConversationModel } from '../core/conversation-model'
import { routeOption } from '../plans/actors'
import { useAccount } from '../core/models'
import { Field, Modal, Spinner, errorCaption } from '../ui/primitives'
import type { Draft } from '../studio/session'
import { actions, guidance, selectionLimit, type Direction } from './contracts'
import { askForEdit, type Slice } from './submit'

export default function Prompt({
  selection,
  thread,
  draft,
  close,
}: {
  selection: Slice
  thread: Thread
  draft: Draft
  close: () => void
}) {
  const [kind, pick] = useState<Direction>('polish')
  const [goal, write] = useState('')
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const { binding, problem, saved } = useConversationModel(thread)
  const account = useAccount((s) => s.snapshot)
  const shared = useData((s) => s.syncConversations && !thread.private)
  const send = async () => {
    if (busy) return
    if (!binding) {
      close()
      show({ activeDialog: saved || account?.profile ? 'route' : 'login' })
      return
    }
    wait(true)
    fail('')
    try {
      await askForEdit(thread.id, draft, selection, kind, goal, binding)
      close()
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="修改选段"
      hint="只发送这段原文和本次改写要求。原件会保留到你确认采用。"
      extra="ly-writing-pop"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={
              busy ||
              !selection.quote.trim() ||
              selection.quote.length > selectionLimit ||
              (kind === 'custom' && !goal.trim())
            }
            onClick={() => void send()}
          >
            {busy ? <Spinner /> : <Send size={15} />}
            {binding ? '发送选段' : '选择模型'}
          </button>
        </>
      }
    >
      <details className="ly-writing-excerpt" open>
        <summary>
          选中 {selection.quote.length.toLocaleString()} 个字符 <ChevronDown size={15} />
        </summary>
        <pre>{selection.quote}</pre>
      </details>
      <div className="ly-writing-directions" role="group" aria-label="选择修改方式">
        {(Object.keys(actions) as Direction[]).map((key) => (
          <button key={key} aria-pressed={kind === key} onClick={() => pick(key)}>
            {kind === key && <Check size={14} />}
            {actions[key]}
          </button>
        ))}
      </div>
      <p className="footnote">{guidance[kind]}</p>
      <Field label={kind === 'custom' ? '修改要求' : '补充要求（可选）'}>
        <textarea
          maxLength={2000}
          rows={3}
          value={goal}
          onChange={(e) => write(e.target.value)}
          placeholder="例如　保留原有数字和术语，把主要结论移到第一句。"
        />
      </Field>
      <div className="ly-writing-account">
        <small>使用当前对话方案，调用会产生模型费用</small>
        <b>{binding ? routeOption(binding, account) : problem || '还没有选择模型'}</b>
      </div>
      {shared && (
        <p className="ly-writing-caution">
          <AlertCircle size={16} />
          这条对话允许同步。配对设备可能看到要求和模型建议，其中可能包含选段内容。可先把对话设为仅本机。
        </p>
      )}
      {errorCaption(issue)}
    </Modal>
  )
}
