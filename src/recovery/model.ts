import type { AuditEntry } from '../engine'
import type { ChatEntry, Thread } from '../core/types'
import { progressRecord, itemCounts } from '../task-progress/model'
import { priorRequest } from '../core/recovery'
import { pending, localEditable } from '../core/prompt-queue'

export function uncertainStep(s: AuditEntry) {
  return s.interrupted === 'running' || (s.status === 'cancelled' && s.decision === 'allowed')
}
const produces = (e: ChatEntry) =>
  (e.artifacts?.length || 0) + (e.outputs?.reduce((n, set) => n + set.files.length, 0) || 0)
export function detailsOf(e: ChatEntry) {
  const steps = e.steps || []
  const list = progressRecord(steps)?.list
  const progress = list ? itemCounts(list) : undefined
  const finished = steps.filter((s) => s.status === 'success' && s.name !== 'update_progress')
  const checks = steps.filter(uncertainStep)
  const changed = finished.filter((s) => s.risk !== 'read')
  const requests = steps.filter((s) => s.interrupted === 'pending')
  const blocked = list?.filter((c) => c.status === 'blocked') || []
  const pending = list?.filter((c) => c.status !== 'completed') || []
  return { finished, changed, checks, requests, progress, blocked, pending, produced: produces(e) }
}

export function recoveryItem(thread: Thread) {
  if (thread.origin || thread.archived || thread.sourceUnavailable) return
  const entries = thread.entries
  let index = entries.length - 1
  let queue = 0
  while (index >= 0 && pending(entries[index])) {
    if (localEditable(entries[index])) queue++
    index--
  }
  const tail = entries[index]
  if (tail && (tail.state === 'running' || tail.state === 'review')) return
  const last = tail?.state === 'stopped' && tail.interrupted ? tail : undefined
  const waiting = thread.queueHold === 'restored' && queue > 0
  if (!last && !waiting) return
  const key = last?.id ?? entries[index + 1]?.id
  if (!key || thread.recoveryDismissed === key) return
  const request = last?.role === 'assistant' ? priorRequest(thread, last) : undefined
  const details = last?.role === 'assistant' ? detailsOf(last) : undefined
  const lines: string[] = []
  if (details) {
    const { progress, finished, checks, requests, produced } = details
    if (progress) lines.push('清单 ' + progress.done + '/' + progress.total)
    else if (finished.length) lines.push(finished.length + ' 步有完成记录')
    if (produced) lines.push(produced + ' 份成果')
    if (checks.length) lines.push(checks.length + ' 步待核对')
    else if (requests.length) lines.push('原审批已关闭')
    if (last?.consult)
      lines.push(last.consult.completed + '/' + last.consult.members.length + ' 名成员完成')
  }
  if (queue) lines.push(queue + ' 条排队，已暂停')
  if (!lines.length)
    lines.push(last?.text ? '已保存部分回复' : last?.role === 'user' ? '上次未发出' : '上次没有完整回复')
  return { thread, answer: last, request, queue, lines, key, check: !!details?.checks.length }
}

// Only a text-only, still-current reply with the same route can take the one-call shortcut.
// Paused queues, revisions, files and previous tool actions always use the review path.
export function canContinueText(
  t: Thread,
  answer: ChatEntry,
  source: ChatEntry,
  bindingId: string | undefined,
) {
  return (
    !!bindingId &&
    source.bindingId === bindingId &&
    !!answer.interrupted &&
    answer.state === 'stopped' &&
    answer.role === 'assistant' &&
    source.role === 'user' &&
    t.entries.at(-1)?.id === answer.id &&
    t.entries.at(-2)?.id === source.id &&
    !t.origin &&
    !t.archived &&
    !t.sourceUnavailable &&
    !t.queueHold &&
    !t.localContext &&
    (!t.brief || answer.contextSources?.brief?.id === t.brief.id) &&
    !t.historyRange &&
    !t.workspace &&
    !t.knowledgeIds?.length &&
    !!source.text.trim() &&
    source.mode === 'chat' &&
    answer.mode === 'chat' &&
    !answer.artifacts?.length &&
    !answer.outputs?.length &&
    !answer.steps?.length &&
    !answer.questions?.length &&
    !answer.consult &&
    !answer.materialRefs?.length &&
    [source, answer].every(
      (m) =>
        !m.windowTask &&
        !m.consultOnly &&
        !m.writing &&
        !m.writingResult &&
        !m.onlyReply &&
        !m.plan &&
        !m.planStep &&
        !m.contextForeign &&
        !m.sentBy &&
        !m.origin &&
        !m.attachments?.length &&
        (!m.web || m.web === 'off'),
    )
  )
}
