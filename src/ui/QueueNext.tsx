import { Play } from 'lucide-react'
import type { ChatEntry, Thread } from '../core/types'
import { scope, threadById, ui, useData } from '../core/app'
import { ownsComputer } from '../computer/session'
import { resumeQueue } from '../core/runner'
import { activeDraft, useProjectChat } from '../core/project-chat'

export default function QueueNext({
  thread,
  item,
  code = false,
  onSent,
}: {
  thread: Thread
  item: ChatEntry
  code?: boolean
  onSent?: () => void
}) {
  const owner = scope()
  const binding = useData((d) => d.bindings.find((b) => b.id === item.bindingId))
  const title = '只发送待发队列的第一条' + (binding ? ' · ' + binding.name : '')
  function run() {
    if (owner !== scope() || threadById(thread.id) !== thread || ownsComputer(owner, thread.id)) return
    const screen = ui()
    if (screen.activeDialog || screen.search || document.querySelector('dialog[open]')) return
    if (code) {
      const session = useProjectChat.getState().session
      if (screen.page !== 'code' || session?.active !== thread.id || activeDraft(session).text.trim())
        return
    } else if (
      screen.page !== 'thread' ||
      screen.thread !== thread.id ||
      screen.draft.trim() ||
      screen.attachments.length
    )
      return
    if (resumeQueue(thread.id, true, item)) onSent?.()
  }
  return (
    <button
      type="button"
      className={(code ? 'icon-btn ly-pa-send' : 'send') + ' ly-queue-next'}
      title={title}
      aria-label="只发下一条"
      onClick={(e) => {
        if (e.detail < 2) run()
      }}
    >
      <Play size={code ? 15 : 18} fill="currentColor" aria-hidden />
      {!code && <span>下一条</span>}
    </button>
  )
}
