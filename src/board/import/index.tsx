import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { Network } from 'lucide-react'
import { scope, threadById, ui, useData, useStoreStatus, warn } from '../../core/app'
import type { Thread } from '../../core/types'
import { useProjectChat } from '../../core/project-chat'
import { privateReason } from '../../conversation-context/policy'
import { Modal, Spinner } from '../../ui/primitives'
import './trigger.css'

const ImportSheet = lazy(() => import('./Panel'))

export type Origin = { thread: string; entry: string }
type Source = { owner: string; reply: string }

/** Restrict detection to closed code fences. Parsing and rendering start
 * only after the user invokes the action, never during a streaming reply. */
export function diagramFence(language: string, source: string) {
  const type = language.toLowerCase()
  const marked = type === 'mermaid' || type === 'mmd'
  if (!marked && type !== '' && type !== 'text' && type !== 'plaintext') return false
  const opener = /^[ \t]*(\x60{3,}|~{3,})[^\n]*\n/.exec(source)
  const close = /\n[ \t]*(\x60{3,}|~{3,})[ \t\r\n]*$/.exec(source)
  if (
    !opener ||
    !close ||
    close.index < opener[0].length ||
    opener[1][0] !== close[1][0] ||
    close[1].length < opener[1].length
  )
    return false
  if (marked) return true
  const body = source.slice(opener[0].length, Math.min(close.index, opener[0].length + 2048))
  return /^(?:[ \t]*(?:%%[^\n]*)?\n)*[ \t]*(?:flowchart|graph)[ \t]+(?:TD|TB|LR|RL|BT)(?=[\s;]|$)/i.test(
    body,
  )
}

function localReply(thread: Thread | undefined, target: Origin) {
  if (!thread || thread.origin || thread.sourceUnavailable) return
  const at = thread.entries.findIndex((m) => m.id === target.entry)
  const answer = thread.entries[at],
    question = thread.entries[at - 1]
  const excluded = [answer, question?.role === 'user' ? question : undefined].some((m) => {
    const reason = m && privateReason(m)
    return reason === 'remote' || reason === 'window'
  })
  if (!excluded && answer?.role === 'assistant' && answer.state === 'done') return answer
}
function original(target: Origin): Source {
  const status = ui()
  const visible =
    (status.page === 'thread' && status.thread === target.thread) ||
    (status.page === 'code' && useProjectChat.getState().session?.active === target.thread)
  if (!useStoreStatus.getState().ready || !visible) throw Error('请在当前设备的原对话中打开。')
  const answer = localReply(threadById(target.thread), target)
  if (!answer) throw Error('仅可转换本机已完成的普通回答。')
  return { owner: scope(), reply: answer.text }
}

export function BoardAction({ target, text }: { target: Origin; text: string }) {
  const [source, open] = useState<Source>()
  const allowed = useData(
    (s) =>
      !!localReply(
        s.threads.find((t) => t.id === target.thread),
        target,
      ),
  )
  if (!allowed) return null
  function begin() {
    try {
      open(original(target))
    } catch (e) {
      warn(e)
    }
  }
  function current() {
    try {
      const live = original(target)
      return source?.owner === live.owner && source.reply === live.reply
    } catch {
      return false
    }
  }
  const close = () => open(undefined)
  return (
    <>
      <button type="button" className="lyflow-trigger" title="把这段流程图转为可编辑白板" onClick={begin}>
        <Network size={14} />
        转为白板
      </button>
      {source &&
        createPortal(
          <Suspense
            fallback={
              <Modal title="转为白板" close={close} small>
                <Spinner /> 正在打开本机预览…
              </Modal>
            }
          >
            <ImportSheet
              key={target.entry}
              owner={source.owner}
              thread={target.thread}
              source={text}
              current={current}
              close={close}
            />
          </Suspense>,
          document.body,
        )}
    </>
  )
}
