import {
  app,
  dialog,
  ipcMain,
  powerMonitor,
  session,
  WebContentsView,
  type BrowserWindow,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { randomUUID } from 'node:crypto'
import { release } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { realpath, stat } from 'node:fs/promises'
import type { DockBounds, DockState } from '../../src/code/terminal/contracts'
import { inside, verifyRoot, type Root } from '../workspace/disk'
import {
  panelRequest,
  panelBounds,
  panelState,
  panelQuote,
  panelTarget,
  terminalAction,
  terminalStream,
  tabLimit,
  type Action,
  type Screen,
} from './protocol'
import { start, validSize, type Shell } from './process'
import { QuoteGate } from './quote'

type Slot = {
  id: string
  number: number
  phase: 'pending' | 'starting' | 'live' | 'ended'
  shell?: Shell
  closed: boolean
  size?: [number, number]
}
type Owner = {
  lease: string
  root: Root
  view: WebContentsView
  slots: Map<string, Slot>
  active: string
  sequence: number
  ready: boolean
  wake?: () => void
  focus: boolean
  bounds: DockBounds | null
}
const unavailable = () => Error('请在电脑上打开已授权的本机项目后，再打开终端。')
const badRoot = () => Error('项目目录或授权已变化，请重新打开本机终端。')
const build = Number(release().split('.')[2] ?? '0')

// Only the packaged app's own verified MinGit folder can be appended. The
// user's PATH keeps priority. The host and OS environment stay unchanged.
async function bundledGit(root: Root) {
  if (!app.isPackaged) return
  try {
    const expected = join(dirname(await realpath(process.execPath)), 'resources', 'git', 'cmd', 'git.exe')
    const actual = await realpath(join(process.resourcesPath, 'git', 'cmd', 'git.exe'))
    if (expected.toLowerCase() !== actual.toLowerCase() || inside(root, actual) || actual.includes(';'))
      return
    if ((await stat(actual)).isFile()) return dirname(actual)
  } catch {}
}

export function installTerminal(
  win: BrowserWindow,
  page: string,
  enabled: boolean,
  access: (lease: string) => Root,
) {
  if (process.platform !== 'win32') return { stop: () => {}, dispose: () => {} }
  const program = app.isPackaged
    ? join(process.resourcesPath, 'lingyuan-terminal.exe')
    : join(app.getAppPath(), 'build', 'terminal', 'lingyuan-terminal.exe')
  const dir = join(app.getAppPath(), 'build', 'terminal', 'view')
  const html = pathToFileURL(join(dir, 'terminal.html')).href
  const css = pathToFileURL(join(dir, 'surface.css')).href
  const ownerPage = (url: string) => url === page || url.startsWith(page + '#')
  const alive = () => !win.isDestroyed() && !win.webContents.isDestroyed() && !win.webContents.isCrashed()
  const visible = () => enabled && alive() && win.isVisible() && !win.isMinimized()
  const isFront = () => visible() && win.isFocused() && win.webContents.isFocused()
  const trustedTop = (event: IpcMainEvent | IpcMainInvokeEvent) => {
    const frame = event.senderFrame
    return (
      alive() &&
      event.sender === win.webContents &&
      !!frame &&
      !frame.isDestroyed() &&
      frame === win.webContents.mainFrame &&
      ownerPage(frame.url) &&
      ownerPage(win.webContents.getURL())
    )
  }
  let owner: Owner | undefined
  let generation = 0,
    opening = false
  const blank = (lease: string): DockState => ({ lease, tabs: 0, running: 0 })
  const status = (o: Owner): DockState => ({
    lease: o.lease,
    tabs: o.slots.size,
    running: [...o.slots.values()].filter((slot) => slot.phase !== 'ended').length,
  })
  const update = (o: Owner, collapsed = false) => {
    if (owner === o && alive() && ownerPage(win.webContents.getURL()))
      win.webContents.send(panelState, { ...status(o), collapsed })
  }
  function valid(o: Owner) {
    if (
      owner !== o ||
      !alive() ||
      !ownerPage(win.webContents.getURL()) ||
      o.view.webContents.isDestroyed() ||
      o.view.webContents.isCrashed()
    )
      return false
    try {
      return access(o.lease) === o.root
    } catch {
      return false
    }
  }
  function send(o: Owner, msg: Screen) {
    if (owner !== o || o.view.webContents.isDestroyed()) return
    try {
      o.view.webContents.send(terminalStream, msg)
    } catch {
      stop()
    }
  }
  const quotes = new QuoteGate<Owner>(
    (o, id) => {
      const slot = o.slots.get(id)
      return (
        valid(o) &&
        visible() &&
        win.isFocused() &&
        o.view.webContents.isFocused() &&
        o.view.webContents.getURL() === html &&
        !!o.bounds &&
        o.view.getVisible() &&
        o.active === id &&
        !!slot &&
        !slot.closed &&
        (slot.phase === 'live' || slot.phase === 'ended')
      )
    },
    (o, request) => {
      if (!valid(o)) return false
      try {
        win.webContents.send(panelQuote, { ...request, lease: o.lease })
        return true
      } catch {
        return false
      }
    },
    send,
    (o) => collapse(o, true),
  )
  function destination(event: IpcMainEvent, lease: string, ticket: string, target: unknown) {
    const o = owner
    if (!o || o.lease !== lease || !trustedTop(event)) return
    quotes.target(o, ticket, target, o.root.project.name)
  }
  const dropQuote = () => {
    if (owner) quotes.drop(owner)
  }
  function stop() {
    generation++
    const o = owner
    owner = undefined
    if (!o) return
    quotes.drop(o)
    o.wake?.()
    for (const item of o.slots.values()) {
      item.closed = true
      item.shell?.close()
    }
    o.slots.clear()
    if (alive()) {
      try {
        win.contentView.removeChildView(o.view)
      } catch {}
      if (ownerPage(win.webContents.getURL()))
        win.webContents.send(panelState, { ...blank(o.lease), collapsed: true })
    }
    if (!o.view.webContents.isDestroyed()) o.view.webContents.close({ waitForBeforeUnload: false })
  }
  function collapse(o: Owner, notify = false) {
    if (owner !== o) return
    quotes.drop(o)
    o.bounds = null
    o.view.setVisible(false)
    if (notify) {
      update(o, true)
      if (visible() && win.isFocused()) win.webContents.focus()
    }
  }
  function createTab(o: Owner) {
    quotes.drop(o)
    if (o.slots.size >= tabLimit) {
      send(o, { kind: 'notice', message: '已打开 4 个标签。请先关闭不再需要的终端。' })
      return
    }
    const slot: Slot = { id: randomUUID(), number: ++o.sequence, phase: 'pending', closed: false }
    o.slots.set(slot.id, slot)
    o.active = slot.id
    send(o, { kind: 'add', id: slot.id, number: slot.number })
    update(o)
  }
  function layout(o: Owner) {
    if (!valid(o)) {
      if (owner === o) stop()
      return
    }
    const rect = o.bounds
    if (!o.ready || !rect || !visible()) {
      quotes.drop(o)
      o.view.setVisible(false)
      return
    }
    const zoom = win.webContents.getZoomFactor()
    const [width, height] = win.getContentSize()
    const x = Math.max(0, Math.round(rect.x * zoom)),
      y = Math.max(0, Math.round(rect.y * zoom))
    const w = Math.min(width - x, Math.round(rect.width * zoom)),
      h = Math.min(height - y, Math.round(rect.height * zoom))
    if (w < 176 || h < 92 || y < 20 || h > height * 0.84) {
      quotes.drop(o)
      o.view.setVisible(false)
      return
    }
    o.view.setBounds({ x, y, width: w, height: h })
    o.view.setVisible(true)
    if (o.view.webContents.getZoomFactor() !== zoom) o.view.webContents.setZoomFactor(zoom)
    const focus = o.focus && win.isFocused()
    if (focus) {
      o.focus = false
      o.view.webContents.focus()
    }
    send(o, { kind: 'visible', dark: rect.dark, focus, build })
    if (!o.slots.size) createTab(o)
  }
  async function launch(o: Owner, item: Slot) {
    if (item.phase !== 'pending' || item.closed || !item.size) return
    item.phase = 'starting'
    const live = () => owner === o && o.slots.get(item.id) === item && !item.closed
    const exit = (code?: number, reason?: string) => {
      if (!live()) return
      item.phase = 'ended'
      item.shell = undefined
      send(o, { kind: 'exit', id: item.id, code, reason })
      update(o)
    }
    try {
      await verifyRoot(o.root)
      // A portable install may be opened through a directory junction.
      // Resolve the application root separately and require the shipped file below it.
      const expected = app.isPackaged
        ? join(dirname(await realpath(process.execPath)), 'resources', 'lingyuan-terminal.exe')
        : join(await realpath(app.getAppPath()), 'build', 'terminal', 'lingyuan-terminal.exe')
      const binary = await realpath(program)
      if (
        binary.toLowerCase() !== expected.toLowerCase() ||
        inside(o.root, binary) ||
        !(await stat(binary)).isFile()
      )
        throw unavailable()
      const git = await bundledGit(o.root)
      if (!live()) return
      if (!valid(o)) {
        stop()
        return
      }
      if (!o.bounds || !o.view.getVisible() || !visible() || !win.isFocused() || o.active !== item.id) {
        item.phase = 'pending'
        return
      }
      const [cols, rows] = item.size
      item.shell = start(
        binary,
        o.root.base,
        cols,
        rows,
        {
          ready: () => {
            if (!live()) return
            item.phase = 'live'
            if (item.size && (item.size[0] !== cols || item.size[1] !== rows))
              item.shell?.resize(...item.size)
            send(o, { kind: 'ready', id: item.id })
            update(o)
          },
          write: (chunk) => {
            if (live()) send(o, { kind: 'data', id: item.id, chunk })
          },
          exit,
        },
        git,
      )
    } catch {
      exit(undefined, '未能打开终端。请检查项目目录与 Windows 终端组件。')
    }
  }
  function receive(event: IpcMainEvent, msg: Action) {
    const o = owner,
      frame = event.senderFrame
    if (
      !o ||
      !frame ||
      frame.isDestroyed() ||
      event.sender !== o.view.webContents ||
      frame !== event.sender.mainFrame ||
      frame.url !== html ||
      event.sender.getURL() !== html ||
      !msg
    )
      return
    if (!valid(o)) {
      stop()
      return
    }
    if (msg.kind === 'ready') {
      if (!o.ready) {
        o.ready = true
        o.wake?.()
        layout(o)
      }
      return
    }
    if (msg.kind === 'ack') {
      o.slots.get(msg.id)?.shell?.consumed(msg.bytes)
      return
    }
    if (!visible() || !o.bounds || !o.view.getVisible()) return
    if (msg.kind === 'fit') {
      const item = o.slots.get(msg.id)
      if (!item || item.id !== o.active || !validSize(msg.columns, msg.rows)) return
      const changed = !item.size || item.size[0] !== msg.columns || item.size[1] !== msg.rows
      item.size = [msg.columns, msg.rows]
      if (item.phase === 'pending') void launch(o, item)
      else if (changed && item.phase === 'live') item.shell?.resize(...item.size)
      return
    }
    if (!win.isFocused() || !o.view.webContents.isFocused()) return
    if (msg.kind === 'hide') {
      collapse(o, true)
      return
    }
    if (msg.kind === 'new') {
      createTab(o)
      return
    }
    if (!('id' in msg)) return
    const item = o.slots.get(msg.id)
    if (!item || item.closed) return
    if (msg.kind === 'quote-open') {
      if (o.active === item.id) quotes.open(o, item.id, msg.ticket)
    } else if (msg.kind === 'quote-cancel') {
      if (o.active === item.id) quotes.drop(o, msg.ticket)
    } else if (msg.kind === 'quote-confirm') {
      if (o.active === item.id) quotes.confirm(o, item.id, msg.ticket, msg.text)
    } else if (msg.kind === 'select') {
      quotes.drop(o)
      o.active = item.id
      send(o, { kind: 'selected', id: item.id })
    } else if (msg.kind === 'close') {
      quotes.drop(o)
      item.closed = true
      item.shell?.close()
      o.slots.delete(item.id)
      send(o, { kind: 'closed', id: item.id })
      if (!o.slots.size) {
        stop()
        if (visible() && win.isFocused()) win.webContents.focus()
        return
      }
      if (o.active === item.id) {
        o.active = [...o.slots.keys()].at(-1)!
        send(o, { kind: 'selected', id: o.active })
      }
      update(o)
    } else if (item.id === o.active && item.phase === 'live') {
      const value = msg.kind === 'interrupt' ? '\x03' : msg.kind === 'input' ? msg.text : ''
      if (typeof value === 'string' && value && !item.shell?.input(value))
        send(o, { kind: 'notice', message: '终端正在处理大量输入，本次内容未送达。请稍后分段输入。' })
    }
  }
  function position(event: IpcMainEvent, lease: string, rect: DockBounds | null) {
    const o = owner
    if (!o || lease !== o.lease || !trustedTop(event)) return
    if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) {
      collapse(o)
      return
    }
    o.bounds = { x: rect.x, y: rect.y, width: rect.width, height: rect.height, dark: !!rect.dark }
    layout(o)
  }

  // Dedicated, non-persistent session. No workspace/desktop preload, no
  // navigation, no network or frame access from this view.
  let local: Electron.Session | undefined
  function privateSession() {
    if (local) return local
    local = session.fromPartition('lingyuan-console-' + randomUUID(), { cache: false })
    local.setPermissionCheckHandler(() => false)
    local.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    local.on('will-download', (event) => event.preventDefault())
    local.webRequest.onBeforeRequest((details, next) =>
      next({ cancel: details.url !== html && details.url !== css }),
    )
    return local
  }
  async function buildSurface(root: Root) {
    const view = new WebContentsView({
      webPreferences: {
        session: privateSession(),
        preload: join(dir, 'surface.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        devTools: false,
        webgl: false,
        spellcheck: false,
        backgroundThrottling: false,
      },
    })
    const o: Owner = {
      root,
      lease: root.project.lease,
      view,
      slots: new Map(),
      active: '',
      sequence: 0,
      focus: true,
      ready: false,
      bounds: null,
    }
    owner = o
    view.setVisible(false)
    win.contentView.addChildView(view)
    const wc = view.webContents
    wc.on('blur', () => quotes.drop(o))
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (event) => event.preventDefault())
    wc.on('will-frame-navigate', (event) => event.preventDefault())
    wc.on('will-attach-webview', (event) => event.preventDefault())
    const gone = () => {
      if (owner === o) stop()
    }
    wc.on('render-process-gone', gone)
    wc.on('destroyed', gone)
    wc.on('unresponsive', gone)
    wc.on('preload-error', gone)
    try {
      await wc.loadURL(html)
      if (!o.ready && valid(o))
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, 7000)
          o.wake = () => {
            clearTimeout(timeout)
            resolve()
          }
        })
      o.wake = undefined
      if (!o.ready) throw unavailable()
    } catch {
      gone()
      throw Error('终端界面不可用，请重新安装完整的 Windows 客户端。')
    }
    if (!valid(o)) {
      gone()
      throw badRoot()
    }
  }
  async function open(event: IpcMainInvokeEvent, action: string, lease: string) {
    if (!trustedTop(event) || typeof lease !== 'string' || lease.length > 96) throw unavailable()
    if (action === 'status')
      return enabled && owner?.lease === lease && valid(owner) ? status(owner) : blank(lease)
    if (action !== 'open' || !isFront() || opening) throw unavailable()
    if (build < 17763) throw Error('本机终端需要 Windows 10 1809 或更高版本。')
    opening = true
    try {
      const root = access(lease)
      await verifyRoot(root)
      if (!isFront() || !trustedTop(event) || access(lease) !== root) throw badRoot()
      if (owner?.lease === lease && valid(owner)) {
        owner.focus = true
        return true
      }
      if (owner) stop()
      const token = generation
      const result = await dialog.showMessageBox(win, {
        type: 'question',
        title: '打开本机终端',
        message: '在此项目启动 Windows 命令提示符？',
        detail: [
          '起始目录',
          root.base,
          '',
          '命令具有当前 Windows 用户权限，可访问项目外的文件和网络。',
          '仅本人输入，终端内容不会自动发给模型或其他设备。',
          '收起或切换页面时仍可运行。关闭标签、切换项目或退出应用会结束本终端及同组进程。',
        ].join('\n'),
        buttons: ['取消', '打开本机终端'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      if (result.response !== 1) return false
      await verifyRoot(root)
      if (token !== generation || !visible() || !trustedTop(event) || access(lease) !== root)
        throw badRoot()
      await buildSurface(root)
      return true
    } finally {
      opening = false
    }
  }
  const refresh = () => {
    if (owner) layout(owner)
  }
  const pause = () => {
    dropQuote()
    if (owner) owner.view.setVisible(false)
  }
  const lock = () => {
    if (owner) {
      collapse(owner)
      update(owner, true)
    }
  }
  const navigate = (e: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (e.isMainFrame && !e.isSameDocument) stop()
  }
  ipcMain.handle(panelRequest, open)
  ipcMain.on(panelBounds, position)
  ipcMain.on(terminalAction, receive)
  ipcMain.on(panelTarget, destination)
  win.on('blur', dropQuote)
  win.on('hide', pause)
  win.on('minimize', pause)
  win.on('restore', refresh)
  win.on('show', refresh)
  win.on('focus', refresh)
  win.on('query-session-end', stop)
  win.webContents.on('did-start-navigation', navigate)
  win.webContents.on('render-process-gone', stop)
  win.webContents.on('unresponsive', stop)
  app.on('before-quit', stop)
  powerMonitor.on('lock-screen', lock)
  powerMonitor.on('suspend', lock)
  return {
    stop,
    dispose() {
      stop()
      ipcMain.removeHandler(panelRequest)
      ipcMain.removeListener(panelBounds, position)
      ipcMain.removeListener(terminalAction, receive)
      ipcMain.removeListener(panelTarget, destination)
      win.removeListener('blur', dropQuote)
      win.removeListener('hide', pause)
      win.removeListener('minimize', pause)
      win.removeListener('restore', refresh)
      win.removeListener('show', refresh)
      win.removeListener('focus', refresh)
      win.removeListener('query-session-end', stop)
      if (alive()) {
        win.webContents.removeListener('did-start-navigation', navigate)
        win.webContents.removeListener('render-process-gone', stop)
        win.webContents.removeListener('unresponsive', stop)
      }
      app.removeListener('before-quit', stop)
      powerMonitor.removeListener('lock-screen', lock)
      powerMonitor.removeListener('suspend', lock)
    },
  }
}
