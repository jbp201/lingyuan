import { ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { cancelChannel, channel, denied, validJob, type Job } from '../../src/code/page-check/contract'
import { checkCopy } from './room'

export function installPageCheck(
  win: BrowserWindow,
  start: string,
  enabled: boolean,
  profile: () => string,
) {
  let active: { ticket: string; control: AbortController } | undefined
  const stop = () => active?.control.abort()
  const local = (e: IpcMainEvent | IpcMainInvokeEvent) => {
    const frame = e.senderFrame
    return (
      enabled &&
      process.platform === 'win32' &&
      !win.isDestroyed() &&
      e.sender === win.webContents &&
      !!frame &&
      frame === win.webContents.mainFrame &&
      (frame.url === start || frame.url.startsWith(start + '#'))
    )
  }
  const foreground = () => !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()
  const cancel = (e: IpcMainEvent, ticket: string) => {
    if (local(e) && active?.ticket === ticket) stop()
  }
  ipcMain.on(cancelChannel, cancel)
  ipcMain.handle(channel, async (e, ticket: string, job: Job) => {
    if (
      !local(e) ||
      !foreground() ||
      active ||
      typeof ticket !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(ticket) ||
      !validJob(job) ||
      job.owner !== profile()
    )
      return denied('unavailable')
    const control = new AbortController()
    active = { ticket, control }
    try {
      const result = await checkCopy(job.trial, control.signal)
      return control.signal.aborted || !foreground() || job.owner !== profile() ? denied('stopped') : result
    } finally {
      active = undefined
    }
  })
  win.on('blur', stop)
  win.on('minimize', stop)
  win.on('hide', stop)
  win.webContents.on('render-process-gone', stop)
  win.webContents.on('did-start-navigation', stop)
  return {
    stop,
    dispose() {
      stop()
      ipcMain.removeHandler(channel)
      ipcMain.removeListener(cancelChannel, cancel)
    },
  }
}
