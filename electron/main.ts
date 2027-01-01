import {
  app,
  BrowserWindow,
  Menu,
  Notification,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  protocol,
  session,
  shell,
  type IpcMainInvokeEvent,
} from 'electron'
import { basename, extname, join, resolve, sep } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { hostname } from 'node:os'
import { createLocations } from './saved-deliveries'
import { randomUUID } from 'node:crypto'
import { Requests } from './requests'
import { downloads } from './verified-download'
import { createVault } from './vault'
import { openLogin } from './login'
import { presence, reveal } from './presence'
import { installMicrophone } from './microphone'
import { installComputer } from './computer'
import { installTerminal } from './terminal'
import { installPageCheck } from './page-check'
import { installFolderDrop } from './folder-drop'
import { Incoming, documentArguments } from './incoming'
import { LinkHost } from './link/host'
import { createWorkspaceService } from './workspace'
import type { WorkspaceAction } from '../src/code/contracts'
import { FRAME_HASH } from '../src/code/frame'
import { PYTHON_FRAME_HASH } from '../src/python/policy'
import type { NativeCalls, NativeTopic } from '../src/platform/desktop-contract'

const hidden = process.env.LY_BACKGROUND === '1'
const root = 'lyapp://workbench'
const development = !app.isPackaged && process.env.LY_DEV_SERVER === '1'
const startPage = development ? 'http://127.0.0.1:5248/' : root + '/index.html'
const allowed = (addr: string) => addr === startPage || addr.startsWith(startPage + '#')
const policy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob: '" + FRAME_HASH + "' '" + PYTHON_FRAME_HASH + "'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' blob: data:",
  "connect-src 'self' blob: data:",
  "frame-src 'self' blob: data: about:",
  "worker-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "object-src 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join('; ')
const overlay = (dark: boolean) => ({
  color: dark ? '#17191f' : '#ffffff',
  symbolColor: dark ? '#e8eaf4' : '#353846',
  height: 43,
})
let main: BrowserWindow | undefined

app.setName('Lingyuan')
app.setAppUserModelId('com.lingyuan.workbench')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lyapp',
    privileges: { secure: true, standard: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
])
const incoming = new Incoming()
const files = documentArguments(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd())
const ownsInstance = app.requestSingleInstanceLock({ files })
if (!ownsInstance) app.quit()
else incoming.add(files, process.cwd())
app.on('second-instance', (_event, argv, cwd, payload) => {
  const batch = (payload as { files?: unknown })?.files
  if (incoming.add(Array.isArray(batch) ? batch : argv.slice(1), cwd))
    emit('desktop.command', { op: 'files' })
  if (!hidden && main) reveal(main)
})

