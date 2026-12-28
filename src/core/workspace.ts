import type { CodeWorkspace } from '../code/workspace'
import { platform } from '../platform'
import { create } from 'zustand'
import { scope } from './app'
let current: Promise<CodeWorkspace> | undefined
export const useCode = create<{ workspace: CodeWorkspace | null }>(() => ({ workspace: null }))
export function getWorkspace() {
  if (current) return current
  const next = import('../code/workspace')
    .then(({ createCodeWorkspace }) => {
      if (current !== next) throw new Error('工作空间已切换')
      const workspace = createCodeWorkspace(platform, scope())
      useCode.setState({ workspace })
      return workspace
    })
    .catch((e) => {
      current = undefined
      throw e
    })
  current = next
  return current
}
addEventListener('lingyuan:scope-leave', () => {
  useCode.getState().workspace?.dispose()
  useCode.setState({ workspace: null })
  current = undefined
})
