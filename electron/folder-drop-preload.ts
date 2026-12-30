import { ipcRenderer, webUtils } from 'electron'
import { folderDropKind } from '../src/folders/drop-kind'

/** The main world can claim this single physical drop during dispatch.
 * It cannot supply a File, a path, or ask for one after the event. */
export function folderDropReceiver() {
  let current: DragEvent | undefined
  window.addEventListener(
    'drop',
    (event) => {
      current = undefined
      if (
        !event.isTrusted ||
        event.defaultPrevented ||
        document.hidden ||
        !event
          .composedPath()
          .some(
            (node) =>
              node instanceof HTMLElement && node.matches('.compose-shell[data-project-drop="local"]'),
          )
      )
        return
      current = event
      setTimeout(() => {
        if (current === event) current = undefined
      }, 0)
    },
    true,
  )
  return async () => {
    const event = current
    current = undefined
    if (
      !event?.isTrusted ||
      event.eventPhase === Event.NONE ||
      document.hidden ||
      document.querySelector('dialog[open]') ||
      !event.dataTransfer ||
      folderDropKind(event.dataTransfer) !== 'folder'
    )
      throw Error('请从资源管理器拖入一个本机项目文件夹。')
    const path = webUtils.getPathForFile(event.dataTransfer.files[0])
    if (!path) throw Error('无法定位该目录。请点「项目文件夹」手动选择。')
    return (await ipcRenderer.invoke('ly-project-folder-drop', path)) as string
  }
}
