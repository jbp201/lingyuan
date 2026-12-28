import { useEffect, useRef, useState } from 'react'
import type { Note } from '../core/types'
import { errorText } from '../studio/model'
import type { KnowledgeHit } from './contract'
import type { CurrentIndex } from './freshness'
import { readWindow, searchKnowledge } from './search'

export interface SearchState {
  query: string
  similar?: { id: string; title: string }
}
export const emptySearch: SearchState = { query: '' }

export function useResults(
  scope: string,
  notes: readonly Note[],
  indexes: CurrentIndex[],
  request: SearchState,
  diverse: boolean,
  limit: number,
  inactive: boolean,
) {
  const [hits, set] = useState<KnowledgeHit[]>([])
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [more, hasMore] = useState(false)
  const previous = useRef<{ request: SearchState; indexes: CurrentIndex[]; limit: number } | undefined>(
    undefined,
  )
  useEffect(() => {
    const job = new AbortController()
    const { signal } = job
    if (inactive || !indexes.length) {
      wait(false)
      set([])
      fail('')
      hasMore(false)
      return
    }
    const run = async () => {
      fail('')
      const last = previous.current
      const expanding = last && request === last.request && indexes === last.indexes && limit > last.limit
      previous.current = { request, indexes, limit }
      wait(!expanding)
      if (expanding) hasMore(false)
      const { query, similar } = request
      const rows = query
        ? await searchKnowledge({
            scope,
            notes,
            signal,
            sourceIds: indexes.map((i) => i.source.id),
            query,
            diverse,
            limit: Math.min(80, limit + 1),
            excludeHitId: similar?.id,
          })
        : (
            await Promise.all(indexes.slice(0, limit + 1).map((index) => readWindow(scope, index, 0, 1)))
          ).flat()
      if (signal.aborted) return
      hasMore(rows.length > limit)
      set(rows.slice(0, limit))
    }
    void run()
      .catch((e) => {
        if (!signal.aborted) {
          fail(errorText(e))
          set([])
        }
      })
      .finally(() => {
        if (!signal.aborted) wait(false)
      })
    return () => job.abort()
  }, [scope, notes, indexes, request, diverse, limit, inactive])
  return { hits, pending, error, more }
}
