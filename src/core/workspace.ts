import { create } from 'zustand'
import type { CodeWorkspace } from '../code/workspace'
import type { WorkspaceProject } from '../code/contracts'
import { platform } from '../platform'
import { data, scope, useStoreStatus } from './app'
import type { Thread } from './types'

let current: Promise<CodeWorkspace> | undefined
let switching: { owner: string; id: string; job: Promise<void> } | undefined
// openScope flushes the old store before changing ready. Do not recreate an old
// workspace in that gap, even when a still-mounted sidebar requests its list.
export const useCode = create<{ workspace: CodeWorkspace | null; owner?: string }>(() => ({
  workspace: null,
  owner: useStoreStatus.getState().ready ? scope() : undefined,
}))
useStoreStatus.subscribe((status) => {
  if (status.ready && useCode.getState().owner !== status.scope) useCode.setState({ owner: status.scope })
})

export const folderBusy = (t?: Thread) =>
  !!t?.entries.some((entry) => ['running', 'review', 'queued'].includes(entry.state || ''))

function beforeSwitch(active: WorkspaceProject | null) {
  if (active && data().threads.some((t) => !t.origin && t.workspace?.id === active.id && folderBusy(t)))
    throw new Error('当前文件夹还有运行中、待审核或排队中的任务，请先处理完再切换。')
}

export function getWorkspace() {
  const owner = scope()
  if (useCode.getState().owner !== owner)
    return Promise.reject<CodeWorkspace>(new Error('资料空间正在切换，请稍后再试。'))
  if (current) return current
  const next = import('../code/workspace')
    .then(({ createCodeWorkspace }) => {
      if (current !== next || owner !== scope()) throw new Error('资料空间已切换。')
      const workspace = createCodeWorkspace(platform, owner, beforeSwitch)
      useCode.setState({ workspace })
      return workspace
    })
    .catch((e) => {
      if (current === next) current = undefined
      throw e
    })
  current = next
  return current
}

/** Called by the local composer only. A stored name is never a filesystem path or an authorization. */
export async function ensureFolderReady(
  selection: Thread['workspace'],
  signal?: AbortSignal,
): Promise<void> {
  if (!selection) return
  const owner = scope()
  const id = selection.id
  signal?.throwIfAborted()
  const code = await getWorkspace()
  const verify = () => {
    signal?.throwIfAborted()
    if (owner !== scope() || useCode.getState().workspace !== code)
      throw new Error('资料空间已切换，请返回原对话。')
  }
  verify()
  if (switching) {
    if (switching.owner !== owner || switching.id !== id)
      throw new Error('正在打开另一个文件夹，请稍后重试。')
    await switching.job
    verify()
  } else if (code.project?.id !== id) {
    const job = (async () => {
      if (code.getContext().dirty)
        throw new Error('编辑器有未保存的修改。请先保存，或在文件夹面板中手动切换。')
      await code.refreshRecent()
      verify()
      const state = code.getState()
      if (state.opening || state.running || state.writing || code.getContext().dirty)
        throw new Error('当前文件夹正在使用，请先完成编辑或手动切换。')
      if (state.desktopFolders.some((row) => row.id === id)) await code.reopenFolder(id)
      else if (state.recent.some((row) => row.id === id)) await code.openLocal(id)
      else throw new Error(state.recentIssue || '请点开对话中的项目文件夹，重新选择原目录或更换关联。')
    })()
    switching = { owner, id, job }
    try {
      await job
    } finally {
      if (switching?.job === job) switching = undefined
    }
  }
  verify()
  if (code.project?.id !== id) throw new Error('当前文件夹已切换，请重新核对对话的关联。')
  await code.checkFolder()
  verify()
}

addEventListener('lingyuan:scope-leave', () => {
  useCode.getState().workspace?.dispose()
  useCode.setState({ workspace: null, owner: undefined })
  current = undefined
  switching = undefined
})
