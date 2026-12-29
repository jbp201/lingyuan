import { useState } from 'react'
import { ArrowUp, Check, CircleHelp, SkipForward } from 'lucide-react'
import type { ChatEntry, Thread } from '../core/types'
import { answerLimit, pendingQuestion, type TaskQuestion } from '../core/questions'
import { answerQuestion, busy } from '../core/runner'
import { warn } from '../core/app'
import { waitingFor } from '../sync/dispatch'
import { useHub } from '../sync/coordinator'
import { Modal, Spinner } from './primitives'
import './questions.css'

function useAnswer(thread?: Thread) {
  const entry = busy(thread)
  const question = pendingQuestion(entry)
  const [sending, set] = useState(false)
  const waiting = useHub(
    (s) =>
      !!thread?.origin &&
      !!entry &&
      !!question &&
      s.reports.some((r) => waitingFor(r, 'answer/' + entry.id + '/' + question.id)),
  )
  const send = async (reply: string | null, after?: () => void) => {
    if (!thread || !entry || !question || sending || waiting) return
    try {
      set(true)
      await answerQuestion(thread, entry.id, question.id, reply)
      after?.()
    } catch (e) {
      warn(e)
    } finally {
      set(false)
    }
  }
  return { question, send, working: sending || waiting }
}

function QuestionForm({ thread, q }: { thread: Thread; q: TaskQuestion }) {
  const [selected, choose] = useState<string[]>([])
  const [text, edit] = useState('')
  const { send, working } = useAnswer(thread)
  const reply = [selected.join('、'), text.trim()].filter(Boolean).join('\n')
  const sendable = !!reply && reply.length <= answerLimit && !working
  return (
    <section aria-label="需要补充信息" className="ly-question">
      <div className="ly-question-title">
        <CircleHelp size={18} />
        灵元正在等你回答
      </div>
      <h3>{q.title}</h3>
      {q.reason && <p>{q.reason}</p>}
      {!!q.choices.length && (
        <>
          <small>{q.several ? '可多选，也可以直接填写' : '选择一项或自己填写'}</small>
          <div className="ly-answers" role="group" aria-label="回答选项">
            {q.choices.map((choice, i) => {
              const checked = selected.includes(choice)
              return (
                <button
                  key={i}
                  type="button"
                  disabled={working}
                  aria-pressed={checked}
                  onClick={() =>
                    choose(
                      checked
                        ? selected.filter((x) => x !== choice)
                        : q.several
                          ? [...selected, choice]
                          : [choice],
                    )
                  }
                >
                  <span>{checked ? <Check size={15} /> : String.fromCharCode(65 + i)}</span>
                  {choice}
                </button>
              )
            })}
          </div>
        </>
      )}
      <textarea
        className="input"
        value={text}
        aria-label="自填或补充回答"
        placeholder={selected.length ? '补充细节（可选）' : '写下你的回答…'}
        disabled={working}
        rows={2}
        maxLength={answerLimit}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing && sendable) {
            e.preventDefault()
            void send(reply)
          }
        }}
      />
      <p className="ly-question-hint">
        {reply.length > answerLimit
          ? '请将回答缩短到 ' + answerLimit + ' 个字符以内。'
          : (thread.origin ? '回答会发回「' + thread.origin.name + '」继续任务。' : '补答后原任务继续。') +
            '请勿输入密码、验证码或密钥。需审批的操作仍会单独确认。'}
      </p>
      <div className="ly-question-actions">
        <button disabled={working} className="text-btn subtle" onClick={() => void send(null)}>
          <SkipForward size={15} />
          跳过此问
        </button>
        <button className="btn primary" disabled={!sendable} onClick={() => void send(reply)}>
          {working ? <Spinner /> : <ArrowUp size={16} />} {working ? '等待接收' : '回答并继续'}
        </button>
      </div>
    </section>
  )
}

export function Questions({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const open = thread.sourceUnavailable ? undefined : pendingQuestion(entry)
  return entry.questions?.map((q) =>
    open === q ? (
      <QuestionForm key={q.id} q={q} thread={thread} />
    ) : (
      <div key={q.id} className="ly-answered">
        <strong>
          <CircleHelp size={15} />
          {q.title}
        </strong>
        <p>{q.answer === undefined ? '提问已结束' : q.answer === null ? '已跳过' : q.answer}</p>
      </div>
    ),
  )
}

// The main composer can also append the next request. Let the user choose
// explicitly before consuming an existing draft to answer an in-flight tool.
export function useReplyChoice(thread?: Thread) {
  const { question, working, send } = useAnswer(thread)
  const [pending, offer] = useState<{ id: string; text: string; queue: () => void; clear: () => void }>()
  const choose = (text: string, queue: () => void, clear: () => void) => {
    if (!text.trim() || !question) return queue()
    offer({ id: question.id, text, queue, clear })
  }
  const close = () => offer(undefined)
  const dialog = pending && question?.id === pending.id && (
    <Modal
      small
      title="如何使用这段内容？"
      close={close}
      hint="原任务正在等待回答。也可以将草稿作为下一条独立要求排队。"
      foot={
        <>
          <button
            className="btn"
            disabled={working}
            onClick={() => {
              close()
              pending.queue()
            }}
          >
            作为新要求排队
          </button>
          <button
            className="btn primary"
            disabled={working || pending.text.trim().length > answerLimit}
            onClick={() =>
              void send(pending.text, () => {
                pending.clear()
                close()
              })
            }
          >
            回答并继续
          </button>
        </>
      }
    >
      <div className="ly-answered">
        <strong>{question.title}</strong>
        <p>{pending.text}</p>
      </div>
      <p className="footnote">
        {pending.text.trim().length > answerLimit
          ? '回答最多 ' + answerLimit + ' 个字符，请缩短或另行排队。'
          : '回答会提交给处理原任务的模型。请勿输入账户凭据。'}
      </p>
    </Modal>
  )
  return { dialog, choose, question }
}
