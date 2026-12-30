import { useEffect, useSyncExternalStore } from 'react'
import type { CodeWorkspace, CodeState } from '../workspace'

// A click can arrive before CodeDesk mounts. Only a matching editor state
// consumes the reveal, without a DOM event, synthetic key or global command.
const waiting = new WeakMap<CodeWorkspace, Pick<CodeState, 'project' | 'active' | 'target'>>()
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function revealEditor(workspace: CodeWorkspace) {
  const { project, active, target } = workspace.getState()
  waiting.set(workspace, { project, active, target })
  for (const notify of listeners) notify()
}
export function useLookupReveal(workspace: CodeWorkspace, reveal: () => void) {
  const pending = useSyncExternalStore(subscribe, () => waiting.get(workspace))
  useEffect(() => {
    if (!pending || pending !== waiting.get(workspace)) return
    waiting.delete(workspace)
    const { project, active, target } = workspace.getState()
    if (project?.lease === pending.project?.lease && active === pending.active && target === pending.target)
      reveal()
  }, [workspace, pending, reveal])
}
