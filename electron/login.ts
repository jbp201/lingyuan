import { BrowserWindow, session } from 'electron'
import { randomUUID } from 'node:crypto'
const origin = 'https://tonkenbyg.com'
let active: Promise<{ refresh: string }> | null = null

export function openLogin(parent: BrowserWindow, hidden = false) {
  if (active) return active
  active = new Promise<{ refresh: string }>((resolve, reject) => {
    const jar = session.fromPartition('login-' + randomUUID(), { cache: false })
    jar.setPermissionRequestHandler((_contents, _permission, done) => done(false))
    jar.setPermissionCheckHandler(() => false)
    const win = new BrowserWindow({
      parent,
      modal: !hidden,
      show: false,
      title: '登录灵元',
      width: 520,
      height: 790,
      minWidth: 420,
      minHeight: 580,
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        session: jar,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
        allowRunningInsecureContent: false,
        devTools: false,
      },
    })
    const safeAgent = jar
      .getUserAgent()
      .replace(/ Electron\/\S+/g, '')
      .replace(/ Lingyuan\S*\/\S+/gi, '')
    win.webContents.setUserAgent(safeAgent)
    win.webContents.on('will-navigate', (event) => {
      if (!event.url.startsWith('https://')) event.preventDefault()
    })
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void win.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    win.once('ready-to-show', () => {
      if (!hidden && !win.isDestroyed()) win.show()
    })
    let settled = false
    const finish = (refresh?: string) => {
      if (settled) return
      settled = true
      if (refresh) resolve({ refresh })
      else reject(new Error('登录已取消'))
      if (!win.isDestroyed()) win.destroy()
    }
    const watch = (_event: Electron.Event, cookie: Electron.Cookie, _cause: string, removed: boolean) => {
      if (
        !removed &&
        cookie.httpOnly &&
        cookie.name === 'new_api_refresh' &&
        cookie.domain?.replace(/^\./, '') === 'tonkenbyg.com' &&
        cookie.value
      )
        finish(cookie.value)
    }
    jar.cookies.on('changed', watch)
    win.once('closed', () => {
      jar.cookies.off('changed', watch)
      void jar.clearStorageData().catch(() => {})
      finish()
    })
    void win.loadURL(origin + '/sign-in').catch(() => {
      if (!settled) {
        reject(new Error('站点暂时无法打开，请稍后重试或改用个人访问令牌'))
        finish()
      }
    })
  }).finally(() => {
    active = null
  })
  return active
}
