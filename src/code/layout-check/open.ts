import { scope, threadById, ui } from '../../core/app'
import { ensureFolderReady, getWorkspace, useCode } from '../../core/workspace'
import { useProjectChat } from '../../core/project-chat'
import type { Thread } from '../../core/types'
import { jump } from '../lookup/jump'
import { checkPage, verifyReceipt } from './check'
import { names, type Issue, type Receipt, type Related } from './result'

export async function localAction(
  thread: Thread,
  entry: string,
  stamp: Receipt,
  signal: AbortSignal,
  show?: Issue | Related | 'page',
) {
  const owner = scope()
  const start = ui()
  const folder = thread.workspace
  if (!folder || thread.origin) return
  const current = () => {
    const live = threadById(thread.id)
    return (
      !signal.aborted &&
      scope() === owner &&
      start.page === ui().page &&
      ui().thread === start.thread &&
      (start.page === 'code'
        ? useProjectChat.getState().session?.active === thread.id
        : start.thread === thread.id) &&
      !!live &&
      !live.origin &&
      live.workspace?.id === folder.id &&
      live.entries.some((m) => m.id === entry && !m.contextForeign && !m.windowTask)
    )
  }
  if (!current()) return
  await ensureFolderReady(folder, signal)
  if (!current()) return
  const workspace = await getWorkspace()
  const project = workspace.project
  if (!current() || project?.id !== folder.id) return
  const active = () =>
    current() && workspace === useCode.getState().workspace && workspace.project?.lease === project.lease
  const target = { workspace, lease: project.lease, signal, active }
  if (!show) return checkPage(target, stamp.report.path)
  const related = show !== 'page' && 'property' in show ? show : undefined
  const version = await verifyReceipt(target, stamp, related)
  if (!active()) return
  const hit = show === 'page' || 'property' in show ? undefined : show
  await jump(thread, entry, {
    path: related?.path ?? stamp.report.path,
    line: related?.line || hit?.line || 1,
    column: related?.column || hit?.column || 1,
    length: related
      ? related.property.length
      : hit && hit.tag !== 'page' && hit.tag !== 'element'
        ? hit.tag.length
        : 0,
    label: related ? '相关样式' : hit ? names[hit.code] : '静态页面',
    version,
  })
}
