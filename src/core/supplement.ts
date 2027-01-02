import type { ChatEntry, Thread } from './types'
import { patchThread, threadById } from './app'
import { localEditable, pending, queueTargetChanged } from './prompt-queue'
import { endTurnEdits } from './turn-edits'

const independent = (m: ChatEntry) =>
  !!(
    m.windowTask ||
    m.usedMcp ||
    m.freshTurn ||
    m.goal ||
    m.aim ||
    m.sentBy ||
    m.origin ||
    m.contextForeign ||
    m.writing ||
    m.planStep ||
    m.onlyReply ||
    m.plan ||
    (m.web && m.web !== 'off')
  )

export const marked = (thread: Thread) => thread.entries.find((m) => pending(m) && !!m.supplementFor)
const updated = (t: Thread) => Math.max(Date.now(), t.updated + 1)

export function supplementTarget(t: Thread, queued: ChatEntry) {
  if (
    t.origin ||
    t.queueHold ||
    !localEditable(queued) ||
    independent(queued) ||
    queued.attachments?.length ||
    !queued.bindingId ||
    !queued.queueTarget ||
    queueTargetChanged(t, queued) ||
    !queued.text.trim() ||
    queued.text.length > 2000
  )
    return
  const at = t.entries.findIndex(
    (m) => m.role === 'assistant' && (m.state === 'running' || m.state === 'review'),
  )
  if (at < 1) return
  const ask = t.entries[at - 1]
  const answer = t.entries[at]
  if (
    ask.role !== 'user' ||
    (ask.mode !== 'execute' && ask.mode !== 'plan') ||
    independent(ask) ||
    independent(answer) ||
    ask.attachments?.some((a) => a.work || a.sourceVersion || a.analysis) ||
    ask.bindingId !== queued.bindingId ||
    ask.modelLimits?.contextChars !== queued.modelLimits?.contextChars ||
    ask.modelLimits?.maxOutputTokens !== queued.modelLimits?.maxOutputTokens ||
    ask.mode !== queued.mode ||
    ask.composerMode !== queued.composerMode ||
    ask.effort !== queued.effort ||
    ask.skill !== queued.skill ||
    ask.requestProtocol !== queued.requestProtocol ||
    ask.text.length + queued.text.length + 55 > 60000
  )
    return
  return { ask, answer }
}

export function scheduleSupplement(tid: string, itemId: string, undo: boolean) {
  const t = threadById(tid)
  const row = t?.entries.find((m) => m.id === itemId)
  if (!t || !row || t.origin || !localEditable(row)) throw Error('这条要求已变化，请查看当前记录。')
  const previous = marked(t)
  if (undo && previous?.id !== row.id) throw Error('这条补充已经送出或已取消。')
  const target = undo ? undefined : supplementTarget(t, row)
  if (!undo && (!target || previous)) throw Error('只能把同一模型和模式下的一条纯文字要求加入本轮。')
  patchThread(tid, (current) => ({
    updated: updated(current),
    entries: current.entries.map((m) => (m === row ? { ...m, supplementFor: target?.answer.id } : m)),
  }))
}

// Synchronous claim, after a full request can be built and before transport.
// No capability, approval, attachment or route is inherited from the queue.
export function supplementFor(tid: string, run: string, round: number) {
  const t = threadById(tid)
  const row = t && marked(t)
  if (!t || !row || row.supplementFor !== run) return
  const target = supplementTarget(t, row)
  if (!target || target.answer.id !== run) return
  const text = '【用户补充 · 第 ' + round + ' 次请求】\n' + row.text
  return {
    text,
    accept: () => {
      const latest = threadById(tid)
      if (!latest || marked(latest) !== row || supplementTarget(latest, row)?.answer.id !== run)
        return false
      patchThread(tid, (current) => ({
        updated: updated(current),
        entries: current.entries
          .filter((m) => m.id !== row.id)
          .map((m) => (m.id === target.ask.id ? { ...m, text: m.text + '\n\n' + text } : m)),
      }))
      endTurnEdits(run)
      return true
    },
  }
}

export function releaseSupplement(tid: string, run: string) {
  const current = threadById(tid)
  if (!current || marked(current)?.supplementFor !== run) return false
  patchThread(tid, (t) => ({
    queueHold: t.queueHold ?? 'unread',
    updated: updated(t),
    entries: t.entries.map((m) => (m.supplementFor === run ? { ...m, supplementFor: undefined } : m)),
  }))
  return true
}
