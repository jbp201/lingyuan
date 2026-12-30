import { useState, useRef } from 'react'
import { ArrowUp, Check, CircleHelp, Plus, SkipForward } from 'lucide-react'
import type { ChatEntry, Thread } from '../core/types'
import {
  answerLimit,
  pendingQuestion,
  combinedTitle,
  partsOf,
  type QuestionPart,
  type TaskQuestion,
} from '../core/questions'
import { answerQuestion, busy } from '../core/runner'
import { warn } from '../core/app'
import { waitingFor } from '../sync/dispatch'
import { useHub } from '../sync/coordinator'
import { Modal, Spinner } from './primitives'
import { combined, joined, readReply, useFields, type PartAnswer } from './question-answer'
import { usePrivatePaste } from '../private-paste/usePrivatePaste'
import { maskText } from '../shared/credential-preview'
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

function Field({
  field,
  index,
  batched,
  answer,
  change,
  send,
  disabled,
  slot,
  active,
}: {
  field: QuestionPart
  index: number
  batched: boolean
  answer: PartAnswer
  change: (value: PartAnswer) => void
  send: () => void
  disabled: boolean
  slot: string
  active: () => boolean
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  const { chosen: selected, text } = answer
  const [typing, open] = useState(false)
  const guarded = usePrivatePaste({
    area,
    text,
    destination: slot + '-' + index,
    active: () => !disabled && active(),
    write: (v) => change({ ...answer, text: v }),
  })
  const free = !field.choices.length || !batched || typing || !!text
  const label = batched ? '第 ' + (index + 1) + ' 项' : ''
  const input = label + '自填或补充回答'
  return (
    <div className="ly-q-item">
      {batched && (
        <div className="ly-q-head">
          <h4>
            <span>{index + 1}.</span> {field.title}
            {!!field.choices.length && <small>{field.several ? '多选' : '单选'}</small>}
          </h4>{' '}
          {!free && (
            <button
              type="button"
              className="ly-q-enter"
              disabled={disabled}
              aria-label={label + '添加文字'}
              onClick={() => {
                open(true)
                requestAnimationFrame(() => area.current?.focus({ preventScroll: true }))
              }}
            >
              <Plus size={15} />
              补充
            </button>
          )}
        </div>
      )}
      {!!field.choices.length && (
        <>
          {!batched && <small>{field.several ? '可多选，也可补充' : '单选，也可补充'}</small>}
          <div className="ly-answers" role="group" aria-label={label + '回答选项'}>
            {field.choices.map((choice, i) => {
              const checked = selected.includes(choice)
              return (
                <button
                  key={i}
                  type="button"
                  disabled={disabled}
                  aria-pressed={checked}
                  onClick={() =>
                    change({
                      ...answer,
                      chosen: checked
                        ? selected.filter((x) => x !== choice)
                        : field.several
                          ? [...selected, choice]
                          : [choice],
                    })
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
      {guarded.notice}
      {free && (
        <textarea
          ref={area}
          className="input"
          value={text}
          aria-label={input}
          placeholder={selected.length ? '补充细节（可选）' : '写下你的回答…'}
          disabled={disabled}
          rows={batched ? 1 : 2}
          maxLength={answerLimit}
          onChange={(event) => change({ ...answer, text: event.target.value })}
          onPaste={guarded.pasted}
          onKeyDown={(event) => {
            if (
              (event.ctrlKey || event.metaKey) &&
              event.key === 'Enter' &&
              !event.nativeEvent.isComposing &&
              event.nativeEvent.keyCode !== 229
            ) {
              event.preventDefault()
              send()
            }
          }}
        />
      )}
    </div>
  )
}

function QuestionForm({ thread, q, run }: { thread: Thread; q: TaskQuestion; run: string }) {
  const { question, send, working } = useAnswer(thread)
  const fields = partsOf(q)
  const multi = fields.length > 1
  const form = useFields(thread, run, q)
  const count = form.items.filter((x) => !!joined(x)).length
  const answer = combined(form.items)
  const disabled = working || question?.id !== q.id
  const acceptable = !!answer && answer.length <= answerLimit && !disabled
  const resume = () => {
    if (acceptable && form.active()) void send(answer)
  }
  return (
    <section aria-label="需要补充信息" className={'ly-question' + (multi ? ' ly-q-batch' : '')}>
      <div className="ly-question-title">
        <CircleHelp size={18} />
        {multi ? '有 ' + fields.length + ' 项需要你补充' : '灵元正在等你回答'}
        {multi && (
          <small aria-live="polite">
            已填 {count}/{fields.length}
          </small>
        )}
      </div>
      {!multi && <h3>{q.title}</h3>}
      {q.reason && <p>{q.reason}</p>}
      {fields.map((part, index) => (
        <Field
          key={index}
          field={part}
          index={index}
          batched={multi}
          answer={form.items[index]}
          change={(a) => form.set(index, a)}
          send={resume}
          slot={form.id}
          active={form.active}
          disabled={disabled}
        />
      ))}
      <p className="ly-question-hint">
        {answer.length > answerLimit
          ? '回答合计超过 ' + answerLimit + ' 字，请缩短 ' + (answer.length - answerLimit) + ' 字。'
          : [
              multi && count < fields.length ? '留空的项目会跳过。' : '',
              thread.origin ? '发回「' + thread.origin.name + '」处理。' : '',
              '请勿填写凭据。补答不会批准操作。',
            ].join('')}
      </p>
      <div className="ly-question-actions">
        <button
          disabled={disabled}
          type="button"
          className="text-btn subtle"
          onClick={() => form.active() && void send(null)}
        >
          <SkipForward size={15} />
          {multi ? '全部跳过' : '跳过此问'}
        </button>
        <button type="button" className="btn primary" disabled={!acceptable} onClick={resume}>
          {working ? <Spinner /> : <ArrowUp size={16} />}
          {working ? '等待接收' : '回答并继续'}
        </button>
      </div>
    </section>
  )
}

export function Questions({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const open = thread.sourceUnavailable ? undefined : pendingQuestion(entry)
  return entry.questions?.map((q) =>
    open === q ? (
      <QuestionForm key={q.id} q={q} thread={thread} run={entry.id} />
    ) : (
      <div key={q.id} className="ly-answered">
        <strong>
          <CircleHelp size={15} />
          <span>{combinedTitle(q)}</span>
        </strong>
        <p>{q.answer === undefined ? '提问已结束' : q.answer === null ? '已跳过' : maskText(q.answer)}</p>
      </div>
    ),
  )
}

// The main composer can also append the next request. Let the user choose
// explicitly before consuming an existing draft to answer an in-flight tool.
export function useReplyChoice(thread?: Thread) {
  const { question, working, send } = useAnswer(thread)
  const [pending, offer] = useState<{
    id: string
    text: string
    draftAnswer: string
    queue: () => void
    clear: () => void
  }>()
  const choose = (text: string, queue: () => void, clear: () => void) => {
    if (!text.trim() || !question) return queue()
    const run = busy(thread)
    const draftAnswer = thread && run ? readReply(thread, run.id, question) : ''
    offer({ id: question.id, text, draftAnswer, queue, clear })
  }
  const close = () => offer(undefined)
  const reply = pending?.draftAnswer
    ? pending.draftAnswer + '\n补充：' + pending.text.trim()
    : (pending?.text.trim() ?? '')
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
            disabled={working || reply.length > answerLimit}
            onClick={() =>
              void send(reply, () => {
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
        <strong>
          <span>{combinedTitle(question)}</span>
        </strong>
        {pending.draftAnswer && <small>已合并补答卡里填写的内容。</small>}
        <p>{maskText(reply)}</p>
      </div>
      <p className="footnote">
        {reply.length > answerLimit
          ? '回答最多 ' + answerLimit + ' 个字符，请缩短或另行排队。'
          : '提交时使用原文，回答会发送给处理原任务的模型。请勿输入凭据。'}
      </p>
    </Modal>
  )
  return { dialog, choose, question }
}
