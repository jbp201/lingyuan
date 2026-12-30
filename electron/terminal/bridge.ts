import { ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DockState, TerminalDock } from '../../src/code/terminal/contracts'
import { panelBounds, panelRequest, panelState } from './protocol'

export function terminalDock(): TerminalDock {
  return {
    status: (lease) => ipcRenderer.invoke(panelRequest, 'status', lease),
    open: (lease) => {
      if (!navigator.userActivation.isActive || document.visibilityState !== 'visible')
        return Promise.resolve(false)
      return ipcRenderer.invoke(panelRequest, 'open', lease)
    },
    place: (lease, rect) => ipcRenderer.send(panelBounds, lease, rect),
    listen: (callback) => {
      const report = (_event: IpcRendererEvent, state: DockState) => callback(state)
      ipcRenderer.on(panelState, report)
      return () => ipcRenderer.removeListener(panelState, report)
    },
  }
}
