import { data, update } from './app'
import { busy } from './runner'
import type { Thread } from './types'
import { usePlanJobs } from '../plans/actions'
export function moveChat(thread: Thread, project?: string) {
  const t = data().threads.find((r) => r.id === thread.id)
  if (!t || t.origin || t.project !== thread.project) throw Error('对话已变更，请刷新后重试。')
  if (busy(t) || usePlanJobs.getState().active[t.id]) throw Error('请在当前任务结束后再更换所属项目。')
  if (project && !data().projects.some((p) => p.id === project)) throw Error('项目已移除，请重新选择。')
  if (t.project === project) return
  const updated = Math.max(Date.now(), t.updated + 1)
  update((s) => ({ threads: s.threads.map((v) => (v.id === t.id ? { ...v, project, updated } : v)) }))
  // Moving a local conversation is not consent to resend its transcript.
  window.dispatchEvent(
    new CustomEvent('lingyuan:space-move', { detail: { id: t.id, from: t.project, previous: t.updated } }),
  )
}
