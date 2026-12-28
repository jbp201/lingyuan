import { create } from 'zustand'
import { id, newChat, scope, show, threadById, ui, warn } from './app'
import { selected } from './material'
import type { AnalysisAttachment } from '../python/agent/contracts'
type Request = { id: string; file?: File; workbookId?: string; fresh?: boolean; owner: string }
export const useAnalysis = create<{ request?: Request }>(() => ({}))
export function selectAnalysis(options: Pick<Request, 'file' | 'workbookId' | 'fresh'> = {}) {
  useAnalysis.setState({ request: { id: id(), owner: scope(), ...options } })
}
export function closeAnalysis() {
  useAnalysis.setState({ request: undefined })
}
window.addEventListener('lingyuan:scope-leave', closeAnalysis)
export function addAnalysis(file: AnalysisAttachment) {
  const req = useAnalysis.getState().request
  if (!req || req.owner !== scope() || file.analysis.scope !== scope()) return
  const view = ui()
  if (req.fresh || !['home', 'thread'].includes(view.page) || threadById(view.thread)?.origin)
    newChat('', { mode: 'execute', skillId: 'statistics' })
  try {
    selected(file)
    show({ mode: 'execute', web: 'off', ...(ui().page === 'home' ? { localOnly: true } : {}) })
    closeAnalysis()
  } catch (e) {
    warn(e)
  }
}
