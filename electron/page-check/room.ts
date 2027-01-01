import { BrowserWindow, session, webContents, type Session } from 'electron'
import { randomUUID } from 'node:crypto'
import { FRAME_HASH, FRAME_SCRIPT } from '../../src/code/frame'
import { denied, verified, type Report, type Trial } from '../../src/code/page-check/contract'
import { probe } from './probe'

const scheme = 'ly-page-check'
const policy = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "connect-src 'none'",
  "form-action 'none'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data: blob:',
  "script-src '" + FRAME_HASH + "' blob:",
].join('; ')

let pool: Session | undefined
let busy = false

/** A single non-persistent partition, never shared with the app or a login.
 * One bounded, opaque-origin page at a time. No ambient desktop capabilities. */
function partition() {
  if (pool) return pool
  const s = session.fromPartition('ly-check-' + randomUUID(), { cache: false })
  s.setPermissionCheckHandler(() => false)
  s.setPermissionRequestHandler((_w, _p, reply) => reply(false))
  s.setDevicePermissionHandler(() => false)
  s.on('will-download', (event) => event.preventDefault())
  s.enableNetworkEmulation({ offline: true })
  pool = s
  return s
}

function exclusive(win: BrowserWindow) {
  const current = win.webContents
  const processId = current.getOSProcessId()
  return (
    !!processId &&
    webContents
      .getAllWebContents()
      .every((item) => item === current || item.isDestroyed() || item.getOSProcessId() !== processId)
  )
}

export async function checkCopy(trial: Trial, signal: AbortSignal): Promise<Report> {
  if (signal.aborted) return denied('stopped')
  if (busy) return denied('unavailable')
  busy = true
  let session: Session | undefined
  let copy: BrowserWindow | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let settle: (value: Report) => void = () => {}
  const cancel = () => settle(denied('stopped'))
  let force = false
  try {
    const s = (session = partition())
    const url = scheme + '://copy/' + randomUUID()
    let loaded = false
    let forbidden = false
    const stop = () => {
      forbidden = true
      settle(denied('blocked'))
    }
    s.webRequest.onBeforeRequest((request, done) => {
      const allowed =
        request.url === url || request.url.startsWith('blob:') || request.url.startsWith('data:')
      done({ cancel: !allowed })
      if (!allowed) stop()
    })
    s.protocol.handle(scheme, (request) => {
      if (loaded || request.method !== 'GET' || request.url !== url) {
        stop()
        return new Response('', { status: 403 })
      }
      loaded = true
      const content = Buffer.from(JSON.stringify(trial), 'utf8').toString('base64')
      return new Response(
        '<!doctype html><html><head><meta charset="utf-8"></head><body><template>' +
          content +
          '</template><script>' +
          FRAME_SCRIPT +
          '</script></body></html>',
        {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': policy,
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      )
    })
    const win = (copy = new BrowserWindow({
      show: false,
      focusable: false,
      skipTaskbar: true,
      frame: false,
      width: 1024,
      height: 720,
      useContentSize: true,
      webPreferences: {
        session: s,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        plugins: false,
        webgl: false,
        spellcheck: false,
        devTools: false,
        disableDialogs: true,
        backgroundThrottling: false,
        offscreen: true,
      },
    }))
    const page = win.webContents
    page.setAudioMuted(true)
    page.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    page.setWindowOpenHandler(() => {
      stop()
      return { action: 'deny' }
    })
    page.on('will-attach-webview', (e) => {
      e.preventDefault()
      stop()
    })
    page.on('will-frame-navigate', (e) => {
      e.preventDefault()
      stop()
    })
    page.on('will-navigate', (e) => {
      e.preventDefault()
      stop()
    })
    page.on('will-redirect', (e) => {
      e.preventDefault()
      stop()
    })
    page.on('render-process-gone', () => settle(denied('unavailable')))
    const result = await new Promise<Report>((resolve) => {
      settle = resolve
      signal.addEventListener('abort', cancel, { once: true })
      timer = setTimeout(() => resolve(denied('timeout')), 8000)
      void (async () => {
        await win.loadURL(url)
        if (signal.aborted || win.isDestroyed() || forbidden) return
        if (!loaded || page.getURL() !== url || !exclusive(win)) return resolve(denied('unavailable'))
        const answer = await page.executeJavaScriptInIsolatedWorld(1401, [{ code: probe }], false)
        resolve(verified(answer, trial.steps.length))
      })().catch(() => resolve(denied('unavailable')))
    })
    force = result.code === 'timeout' || result.code === 'stopped' || forbidden
    return signal.aborted ? denied('stopped') : forbidden ? denied('blocked') : result
  } catch {
    return denied('unavailable')
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    settle = () => {}
    try {
      if (copy && !copy.isDestroyed()) {
        try {
          // An endless synchronous handler cannot run the page's own timer.
          if (force && !copy.webContents.isDestroyed() && !copy.webContents.isCrashed() && exclusive(copy))
            copy.webContents.forcefullyCrashRenderer()
        } finally {
          if (!copy.isDestroyed()) copy.destroy()
        }
      }
    } finally {
      try {
        if (session) {
          session.protocol.unhandle(scheme)
          session.webRequest.onBeforeRequest(null)
          await session.clearStorageData()
        }
      } finally {
        busy = false
      }
    }
  }
}
