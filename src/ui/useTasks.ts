import { useMemo } from 'react'
import { useData, useUI } from '../core/app'
import { useHub } from '../sync/coordinator'
import { visibleThreads } from '../sync/paths'

export function useTasks() {
  const threads = useData((s) => s.threads)
  const focus = useUI((s) => s.thread)
  const peers = useHub((s) => s.peers)
  return useMemo(() => visibleThreads(threads, peers, focus), [threads, peers, focus])
}
