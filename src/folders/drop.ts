import { scope, threadById, toast, ui, useUI } from '../core/app'
import { chooseFolder } from './actions'
import { folderDropKind } from './drop-kind'
import { useLibrary } from './state'
import type { Thread } from '../core/types'

/** Returns false only when the existing ordinary attachment flow should run. */
export function handleFolderDrop(event: DragEvent, thread: Thread | undefined, enabled: boolean) {
  const transfer = event.dataTransfer
  if (!transfer) return false
  const reject = (message: string) => {
    toast(message, 'alert')
    return true
  }
  const kind = folderDropKind(transfer)
  if (kind === 'files') {
    if (!event.isTrusted && Array.from(transfer.files).some((file) => !file.size))
      return reject('无法确认这次拖放。请手动选择文件或文件夹。')
    return false
  }
  if (kind === 'mixed') return reject('请只拖入一个项目文件夹。文件与目录请分开操作，本次未添加。')
  if (kind === 'uncertain' || !event.isTrusted)
    return reject('无法识别这次拖放，请手动选择文件或项目文件夹。')
  if (thread?.origin || thread?.originNode || thread?.remoteSpace)
    return reject('配对设备上的对话不能关联本机目录。请新开本机对话。')
  const claim = window.lingyuan?.takeFolderDrop
  if (!claim) return reject('此处不支持拖入目录。请点「项目文件夹」手动选择。')
  const before = ui()
  if (before.attachments.some((item) => item.analysis))
    return reject('请先移除本机分析表，或另开一条文件夹对话。')
  if (
    !enabled ||
    useLibrary.getState().request ||
    useLibrary.getState().pending ||
    document.hidden ||
    before.activeDialog ||
    document.querySelector('dialog[open]')
  )
    return reject('当前暂不能切换文件夹，请完成当前操作后重试。')
  if (thread ? before.page !== 'thread' || thread.id !== before.thread : before.page !== 'home')
    return reject('请回到要使用的本机对话。')
  const owner = scope()
  let moved = false
  const release = useUI.subscribe((next) => {
    if (
      next.page !== before.page ||
      next.thread !== before.thread ||
      next.project !== before.project ||
      next.draft !== before.draft ||
      next.attachments !== before.attachments ||
      next.nextWorkspace?.id !== before.nextWorkspace?.id
    )
      moved = true
  })
  const check = () => {
    const now = ui()
    const active = threadById(thread?.id)
    if (
      moved ||
      scope() !== owner ||
      now.activeDialog ||
      document.hidden ||
      useLibrary.getState().request ||
      active?.origin ||
      active?.originNode ||
      active?.remoteSpace ||
      (thread &&
        (!active || active.created !== thread.created || active.workspace?.id !== thread.workspace?.id))
    )
      throw Error('对话或草稿已变化，未更改关联。请在目标对话重新选择。')
  }
  // The isolated preload must claim the OS drop synchronously, before the
  // end of this event. It returns an opaque handle, never a path or File.
  void chooseFolder(
    { threadId: thread?.id, projectId: before.project, intent: 'bind' },
    { claim, check },
  ).finally(release)
  return true
}
