import { ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DockState, TerminalDock, QuoteRequest } from '../../src/code/terminal/contracts'
import { confirmedSelection, quoteTime } from '../../src/code/terminal/selection'
import {
  panelBounds,
  panelRequest,
  panelState,
  panelQuote,
  panelTarget,
  isTicket,
  isTarget,
  type Delivery,
} from './protocol'

export function terminalDock(): TerminalDock {
  let detach: (() => void) | undefined
  return {
    // A subscription can accept or decline a request from the isolated
    // console. It has no way to ask for a selection or read a terminal.
    onQuote: (lease, receive) => {
      detach?.()
      let live = true
      let pin: { ticket: string; expires: number; ready: boolean } | undefined
      let timer: ReturnType<typeof setTimeout> | undefined
      const relay = async (request: QuoteRequest) => {
        try {
          return await receive(request)
        } catch {
          return
        }
      }
      const clear = () => {
        clearTimeout(timer)
        const old = pin
        pin = undefined
        return old
      }
      const drop = () => {
        const old = clear()
        if (old) void relay({ kind: 'drop', ticket: old.ticket })
      }
      const handler = async (_event: IpcRendererEvent, value: Delivery) => {
        if (!live || value?.lease !== lease || !isTicket(value.ticket)) return
        const { ticket } = value
        if (value.kind === 'drop') {
          if (pin?.ticket === ticket) drop()
          return
        }
        const remaining = value.expires - Date.now()
        if (
          document.visibilityState !== 'visible' ||
          !Number.isFinite(value.expires) ||
          remaining <= 0 ||
          remaining > quoteTime
        )
          return
        const { expires } = value
        if (value.kind === 'prepare') {
          drop()
          const current = { ticket, expires, ready: false }
          pin = current
          timer = setTimeout(drop, remaining)
          const reply = await relay({ kind: 'prepare', ticket, expires })
          if (!live || pin !== current || Date.now() >= expires) return
          const answer = isTarget(reply) && document.visibilityState === 'visible' ? reply : undefined
          current.ready = !!answer
          if (!answer) drop()
          ipcRenderer.send(panelTarget, lease, ticket, answer)
        } else if (
          value.kind === 'append' &&
          pin?.ready &&
          pin.ticket === ticket &&
          pin.expires === expires
        ) {
          if (!confirmedSelection(value.text)) {
            drop()
            return
          }
          clear()
          await relay({ kind: 'append', ticket, expires, text: value.text })
        }
      }
      const leaving = () => {
        if (document.hidden) drop()
      }
      document.addEventListener('visibilitychange', leaving)
      ipcRenderer.on(panelQuote, handler)
      const off = () => {
        if (!live) return
        live = false
        ipcRenderer.removeListener(panelQuote, handler)
        document.removeEventListener('visibilitychange', leaving)
        drop()
        if (detach === off) detach = undefined
      }
      detach = off
      return off
    },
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
