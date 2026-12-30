import { go, scope, threadById, toast, ui } from '../../core/app'
import { ensureFolderReady, getWorkspace, useCode } from '../../core/workspace'
import { prepareProjectChat, showCodeThread, useProjectChat } from '../../core/project-chat'
import type { Thread } from '../../core/types'
import type { SavedLocation } from './locations'
import type { CodeWorkspace } from '../workspace'
import type { FileSnapshot } from '../contracts'
import { revealEditor } from './reveal'

type BoundJump = {
  workspace: CodeWorkspace
  current: () => boolean
  verify: (file: FileSnapshot) => void
  opened: () => void
}

export async function jump(thread: Thread, entryId: string, spot: SavedLocation, bound?: BoundJump) {
  const start = ui()
  const owner = scope()
  const folder = thread.workspace
  if (!folder || thread.origin) return
  const current = () => {
    const active = threadById(thread.id)
    return (
      owner === scope() &&
      (!bound || bound.current()) &&
      start.page === ui().page &&
      start.thread === ui().thread &&
      (start.page === 'code'
        ? useProjectChat.getState().session?.active === thread.id
        : start.thread === thread.id) &&
      !!active &&
      !active.origin &&
      active.workspace?.id === folder.id &&
      active.entries.some((item) => item.id === entryId)
    )
  }
  if (!current()) return
  // Inline references cannot activate a different project or reopen an
  // inactive folder. Explicit receipt actions retain their existing flow.
  if (bound) await bound.workspace.checkFolder()
  else await ensureFolderReady(folder)
  if (!current()) return
  const code = bound?.workspace ?? (await getWorkspace())
  const project = code.project
  if (!project || project.id !== folder.id) return
  const ready = () => {
    if (!current() || useCode.getState().workspace !== code || code.project?.lease !== project.lease)
      return false
    const state = code.getState()
    if (state.opening || state.writing) throw Error('正在更改项目，请稍后再打开。')
    return true
  }
  if (!ready()) return
  if (!bound && start.page !== 'code') await prepareProjectChat(project)
  if (!ready()) return
  const { path, line, column, length, version } = spot
  const accept = (saved: FileSnapshot) => {
    if (!ready()) return false
    if (saved.path !== path || saved.version !== version) throw Error('文件已更新，请重新查询代码位置。')
    bound?.verify(saved)
    return true
  }
  const file = await code.read(path, project.lease)
  if (!accept(file)) return
  if (bound) {
    if (start.page !== 'code') await prepareProjectChat(project)
    if (!ready() || code.isDirty(path)) return
  }
  const draft = code.isDirty(path)
  if (draft) await code.openFile(path)
  else await code.openFile(path, line, column, false, length, file.text, bound ? accept : undefined)
  if (!ready() || code.getState().active !== path) return
  if (!draft) {
    const target = code.getState().target
    if (!target || target.line !== line || target.column !== column || target.path !== path) return
  }
  if (start.page !== 'code') showCodeThread(thread.id)
  revealEditor(code)
  if (start.page !== 'code') go('code')
  bound?.opened()
  if (draft) toast('已保留并打开未保存草稿。查询基于保存版，未跳到旧行号。', 'alert')
}
