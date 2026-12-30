import { useLayoutEffect, useMemo, useState } from 'react'
import { scope, threadById, useData, useStoreStatus } from '../../core/app'
import { hasHistory, historyRows } from './history'
import type { Group, Source } from './catalog'
import type { Session } from './useMention'
import type { ChatEntry } from '../../core/types'

const none: Source[] = []
export function localDestination(s: Session) {
  if (s.remote !== undefined || s.owner !== scope() || !useStoreStatus.getState().ready) return false
  if (!s.thread) return true
  const target = threadById(s.thread)
  return !!target && !target.origin
}

export function useHistory(session: Session, term: string, group: Group) {
  const ready = useStoreStatus((s) => s.ready && s.scope === session.owner)
  const threads = useData((s) => s.threads)
  const local = ready && localDestination(session)
  const available = useMemo(() => local && hasHistory(threads), [local, threads])
  const enabled = local && (group === '全部' || group === '本项目' || group === '对话' || group === '回复')
  const cache = useMemo(() => new WeakMap<ChatEntry, string>(), [session.owner])
  const request = useMemo(
    () =>
      enabled
        ? {
            threads,
            term,
            group,
            where: { thread: session.thread, project: session.project?.id, folder: session.folder?.id },
          }
        : undefined,
    [enabled, threads, term, group, session.thread, session.project?.id, session.folder?.id],
  )
  const [found, set] = useState<{ request: typeof request; rows: Source[] }>()
  useLayoutEffect(() => {
    if (!request) return
    let timer: number | undefined
    const iterator = historyRows(request.threads, request.where, request.term, request.group, cache)
    const next = () => {
      if (!localDestination(session)) return
      const end = performance.now() + 6
      do {
        const batch = iterator.next()
        if (batch.done) {
          set({ request, rows: batch.value })
          return
        }
      } while (performance.now() < end)
      timer = window.setTimeout(next, 0)
    }
    next()
    return () => {
      clearTimeout(timer)
    }
  }, [request, cache])
  const rows = request && found?.request === request ? found.rows : none
  return { rows, available, pending: !!request && found?.request !== request, local }
}
