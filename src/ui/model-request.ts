import { useEffect } from 'react'
import type { Thread } from '../core/types'
import { ui } from '../core/app'

// Keep the account picker anchored to the composer that owns this turn.
// Messages are also rendered in previews and on paired devices.
const requests = new EventTarget()
const key = (id: string, code: boolean) => (code ? 'code/' : 'chat/') + id
export function requestModel(id: string, code: boolean) {
  requests.dispatchEvent(new Event(key(id, code)))
}
export function useModelRequest(thread: Thread | undefined, code: boolean, open: () => void) {
  const id = thread?.origin ? undefined : thread?.id
  useEffect(() => {
    if (!id) return
    const handler = () => {
      const screen = ui()
      if (code ? screen.page === 'code' : screen.page === 'thread' && screen.thread === id) open()
    }
    const name = key(id, code)
    requests.addEventListener(name, handler)
    return () => requests.removeEventListener(name, handler)
  }, [id, code, open])
}
