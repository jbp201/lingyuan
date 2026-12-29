import {
  app,
  ipcMain,
  powerMonitor,
  type BrowserWindow,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import {
  windowApproval,
  windowChannel,
  windowUpdates,
  type Approval,
  type Request,
} from '../../src/computer/contracts'
import { WindowController } from './controller'
import { worker } from './process'

export function installComputer(win: BrowserWindow, page: string, enabled: boolean, profile: () => string) {
  if (process.platform !== 'win32') return { stop: () => {}, dispose: () => {} }
  if (!enabled) {
    // Background sessions receive lifecycle cleanup messages but cannot start a component.
    ipcMain.handle(windowChannel, (_event, request: Request) => {
      if (request?.op === 'stop' || request?.op === 'pause' || request?.op === 'drop') return {}
      throw Error('请回到可见的灵元窗口，再授权电脑操作。')
    })
    return { stop: () => {}, dispose: () => ipcMain.removeHandler(windowChannel) }
  }
  const program = app.isPackaged
    ? join(process.resourcesPath, 'lingyuan-window.exe')
    : join(app.getAppPath(), 'build', 'computer', 'lingyuan-window.exe')
  const samePage = (url: string) => url === page || url.startsWith(page + '#')
  const alive = () => !win.isDestroyed() && !win.webContents.isDestroyed() && !win.webContents.isCrashed()
  const visible = () => alive() && win.isVisible() && !win.isMinimized()
  const host = new WindowController({
    profile,
    visible,
    foreground: () => visible() && win.isFocused() && win.webContents.isFocused(),
    notify: (state) => {
      if (alive() && samePage(win.webContents.getURL())) win.webContents.send(windowUpdates, state)
    },
    open: (lost) => {
      if (!existsSync(program)) throw Error('本机窗口组件缺失。请重新安装完整的 Windows 客户端。')
      const handle = win.getNativeWindowHandle()
      const hwnd =
        handle.length === 8 ? handle.readBigUInt64LE(0).toString() : String(handle.readUInt32LE(0))
      return worker(program, hwnd, lost)
    },
  })
  function trusted(e: IpcMainInvokeEvent | IpcMainEvent) {
    const frame = e.senderFrame
    return (
      alive() &&
      e.sender === win.webContents &&
      !!frame &&
      !frame.isDestroyed() &&
      frame === win.webContents.mainFrame &&
      samePage(frame.url) &&
      samePage(win.webContents.getURL())
    )
  }
  ipcMain.handle(windowChannel, (e, request: Request) => {
    if (!trusted(e)) throw Error('仅限本机灵元主窗口。')
    return host.handle(request)
  })
  const approve = (e: IpcMainEvent, call: Approval) => {
    if (trusted(e)) host.approve(call)
  }
  ipcMain.on(windowApproval, approve)
  const stop = () => host.stop()
  const pause = () => host.pause('灵元已隐藏或最小化，请回到前台再继续。')
  const blur = () => host.blurred()
  const lock = () => host.stop('系统已锁定或挂起，请重新授权。')
  win.on('blur', blur)
  win.on('hide', pause)
  win.on('minimize', pause)
  win.on('close', stop)
  win.on('query-session-end', stop)
  win.webContents.on('did-start-navigation', (event) => {
    if (event.isMainFrame) stop()
  })
  app.on('before-quit', stop)
  win.webContents.on('render-process-gone', stop)
  win.webContents.on('unresponsive', stop)
  powerMonitor.on('lock-screen', lock)
  powerMonitor.on('suspend', lock)
  return {
    stop,
    dispose() {
      stop()
      app.removeListener('before-quit', stop)
      powerMonitor.removeListener('lock-screen', lock)
      powerMonitor.removeListener('suspend', lock)
      ipcMain.removeListener(windowApproval, approve)
      ipcMain.removeHandler(windowChannel)
    },
  }
}
