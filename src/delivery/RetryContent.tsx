import { useRef, useState } from 'react'
import { FileOutput, ArrowRight, Send } from 'lucide-react'
import { safeError, show } from '../core/app'
import { answeredText } from '../core/questions'
import { maskText } from '../shared/credential-preview'
import { priorRequest } from '../core/recovery'
import { useConversationModel } from '../core/conversation-model'
import { requestReplyFile } from '../core/runner'
import type { ChatEntry, Thread } from '../core/types'
import { Field, Modal, Spinner, errorCaption } from '../ui/primitives'
import { replyStyles, type ReplyKind } from './compatibility'
import './retry.css'

/** A compatibility retry is always user initiated and separate from "continue".
 * It never reuses a grant, submits the current draft or changes the provider. */
export default function RetryContent({ thread, answer }: { thread: Thread; answer: ChatEntry }) {
  const { binding } = useConversationModel(thread)
  const source = priorRequest(thread, answer)
  const offer = answer.deliveryOffer
  const [kind, select] = useState<ReplyKind>(offer?.kind || 'answer')
  const clarified = offer?.reason === 'after-answer'
  const [text, edit] = useState(() =>
    clarified
      ? maskText(
          [source?.text, answeredText(answer), '请使用上面已确认的信息，直接给出完整正文。']
            .filter(Boolean)
            .join('\n\n'),
        )
      : source?.text || '',
  )
  const [files, include] = useState<string[]>([])
  const [opened, open] = useState(false)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const sending = useRef(false)
  if (!source || !offer || thread.origin) return null
  const supported = source.attachments?.filter((f) => f.reuse !== false && !f.analysis && !f.work) || []
  const unsupported = offer.reason === 'unsupported'
  const isAnswer = kind === 'answer'
  const title = unsupported ? '模型接口未接受工具' : '还没收到可保存的文件'
  const action = unsupported ? '换一种方式' : '按文件格式重试'
  const retry = async () => {
    if (!binding || sending.current) return
    sending.current = true
    wait(true)
    try {
      await requestReplyFile(thread.id, answer.id, binding.id, text, kind, files)
      open(false)
    } catch (e) {
      fail(safeError(e))
    } finally {
      sending.current = false
      wait(false)
    }
  }
  return (
    <>
      <div className="ly-retry-content">
        <FileOutput size={17} />
        <span>{title}</span>
        {binding ? (
          <button
            className="text-btn"
            onClick={() => {
              fail('')
              open(true)
            }}
          >
            {action}
            <ArrowRight size={15} />
          </button>
        ) : (
          <button className="text-btn" onClick={() => show({ activeDialog: 'route' })}>
            选择模型
            <ArrowRight size={15} />
          </button>
        )}
      </div>
      {opened && (
        <Modal
          title="仅请求内容"
          close={() => open(false)}
          extra="ly-retry-content-dialog"
          hint="本次只发送你在下方确认的问题和勾选的附件，不带入旧消息、项目文件或窗口内容。"
          foot={
            <>
              <button className="btn" disabled={busy} onClick={() => open(false)}>
                取消
              </button>
              <button
                className="btn primary"
                disabled={!text.trim() || text.length > 64000 || !binding || busy}
                onClick={() => void retry()}
              >
                {busy ? <Spinner /> : <Send size={16} />}确认发送
              </button>
            </>
          }
        >
          <div className="form-stack">
            <Field label="希望收到">
              <select value={kind} onChange={(e) => select(e.target.value as ReplyKind)}>
                {(Object.keys(replyStyles) as ReplyKind[]).map((v) => (
                  <option key={v} value={v}>
                    {replyStyles[v]}
                  </option>
                ))}
              </select>
            </Field>
            {clarified && (
              <p className="footnote">已带入原问题和补答。请核对要再次发送的文字，移除不需要的内容。</p>
            )}
            {text.length > 64000 && (
              <p className="footnote" role="alert">
                请先缩短至 64,000 字以内。
              </p>
            )}
            <Field label="这次的要求">
              <textarea
                rows={4}
                maxLength={64000}
                value={text}
                onChange={(e) => edit(e.target.value)}
                placeholder="写清主题、材料和格式"
              />
            </Field>
            {!!supported.length && (
              <fieldset>
                <legend>从原问题中重新选择附件</legend>
                {supported.map((f) => (
                  <label key={f.id}>
                    <input
                      type="checkbox"
                      checked={files.includes(f.id)}
                      onChange={(e) =>
                        include(e.target.checked ? [...files, f.id] : files.filter((id) => id !== f.id))
                      }
                    />
                    {f.name}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="ly-retry-info">
              <strong>
                {binding
                  ? binding.name.includes(binding.route.model)
                    ? binding.name
                    : binding.name + ' · ' + binding.route.model
                  : '请先重新选择模型'}
              </strong>
              <p>
                {isAnswer
                  ? '本次只接收文字回答。'
                  : '灵元会尝试把完整内容整理成新文件。不会覆盖项目、运行代码或操作电脑。'}
              </p>
              <p>确认后将发起一次新的模型请求，可能产生费用。当前草稿保持不变。</p>
            </div>
            {errorCaption(error)}
          </div>
        </Modal>
      )}
    </>
  )
}
