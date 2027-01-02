import type { ChatEntry, Thread } from './types'

export const holdNames = {
  manual: '已暂停',
  unread: '上轮已结束，补充未发送',
  editing: '编辑时暂停',
  failed: '上一条未完成',
  stopped: '已停止当前任务',
  restored: '应用重新打开',
  model: '原模型不可用',
  project: '请先打开原项目',
  changed: '关联项目已变化',
  peer: '原设备连接已变化',
} as const
export type QueueHold = keyof typeof holdNames

export const pending = (entry: ChatEntry) => entry.role === 'user' && entry.state === 'queued'
export const hasQueue = (thread?: Thread) => !!thread?.entries.some(pending)
export const queueOf = (thread?: Thread) => thread?.entries.filter(pending) ?? []
export const localEditable = (entry: ChatEntry) =>
  pending(entry) &&
  !entry.origin &&
  !entry.sentBy &&
  !entry.planStep &&
  !entry.writing &&
  !entry.windowTask &&
  !entry.onlyReply

export function queueTargetChanged(thread: Thread, entry: ChatEntry) {
  const target = entry.queueTarget
  return !!target && (target.folder !== thread.workspace?.id || target.project !== thread.project)
}

export function needsWorkspace(thread: Thread, entry: ChatEntry) {
  return (
    !!thread.workspace &&
    entry.mode !== 'chat' &&
    !entry.onlyReply &&
    !entry.attachments?.some((item) => item.analysis || item.work?.focused || item.sourceVersion)
  )
}

/** The empty primary action may start just the waiting head. Never repair
 * an expired grant or silently skip a different user's pending request. */
export function nextLocal(thread?: Thread) {
  if (
    !thread ||
    thread.origin ||
    thread.sourceUnavailable ||
    !thread.queueHold ||
    !['stopped', 'manual', 'failed', 'unread'].includes(thread.queueHold)
  )
    return
  const first = thread.entries.find(pending)
  if (
    !first ||
    !localEditable(first) ||
    first.supplementFor ||
    first.consultOnly ||
    queueTargetChanged(thread, first)
  )
    return
  return first
}

export function shiftQueue(entries: ChatEntry[], key: string, to: number) {
  const ordered = entries.filter(pending)
  const at = ordered.findIndex((m) => m.id === key)
  if (at < 0 || to === at || to < 0 || to >= ordered.length || !Number.isInteger(to)) return entries
  const [move] = ordered.splice(at, 1)
  ordered.splice(to, 0, move)
  let index = 0
  return entries.map((m) => (pending(m) ? ordered[index++] : m))
}
