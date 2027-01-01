import { scope, threadById, ui, useData, useStoreStatus, useUI } from '../../core/app'
import { denied, type PageCheckBridge } from './contract'
import type { Copy } from './snapshot'

export function currentCopy(copy: Copy) {
  const t = threadById(copy.thread)
  const entry = t?.entries.find((row) => row.id === copy.run)
  return (
    scope() === copy.owner &&
    useStoreStatus.getState().ready &&
    ui().page === 'thread' &&
    ui().thread === copy.thread &&
    !!t &&
    !t.origin &&
    !t.sourceUnavailable &&
    t.workspace?.access !== 'read' &&
    entry?.role === 'assistant' &&
    !entry.origin &&
    !entry.windowTask &&
    !!entry.outputs?.includes(copy.set)
  )
}

export async function executeCopy(copy: Copy, api: PageCheckBridge, ticket: string, signal: AbortSignal) {
  const controller = new AbortController()
  const stop = () => {
    controller.abort()
    api.stop(ticket)
  }
  const check = () => {
    if (!currentCopy(copy)) stop()
  }
  const release = [useUI.subscribe(check), useData.subscribe(check), useStoreStatus.subscribe(check)]
  signal.addEventListener('abort', stop, { once: true })
  try {
    if (signal.aborted || !currentCopy(copy)) return denied('stopped')
    const report = await api.run(ticket)
    return controller.signal.aborted || signal.aborted || !currentCopy(copy) ? denied('stopped') : report
  } finally {
    signal.removeEventListener('abort', stop)
    for (const off of release) off()
    api.stop(ticket)
  }
}
