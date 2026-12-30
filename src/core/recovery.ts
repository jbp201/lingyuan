import { localEditable } from './prompt-queue'
import type { AuditEntry } from '../engine'
import type { ChatEntry, Thread } from './types'

export const wasPending = (entry: ChatEntry) =>
  entry.state === 'queued' || entry.state === 'running' || entry.state === 'review'
export function settleSteps(steps?: AuditEntry[]) {
  if (!steps?.some((s) => s.status === 'pending' || s.status === 'running')) return steps
  return steps.map((s) => {
    if (s.status !== 'pending' && s.status !== 'running') return s
    const extra =
      s.status === 'pending'
        ? '中断前未记录本次授权，原确认已关闭。'
        : '操作被中断，未收到完成回执，请核对实际结果。'
    return {
      ...s,
      status: 'cancelled' as const,
      note: [s.note, extra].filter(Boolean).join(' '),
      interrupted: s.status,
    }
  })
}

export function restoreTask(t: Thread, at: number): Thread {
  if (t.origin) return t
  let changed = false
  let interrupted = false
  let waiting = false
  const entries = t.entries.map((m) => {
    // Only resume on the original device, after a local user action.
    // Device requests and old queues without a known scope stay stopped.
    if (localEditable(m) && m.queueTarget && m.bindingId) {
      waiting = true
      if (!t.queueHold) changed = interrupted = true
      if (m.supplementFor) {
        changed = true
        return { ...m, supplementFor: undefined }
      }
      return m
    }
    if (!wasPending(m)) {
      if (m.state !== 'stopped' && m.state !== 'failed') return m
      const steps = settleSteps(m.steps)
      if (steps === m.steps) return m
      changed = true
      return { ...m, approval: undefined, steps }
    }
    changed = interrupted = true
    return {
      ...m,
      state: 'stopped' as const,
      approval: undefined,
      steps: settleSteps(m.steps),
      interrupted: true,
      info:
        m.role === 'user'
          ? '应用在排队时关闭，这条要求还没有执行。'
          : '上次任务已中断，已保留本机收到的内容。',
    }
  })
  const queueHold = waiting
    ? t.queueHold && t.queueHold !== 'editing'
      ? t.queueHold
      : 'restored'
    : undefined
  if (!changed && queueHold === t.queueHold) return t
  const updated = Math.max(at, t.updated + 1)
  return {
    ...t,
    entries,
    queueHold,
    updated,
    activity: interrupted
      ? { id: 'interrupted/' + t.id + '/' + updated, at: updated, read: !!t.archived }
      : t.activity,
  }
}

export function priorRequest(t: Thread, answer: ChatEntry) {
  const i = t.entries.findIndex((e) => e.id === answer.id)
  for (let k = i - 1; k >= 0; k--) if (t.entries[k].role === 'user') return t.entries[k]
}
export function resumeText(answer: ChatEntry) {
  const completed = (answer.steps || []).filter(
    (s) => s.status === 'success' && s.name !== 'update_progress',
  )
  const unknown = (answer.steps || []).filter(
    (s) => s.interrupted === 'running' || (s.status === 'cancelled' && s.decision === 'allowed'),
  )
  const files =
    (answer.artifacts?.length || 0) +
    (answer.outputs?.reduce((count, set) => count + set.files.length, 0) || 0)
  const carries = answer.mode === 'execute' || completed.length > 0 || unknown.length > 0 || files > 0
  const display = (items: AuditEntry[]) =>
    items
      .slice(-8)
      .map((s) => s.summary.replace(/\s+/g, ' ').slice(0, 120))
      .join('、')
  return [
    answer.text
      ? '请接着上次的要求和已收到的内容继续，保留已经确认的结果。'
      : '请继续处理上次未完成的要求。',
    files ? '本机已收到 ' + files + ' 份成果，先核对保留的版本，不要重复生成。' : '',
    completed.length ? '上次已有完成记录的步骤包括 ' + display(completed) + '。' : '',
    unknown.length ? '这些步骤还没有可靠的完成记录，请先核对实际状态 ' + display(unknown) + '。' : '',
    carries
      ? '先确认已有成果和剩余工作，避免重复写入或运行命令。需要新的修改时请再提交确认。'
      : '从中断处开始，避免重复前文。',
  ]
    .filter(Boolean)
    .join('\n')
}
