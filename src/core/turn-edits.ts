import { create } from 'zustand'
import { useData } from './app'

type Grant = { thread: string; valid: () => boolean; close: () => void }
const active = create<ReadonlyMap<string, Grant>>(() => new Map())

// Local, revocable and intentionally absent from conversation state and the relay.
// One model run can span multiple tool calls. A later queue entry has its own run.
export function openTurnEdits(thread: string, run: string, signal: AbortSignal, valid: () => boolean) {
  if (signal.aborted || !valid() || active.getState().has(run)) return false
  const close = () => {
    const current = active.getState()
    if (current.get(run)?.close !== close) return
    signal.removeEventListener('abort', close)
    release()
    const next = new Map(current)
    next.delete(run)
    active.setState(next, true)
  }
  const release = useData.subscribe(() => {
    if (!valid()) close()
  })
  signal.addEventListener('abort', close, { once: true })
  const grant = { thread, valid, close }
  active.setState(new Map(active.getState()).set(run, grant), true)
  return true
}

export function turnMayEdit(thread: string, run: string) {
  const grant = active.getState().get(run)
  return grant?.thread === thread && grant.valid()
}

export function endTurnEdits(run: string) {
  active.getState().get(run)?.close()
}

export function clearThreadEdits(thread: string) {
  for (const grant of active.getState().values()) if (grant.thread === thread) grant.close()
}

export function useTurnEdits(run: string) {
  return active((grants) => grants.get(run)?.close)
}
