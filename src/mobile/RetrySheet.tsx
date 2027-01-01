import { useLayoutEffect, useRef, useState } from 'react'
import { threadById, ui, useData, useStoreStatus, useUI } from '../core/app'
import { selectConversation } from '../core/conversation-model'
import { useAccount } from '../core/models'
import { hasQueue } from '../core/prompt-queue'
import { priorRequest } from '../core/recovery'
import { busy } from '../core/runner'
import type { ChatEntry, Thread } from '../core/types'
import { maskText } from '../shared/credential-preview'
import { Modal } from '../ui/primitives'
import './retry-sheet.css'

type Props = { thread: Thread; answer: ChatEntry; retry: (edit: boolean) => void }

function capture(thread: Thread, answer: ChatEntry) {
  const source = priorRequest(thread, answer)
  const session = useStoreStatus.getState()
  const view = ui()
  if (
    !source ||
    !session.ready ||
    view.page !== 'thread' ||
    view.thread !== thread.id ||
    thread.origin ||
    thread.sourceUnavailable ||
    busy(thread)
  )
    return

  const binding = selectConversation(thread, thread.project, undefined, true)
  const text = maskText(source.text)
  const masked = text !== source.text
  const files = source.attachments || []
  const drafted = !!(view.draft || view.attachments.length)
  const editing =
    source.writing ||
    source.plan ||
    source.planStep ||
    answer.planStep ||
    source.onlyReply ||
    answer.onlyReply ||
    source.windowTask ||
    answer.windowTask ||
    source.sentBy ||
    source.origin ||
    source.contextForeign ||
    answer.contextForeign ||
    source.supplementFor ||
    source.goal ||
    answer.aim ||
    source.mode !== 'chat' ||
    answer.mode !== 'chat' ||
    answer.state !== 'done' ||
    !!answer.steps?.length ||
    files.some((f) => f.analysis || f.sourceVersion || f.work || f.evidence || f.reuse === false)
  const modelChanged =
    !!binding &&
    ((!!source.bindingId && binding.id !== source.bindingId) ||
      (!!answer.model && answer.model !== binding.route.model))
  const canRepeat = !!binding && !modelChanged && !drafted && !editing && !masked && !hasQueue(thread)

  // The original turn, destination, route and active draft must all still be the ones reviewed.
  const valid = () => {
    const now = ui(),
      current = threadById(thread.id)
    return (
      session === useStoreStatus.getState() &&
      now.page === view.page &&
      now.thread === view.thread &&
      now.draft === view.draft &&
      now.attachments === view.attachments &&
      now.web === view.web &&
      now.mode === view.mode &&
      now.skillId === view.skillId &&
      !!current &&
      current.created === thread.created &&
      current.project === thread.project &&
      current.workspace === thread.workspace &&
      current.entries === thread.entries &&
      current.private === thread.private &&
      current.usePriorMaterials === thread.usePriorMaterials &&
      current.historyRange === thread.historyRange &&
      current.brief === thread.brief &&
      current.knowledgeIds === thread.knowledgeIds &&
      current.effort === thread.effort &&
      !current.origin &&
      !current.sourceUnavailable &&
      !busy(current) &&
      current.entries.includes(answer) &&
      priorRequest(current, answer) === source &&
      selectConversation(current, current.project, undefined, true) === binding
    )
  }
  return { source, files, text, masked, drafted, canRepeat, valid, binding, modelChanged }
}

export default function RetrySheet({ thread, answer, retry }: Props) {
  const [request, review] = useState<ReturnType<typeof capture>>()
  const consumed = useRef(false)
  const cancel = () => {
    consumed.current = true
    review(undefined)
  }
  useLayoutEffect(() => {
    if (!request) return
    const check = () => {
      if (!request.valid()) cancel()
    }
    const off = [
      useStoreStatus.subscribe(check),
      useData.subscribe(check),
      useUI.subscribe(check),
      useAccount.subscribe(check),
    ]
    window.addEventListener('lingyuan:sign-out', cancel)
    window.addEventListener('lingyuan:scope-leave', cancel)
    window.addEventListener('pagehide', cancel)
    document.addEventListener('visibilitychange', cancel)
    check()
    return () => {
      off.forEach((stop) => stop())
      window.removeEventListener('lingyuan:sign-out', cancel)
      window.removeEventListener('lingyuan:scope-leave', cancel)
      window.removeEventListener('pagehide', cancel)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [request])

  const choose = (edit: boolean) => {
    if (
      !request ||
      consumed.current ||
      document.hidden ||
      !request.valid() ||
      (!edit && !request.canRepeat)
    )
      return cancel()
    cancel()
    retry(edit)
  }
  const editOnly = answer.mode !== 'chat' || answer.state !== 'done' || !!answer.steps?.length
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="text-btn ly-phone-retry"
        onClick={() => {
          consumed.current = false
          review(capture(thread, answer))
        }}
      >
        {editOnly ? '编辑要求' : '重试'}
      </button>
      {request && (
        <Modal
          title={request.canRepeat ? '再次发送这条要求？' : '重新编辑要求'}
          small
          extra="ly-repeat-sheet"
          close={cancel}
          foot={
            <>
              <button className="text-btn subtle" onClick={cancel}>
                取消
              </button>
              <button
                className={'btn' + (request.canRepeat ? '' : ' primary')}
                onClick={() => choose(true)}
              >
                {request.source.writing ? '返回文稿选段' : request.masked ? '编辑原文' : '编辑要求'}
              </button>
              {request.canRepeat && (
                <button className="btn primary" onClick={() => choose(false)}>
                  重新发送
                </button>
              )}
            </>
          }
        >
          <p className="ly-repeat-question">{request.text || '请核对附件。'}</p>
          {request.files.length > 0 && (
            <div className="ly-repeat-files">
              <strong>
                {request.canRepeat ? '将再次提交' : '原要求包含'} {request.files.length} 份附件
              </strong>
              {request.files.map((f, i) => (
                <bdi key={i}>{maskText(f.name)}</bdi>
              ))}
            </div>
          )}
          {request.source.web && request.source.web !== 'off' && (
            <p className="ly-repeat-web">
              {request.source.web === 'search' ? '原要求包含联网搜索。' : '原要求包含联网读取链接。'}
            </p>
          )}
          {request.masked && <p>原要求包含遮挡内容，编辑后会在输入框显示原文。</p>}
          {request.modelChanged && <p>模型方案已变化，请在输入框核对后再发送。</p>}
          {thread.brief && !thread.historyRange && <p>已设置本对话固定要点。普通提问会沿用当前要点。</p>}
          {request.canRepeat ? (
            <p>用当前模型「{maskText(request.binding!.name)}」接着回答，可能产生用量。</p>
          ) : request.source.writing ? (
            <p>请从原文稿重新选择要修改的段落。</p>
          ) : (
            <p>{request.drafted ? '当前输入会另存到草稿箱。' : ''}只放回输入框，确认发送后才会处理。</p>
          )}
        </Modal>
      )}
    </>
  )
}
