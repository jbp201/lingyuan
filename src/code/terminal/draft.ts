import { scope, threadById } from '../../core/app'
import {
  activeDraft,
  editCodeDraft,
  prepareProjectChat,
  projectReady,
  useProjectChat,
} from '../../core/project-chat'
import type { WorkspaceProject } from '../contracts'
import type { QuoteTarget } from './contracts'
import { material } from './selection'

const get = useProjectChat.getState

/** Bind one user-reviewed addition to this precise local draft. A new
 * Session object means the user selected or edited another destination,
 * even if they subsequently switched back to the same thread. */
export async function reserveTerminalDraft(project: WorkspaceProject) {
  const owner = scope()
  const prior = projectReady(project) ? get().session : undefined
  if (project.kind !== 'desktop') return
  await prepareProjectChat(project)
  const session = get().session
  if (!session || (prior && session !== prior)) return
  const created = session.active ? threadById(session.active)?.created : undefined
  const destination = (): QuoteTarget | undefined => {
    if (scope() !== owner || !projectReady(project) || get().session !== session) return
    if (!session.active) return activeDraft(session).local ? 'draft-local' : 'draft'
    const t = threadById(session.active)
    if (
      !t ||
      t.created !== created ||
      t.workspace?.id !== project.id ||
      t.origin ||
      t.originNode ||
      t.remoteSpace ||
      t.sourceUnavailable ||
      t.needsShare ||
      t.archived ||
      t.entries.some((m) => m.origin || m.sentBy || m.contextForeign || m.windowTask || m.canWithdraw)
    )
      return
    return t.private ? 'current-local' : 'current'
  }
  const target = destination()
  if (!target) return
  let consumed = false
  return {
    target,
    append(approvedText: string) {
      if (consumed || destination() !== target) throw Error('对话或草稿已变化，本次未加入。')
      consumed = true
      const block = material(approvedText)
      const previous = activeDraft(session).text
      const text = previous ? previous + '\n\n' + block : block
      if (text.length > 60_000) throw Error('加入后草稿超过 60,000 字符，原有内容已保留。请缩小选区。')
      editCodeDraft({ text }, true)
      return session.active ? threadById(session.active)?.title : undefined
    },
  }
}
