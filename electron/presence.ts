import { app, BrowserWindow, Menu, powerMonitor, Tray } from 'electron'
import { join } from 'node:path'
import type { NativeCalls } from '../src/platform/desktop-contract'

type Status = NativeCalls['desktop.tray'][0]
type Shortcut = 'home' | 'tasks' | 'link'

export function reveal(win: BrowserWindow) {
  if (win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

// No autostart, wake lock, or separate service. Hiding is a per-profile choice.
// If the shell cannot create a tray icon, normal window close still works.
export function presence(win: BrowserWindow, hidden: boolean, post: (data: unknown) => void) {
  let icon: Tray | undefined
  let leave = false
  let last = ''
  const open = (page?: Shortcut) => {
    if (hidden || win.isDestroyed()) return
    reveal(win)
    if (page) post({ op: 'navigate', page })
  }
  const quit = () => {
    leave = true
    win.close()
  }
  const mark = () => {
    leave = true
  }
  const resume = () => post({ op: 'resume' })
  app.on('before-quit', mark)
  win.on('query-session-end', mark)
  win.on('show', resume)
  powerMonitor.on('resume', resume)
  powerMonitor.on('unlock-screen', resume)
  function clear() {
    if (icon && !icon.isDestroyed()) icon.destroy()
    icon = undefined
    last = ''
  }
  function configure(status: Status) {
    if (!status.enabled || hidden) {
      if (icon && !hidden && !win.isVisible() && !leave) open()
      clear()
      return false
    }
    const pending = Math.max(0, Math.trunc(status.pending) || 0)
    const running = Math.max(0, Math.trunc(status.running) || 0)
    const text =
      [pending ? pending + ' 项待确认' : '', running ? running + ' 项执行中' : '']
        .filter(Boolean)
        .join(' · ') || '可接收手机任务'
    if (last === text && icon && !icon.isDestroyed()) return true
    try {
      if (!icon || icon.isDestroyed()) {
        icon = new Tray(
          join(
            app.getAppPath(),
            'resources',
            process.platform === 'win32' ? 'lingyuan.ico' : 'lingyuan.png',
          ),
        )
        icon.on('click', () => open())
      }
      icon.setToolTip('灵元 · ' + text)
      icon.setContextMenu(
        Menu.buildFromTemplate([
          { label: '灵元 · ' + text, enabled: false },
          { type: 'separator' },
          { label: '打开工作台', click: () => open() },
          { label: '新对话', click: () => open('home') },
          { label: '任务中心', click: () => open('tasks') },
          { label: '设备接力', click: () => open('link') },
          { type: 'separator' },
          { label: '退出灵元', click: quit },
        ]),
      )
      last = text
      return true
    } catch {
      if (!win.isVisible()) open()
      clear()
      return false
    }
  }
  win.once('closed', () => {
    app.off('before-quit', mark)
    powerMonitor.off('resume', resume)
    powerMonitor.off('unlock-screen', resume)
    clear()
  })
  return {
    configure,
    hideOnClose() {
      if (leave || !icon || icon.isDestroyed()) return false
      win.hide()
      return true
    },
  }
}
