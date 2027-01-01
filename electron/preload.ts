import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopAPI } from '../src/platform/desktop-contract'
import { recordingBridge } from './microphone-preload'
import { computerBridge } from './computer/preload'
import { terminalDock } from './terminal/bridge'
import { folderDropReceiver } from './folder-drop-preload'
import { pageCheckBridge } from './page-check/preload'

const events = new Set(['host.changed', 'desktop.command', 'workspace.event', 'release.progress'])
const api: DesktopAPI = {
  ...(process.isMainFrame && process.platform === 'win32'
    ? {
        recording: recordingBridge(),
        computer: computerBridge(),
        terminal: terminalDock(),
        takeFolderDrop: folderDropReceiver(),
        pageCheck: pageCheckBridge(),
      }
    : {}),
  request: (topic, args) => ipcRenderer.invoke('lingyuan', topic, args),
  listen(topic, callback) {
    if (!events.has(topic)) throw new Error('未注册的工作台事件')
    const handle = (_event: Electron.IpcRendererEvent, value: unknown) => callback(value)
    ipcRenderer.on(topic, handle)
    return () => {
      ipcRenderer.removeListener(topic, handle)
    }
  },
}
contextBridge.exposeInMainWorld('lingyuan', api)
