import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopAPI } from '../src/platform/desktop-contract'

const events = new Set(['host.changed', 'desktop.command', 'workspace.event'])
const api: DesktopAPI = {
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
