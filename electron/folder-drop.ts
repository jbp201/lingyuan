import { app, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { inspectFolder, localVolume, plainFolder } from './folder-drop-path'

const channel = 'ly-project-folder-drop'
const inactive = () => Error('拖放已失效。请回到当前窗口重新拖入文件夹。')
type Hint = { ticket: string; owner: string; path?: string; until: number; epoch: number }

/** A drop is a location hint, never permission. Only the path returned by
 * the native picker can enter the normal workspace authorization flow. */
export function installFolderDrop(win: BrowserWindow, page: string, enabled: boolean, owner: () => string) {
  const helper = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'build', 'computer')
  const drive = (letter: string) => localVolume(helper, letter)
  const trusted = (url: string) => url === page || url.startsWith(page + '#')
  const current = () =>
    process.platform === 'win32' &&
    enabled &&
    !win.isDestroyed() &&
    win.isVisible() &&
    !win.isMinimized() &&
    !win.webContents.isDestroyed() &&
    !win.webContents.isCrashed() &&
    trusted(win.webContents.getURL())
  let pending: Hint | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let epoch = 0
  const clear = () => {
    pending = undefined
    clearTimeout(timer)
  }
  const cancel = () => {
    epoch++
    clear()
  }
  function stage(event: IpcMainInvokeEvent, path: unknown) {
    const frame = event.senderFrame
    if (
      !current() ||
      event.sender !== win.webContents ||
      !frame ||
      frame.isDestroyed() ||
      frame !== win.webContents.mainFrame ||
      !trusted(frame.url) ||
      typeof path !== 'string' ||
      !path
    )
      throw inactive()
    cancel()
    const ticket = randomUUID()
    pending = {
      ticket,
      owner: owner(),
      path: plainFolder(path) ? path : undefined,
      until: Date.now() + 12_000,
      epoch,
    }
    timer = setTimeout(clear, 12_000)
    return ticket
  }
  async function choose(ticket: string) {
    const hint = pending
    if (!hint || hint.ticket !== ticket) throw inactive()
    clear()
    const check = () => {
      if (!current() || epoch !== hint.epoch || owner() !== hint.owner) throw inactive()
    }
    check()
    if (Date.now() >= hint.until) throw inactive()
    const suggested = await inspectFolder(hint.path, drive)
    check()
    if (Date.now() >= hint.until) throw inactive()
    const linked = suggested.kind === 'local'
    const picked = await dialog.showOpenDialog(win, {
      title: linked ? '确认打开拖入的项目文件夹' : '无法定位拖入的目录，请手动选择本机项目',
      ...(linked ? { defaultPath: suggested.path } : {}),
      buttonLabel: '打开项目文件夹',
      properties: ['openDirectory', 'createDirectory'],
    })
    check()
    if (picked.canceled || picked.filePaths.length !== 1) return null
    const selected = picked.filePaths[0]
    const confirmed = await inspectFolder(selected, drive)
    check()
    if (confirmed.kind === 'blocked')
      throw Error('请直接选择具体的本机目录，不能使用网络位置、链接或磁盘根目录。')
    if (
      linked &&
      (confirmed.kind !== 'local' ||
        confirmed.node !== suggested.node ||
        confirmed.path.toLowerCase() !== suggested.path.toLowerCase())
    )
      throw Error('确认的目录与拖入时不一致。请重新拖入，或点「项目文件夹」另选目录。')
    return { path: selected, node: confirmed.kind === 'local' ? confirmed.node : undefined }
  }
  const navigate = (info: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (info.isMainFrame && !info.isSameDocument) cancel()
  }
  ipcMain.handle(channel, stage)
  win.on('hide', cancel)
  win.on('minimize', cancel)
  // Closing may destroy the native BrowserWindow before the 'closed' handler runs.
  // Keep the original event emitter, never resolve win.webContents during disposal.
  const contents = win.webContents
  contents.on('render-process-gone', cancel)
  contents.on('did-start-navigation', navigate)
  return {
    choose,
    cancel,
    dispose() {
      cancel()
      ipcMain.removeHandler(channel)
      win.removeListener('hide', cancel)
      win.removeListener('minimize', cancel)
      contents.removeListener('render-process-gone', cancel)
      contents.removeListener('did-start-navigation', navigate)
    },
  }
}
