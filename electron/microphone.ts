import {
  app,
  ipcMain,
  powerMonitor,
  type BrowserWindow,
  type IpcMainInvokeEvent,
  type MediaAccessPermissionRequest,
  type WebContents,
  type WebFrameMain,
} from 'electron'
import {
  interruptionChannel,
  recordingChannel,
  recordingLimit,
  recordingRate,
  type Interruption,
} from '../src/platform/recording'

type Attempt = {
  id: string
  frame: WebFrameMain
  state: 'armed' | 'opening' | 'recording'
  expires: number
  remaining: number
}
type Sender = Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>

/** No persistent media permission. The sandboxed preload alone can call
 * this channel after a trusted action; generic page IPC cannot arm it. */
export class MicrophoneGate {
  private attempt?: Attempt
  private timer?: ReturnType<typeof setTimeout>
  private readonly origin: string
  constructor(
    private readonly win: BrowserWindow,
    private readonly page: string,
    private readonly enabled: boolean,
  ) {
    const url = new URL(page)
    this.origin = url.protocol + '//' + url.host
  }
  private samePage(url: string) {
    return url === this.page || url.startsWith(this.page + '#')
  }
  private owner(contents: WebContents, frame: WebFrameMain | null) {
    return !!(
      this.enabled &&
      frame &&
      !this.win.isDestroyed() &&
      this.win.webContents === contents &&
      !contents.isDestroyed() &&
      contents.mainFrame === frame &&
      !frame.isDestroyed() &&
      frame.origin === this.origin &&
      this.samePage(frame.url) &&
      this.samePage(contents.getURL())
    )
  }
  private foreground() {
    return (
      !this.win.isDestroyed() &&
      this.win.isVisible() &&
      !this.win.isMinimized() &&
      this.win.isFocused() &&
      !this.win.webContents.isDestroyed() &&
      this.win.webContents.isFocused()
    )
  }
  private expire(ms: number, reason: Interruption) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.revoke(reason), ms)
  }
  revoke(reason?: Interruption) {
    const current = this.attempt
    this.attempt = undefined
    clearTimeout(this.timer)
    if (!current || !reason) return
    try {
      if (!current.frame.isDestroyed()) current.frame.send(interruptionChannel, current.id, reason)
    } catch {
      /* The document has already gone away. */
    }
  }
  control(event: Sender, operation: unknown, id: unknown, samples?: unknown): boolean {
    const frame = event.senderFrame
    if (
      typeof id !== 'string' ||
      !/^[a-f0-9-]{36}$/i.test(id) ||
      !frame ||
      !this.owner(event.sender, frame)
    )
      return false
    const current = this.attempt
    if (operation === 'release') {
      if (current?.id === id && current.frame === frame) this.revoke()
      return true
    }
    if (!this.foreground()) return false
    if (operation === 'arm') {
      if (
        current ||
        typeof samples !== 'number' ||
        !Number.isInteger(samples) ||
        samples < 1 ||
        samples > recordingLimit
      )
        return false
      this.attempt = { id, frame, state: 'armed', expires: performance.now() + 2000, remaining: samples }
      this.expire(2000, 'timeout')
      return true
    }
    if (
      operation !== 'started' ||
      !current ||
      current.id !== id ||
      current.frame !== frame ||
      performance.now() >= current.expires ||
      current.state !== 'opening'
    )
      return false
    current.state = 'recording'
    this.expire(Math.ceil((current.remaining * 1000) / recordingRate), 'limit')
    return true
  }
  request(contents: WebContents, permission: string, details: MediaAccessPermissionRequest): boolean {
    if (permission === 'clipboard-sanitized-write') return true
    const current = this.attempt
    if (
      permission !== 'media' ||
      !current ||
      current.state !== 'armed' ||
      performance.now() >= current.expires ||
      !this.owner(contents, current.frame) ||
      !this.foreground() ||
      !details ||
      details.isMainFrame !== true ||
      typeof details.requestingUrl !== 'string' ||
      !this.samePage(details.requestingUrl) ||
      (details.securityOrigin !== this.origin && details.securityOrigin !== this.origin + '/') ||
      !Array.isArray(details.mediaTypes) ||
      details.mediaTypes.length !== 1 ||
      details.mediaTypes[0] !== 'audio'
    )
      return false
    // Consume before the callback can return to Chromium. Further requests
    // are denied even while the first audio device is starting or running.
    current.state = 'opening'
    current.expires = performance.now() + 30000
    this.expire(30000, 'timeout')
    return true
  }
}

export function installMicrophone(win: BrowserWindow, page: string, enabled: boolean) {
  const guard = new MicrophoneGate(win, page, enabled)
  const session = win.webContents.session
  // A permission check must never confer a reusable audio grant.
  session.setPermissionCheckHandler((_wc, p) => p === 'clipboard-sanitized-write')
  session.setPermissionRequestHandler((wc, p, done, details) => done(guard.request(wc, p, details)))
  ipcMain.handle(recordingChannel, (event, op, id, count) => guard.control(event, op, id, count))
  const pause = () => guard.revoke('background')
  const discard = () => guard.revoke('discard')
  win.on('blur', pause)
  win.on('hide', pause)
  win.on('minimize', pause)
  win.on('query-session-end', discard)
  win.webContents.on('did-start-navigation', (event) => {
    if (event.isMainFrame) discard()
  })
  win.webContents.on('render-process-gone', discard)
  win.webContents.on('unresponsive', pause)
  app.on('before-quit', discard)
  powerMonitor.on('suspend', pause)
  powerMonitor.on('lock-screen', pause)
  win.once('closed', () => {
    guard.revoke()
    app.off('before-quit', discard)
    powerMonitor.off('suspend', pause)
    powerMonitor.off('lock-screen', pause)
    ipcMain.removeHandler(recordingChannel)
    session.setPermissionRequestHandler((_wc, p, done) => done(p === 'clipboard-sanitized-write'))
  })
  return discard
}