function installAssets() {
  const web = join(app.getAppPath(), 'dist')
  protocol.handle('lyapp', async (request) => {
    const url = new URL(request.url)
    if (url.hostname !== 'workbench' || request.method !== 'GET') return new Response('', { status: 403 })
    let name: string
    try {
      name = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
    } catch {
      return new Response('', { status: 400 })
    }
    const isOCR = name.startsWith('ocr/')
    const base = isOCR ? join(app.getAppPath(), 'build', 'ocr') : web
    const target = resolve(base, isOCR ? name.slice(4) : name)
    if (!target.startsWith(base + sep) || name.includes(':') || name.includes('\0'))
      return new Response('', { status: 403 })
    try {
      const r = await net.fetch(pathToFileURL(target).href)
      const headers = new Headers(r.headers)
      headers.set('Content-Security-Policy', policy)
      headers.set('Referrer-Policy', 'no-referrer')
      headers.set('X-Content-Type-Options', 'nosniff')
      const type: Record<string, string> = {
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.wasm': 'application/wasm',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2',
        '.webp': 'image/webp',
        '.html': 'text/html; charset=utf-8',
      }
      const m = type[extname(target)]
      if (m) headers.set('content-type', m)
      return new Response(r.body, { status: r.status, headers })
    } catch {
      return new Response('', { status: 404 })
    }
  })
  session.defaultSession.setPermissionRequestHandler((_c, p, done) =>
    done(p === 'clipboard-sanitized-write'),
  )
  session.defaultSession.setPermissionCheckHandler((_c, p) => p === 'clipboard-sanitized-write')
}
function emit(topic: string, value?: unknown) {
  if (main && !main.isDestroyed() && !main.webContents.isDestroyed()) main.webContents.send(topic, value)
}
function mount(win: BrowserWindow) {
  const discardRecording = installMicrophone(win, startPage, process.platform === 'win32' && !hidden)
  const tray = presence(win, hidden, (data) => emit('desktop.command', data))
  const user = app.getPath('userData')
  const vault = createVault(join(user, 'keystore'), (pending) =>
    emit('desktop.command', { op: 'storage', pending }),
  )
  const requests = new Requests(app.getVersion())
  const releases = downloads(win, (state) => emit('release.progress', state))
  const makeHost = (profile: string) =>
    new LinkHost(
      {
        read: (key) => vault.read('devices/' + profile + '/' + key),
        write: (key, value) => vault.write('devices/' + profile + '/' + key, value),
      },
      () => emit('host.changed'),
      hidden,
    )
  let link = makeHost('guest')
  const locations = createLocations((path) => {
    if (!hidden) shell.showItemInFolder(path)
  })
  let profileName = 'guest'
  const computer = installComputer(win, startPage, !hidden, () => profileName)
  const pageCheck = installPageCheck(win, startPage, !hidden, () => profileName)
  const folderDrop = installFolderDrop(win, startPage, !hidden, () => profileName)
  let terminal: ReturnType<typeof installTerminal> | undefined
  let closing = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const finish = () => {
    clearTimeout(timer)
    if (!win.isDestroyed()) win.destroy()
  }
  win.on('close', (e) => {
    if (win.webContents.isDestroyed() || win.webContents.isCrashed()) return
    e.preventDefault()
    if (closing) return
    if (tray.hideOnClose()) return
    terminal?.stop()
    discardRecording()
    closing = randomUUID()
    timer = setTimeout(finish, process.platform === 'win32' && process.uptime() < 16 ? 22000 : 5500)
    emit('desktop.command', { op: 'closing', token: closing })
  })
  const workspace = createWorkspaceService({
    vault,
    activeScope: () => profileName,
    chooseDroppedDirectory: folderDrop.choose,
    onProjectClosed: () => {
      locations.closeProject()
      terminal?.stop()
    },
    markDelivery: locations.rememberProject,
    emit: (data) => emit('workspace.event', data),
    chooseDelivery: async (defaultPath) => {
      const result = await dialog.showSaveDialog(win, {
        title: '另存交付文件到本项目',
        defaultPath,
        buttonLabel: '保存副本',
      })
      return result.canceled ? null : (result.filePath ?? null)
    },
    chooseDirectory: async (purpose) => {
      const result = await dialog.showOpenDialog(win, {
        title:
          purpose === 'clone'
            ? '选择空文件夹存放克隆仓库'
            : purpose === 'worktree'
              ? '选择项目外的空文件夹存放新工作树'
              : '打开本机项目',
        properties: ['openDirectory', 'createDirectory'],
      })
      return result.canceled ? null : (result.filePaths[0] ?? null)
    },
  })
  terminal = installTerminal(win, startPage, !hidden, workspace.terminalProject)
  const expose = (name: string) => {
    if (!/^[A-Za-z0-9._~-]{1,196}$/.test(name)) throw new Error('密钥名称无效')
    return 'client/' + name
  }
  const chooseSave = async (name: string, bytes: Uint8Array) => {
    const file = basename(name)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .slice(0, 195)
    if (!file || !bytes?.byteLength || bytes.byteLength > 512 * 1024 * 1024)
      throw new Error('文件为空或过大')
    const save = await dialog.showSaveDialog(win, {
      title: '保存到电脑',
      defaultPath: file,
    })
    return save.canceled ? undefined : save.filePath
  }
  const calls: {
    [K in NativeTopic]: (payload: NativeCalls[K][0]) => NativeCalls[K][1] | Promise<NativeCalls[K][1]>
  } = {
    'secret.read': (key) => vault.read(expose(key)),
    'secret.write': ({ key, value }) => vault.write(expose(key), value),
    'session.login': () => openLogin(win, hidden),
    'net.open': ({ id, options }) => requests.open(id, options),
    'net.read': (id) => requests.read(id),
    'net.abort': (id) => requests.abort(id),
    'release.download': (item) => releases.start(item),
    'release.cancel': (id) => releases.stop(id),
    'release.show': (id) => {
      if (!hidden) releases.reveal(id)
    },
    'desktop.name': () => hostname(),
    'desktop.version': () => app.getVersion(),
    'desktop.closeReady': (key) => {
      if (closing && closing === key) setImmediate(finish)
    },
    'desktop.theme': (theme) => {
      nativeTheme.themeSource = theme === 'dark' ? 'dark' : 'light'
      if (process.platform !== 'darwin') win.setTitleBarOverlay(overlay(theme === 'dark'))
    },
    'desktop.tray': tray.configure,
    'desktop.incoming': () => incoming.take(),
    'desktop.notify': ({ title, body, target }) => {
      if (!hidden && Notification.isSupported() && !win.isFocused()) {
        const n = new Notification({ title: title.slice(0, 80), body: body.slice(0, 210), silent: true })
        n.on('click', () => {
          if (!win.isDestroyed()) {
            reveal(win)
            if (target) emit('desktop.command', { op: 'notice', target })
          }
        })
        n.show()
      }
    },
    'external.open': async (raw) => {
      const url = new URL(raw)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw new Error('此链接无法打开')
      if (!hidden) await shell.openExternal(url.href)
    },
    'file.deliver': ({ name, bytes }) => locations.save(bytes, () => chooseSave(name, bytes)),
    'file.locate': (id) => locations.reveal(id),
    'file.save': async ({ name, bytes, exclusive }) => {
      const target = await chooseSave(name, bytes)
      if (!target) return false
      try {
        await writeFile(target, bytes, { flag: exclusive ? 'wx' : 'w' })
      } catch (e) {
        if (exclusive && (e as NodeJS.ErrnoException).code === 'EEXIST')
          throw new Error('这个文件名已存在，请另选保存位置或使用新文件名。')
        throw e
      }
      return true
    },
    'host.command': (command) => link.action(command),
    'host.queued': (device) => link.signalQueued(device),
    'host.profile': async (name) => {
      if (!/^(guest|account-[0-9]+)$/.test(name)) throw new Error('设备配置不可用')
      if (profileName !== name) {
        folderDrop.cancel()
        locations.clear()
        discardRecording()
        computer.stop()
        pageCheck.stop()
        terminal?.stop()
        await link.action({ op: 'stop' })
        locations.clear()
        profileName = name
        terminal?.stop()
        link = makeHost(name)
      }
    },
    'host.file': ({ deviceId, id }) => link.readFile(deviceId, id),
    workspace: (action) => workspace.dispatch(action as WorkspaceAction),
  }
  const invoke = <K extends NativeTopic>(
    event: IpcMainInvokeEvent,
    topic: K,
    payload: NativeCalls[K][0],
  ) => {
    if (
      !Object.hasOwn(calls, topic) ||
      win.isDestroyed() ||
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      !allowed(event.senderFrame.url)
    )
      throw new Error('未经授权的窗口')
    return calls[topic](payload)
  }
  ipcMain.handle('lingyuan', invoke)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => {
    if (!allowed(event.url)) event.preventDefault()
  })
  win.webContents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame && !['about:blank', 'about:srcdoc'].includes(event.url)) event.preventDefault()
  })
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', () => {
    locations.clear()
    requests.stop()
    releases.stop()
    link.stop()
  })
  win.on('closed', () => {
    locations.clear()
    clearTimeout(timer)
    computer.dispose()
    pageCheck.dispose()
    folderDrop.dispose()
    terminal?.dispose()
    requests.stop()
    releases.stop()
    link.stop()
    workspace.dispose()
    ipcMain.removeHandler('lingyuan')
    if (main === win) main = undefined
  })
}
function createMain() {
  if (main) return
  const win = (main = new BrowserWindow({
    width: 1370,
    height: 900,
    minWidth: 860,
    minHeight: 620,
    show: false,
    title: '灵元',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 15, y: 15 } }
      : { titleBarOverlay: overlay(false) }),
    backgroundColor: '#f8f9fc',
    icon: join(app.getAppPath(), 'resources', 'lingyuan.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      webSecurity: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      backgroundThrottling: false,
      devTools: !app.isPackaged || hidden,
    },
  }))
  mount(win)
  win.once('ready-to-show', () => {
    if (!hidden) win.show()
  })
  void win.loadURL(startPage).catch(() => {
    if (!hidden) dialog.showErrorBox('灵元', '本地界面无法载入，请核对安装文件。')
  })
}
void app.whenReady().then(() => {
  if (!ownsInstance) return
  Menu.setApplicationMenu(null)
  installAssets()
  createMain()
  app.on('activate', () => {
    if (!hidden) createMain()
  })
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
