import { data, show, useData } from './app'
import { account, bindingProblem, useAccount } from './models'
import type { Thread, Binding, Project } from './types'
import type { StationSnapshot } from '../engine'

type Settings = { projects: Project[]; bindings: Binding[]; activeBinding: string }
export type ApplyTo = 'thread' | 'project' | 'default'
export const applyLabels: Record<ApplyTo, string> = {
  thread: '当前对话',
  project: '项目默认',
  default: '全局默认',
}

// An unavailable pin blocks the turn. Changing groups, accounts or providers
// without an explicit choice could otherwise charge the wrong token.
export function resolveConversation(
  settings: Settings,
  snapshot?: StationSnapshot,
  thread?: Thread,
  projectId?: string,
  draft?: string,
) {
  const project = settings.projects.find((p) => p.id === (thread?.project ?? projectId))
  const fixed = thread ? thread.chatBinding : draft
  const source: ApplyTo = fixed ? 'thread' : project?.chatBinding ? 'project' : 'default'
  const id = fixed || project?.chatBinding || settings.activeBinding
  const saved = settings.bindings.find((b) => b.id === id)
  const problem = saved ? bindingProblem(saved, snapshot) : id ? '原方案已移除' : ''
  return { id, source, project, fixed, saved, problem, binding: !problem ? saved : undefined }
}

export function useConversationModel(thread?: Thread, project?: string, draft?: string) {
  const bindings = useData((s) => s.bindings)
  const projects = useData((s) => s.projects)
  const activeBinding = useData((s) => s.activeBinding)
  const snapshot = useAccount((s) => s.snapshot)
  return resolveConversation({ bindings, projects, activeBinding }, snapshot, thread, project, draft)
}

export function selectConversation(thread?: Thread, project?: string, draft?: string, quiet = false) {
  const choice = resolveConversation(data(), account().snapshot, thread, project, draft)
  if (!choice.binding && !quiet)
    show({
      activeDialog:
        account().reauth && choice.saved?.route.kind === 'station'
          ? 'login'
          : choice.id || account().snapshot?.profile || data().bindings.length
            ? 'route'
            : 'login',
    })
  return choice.binding
}
