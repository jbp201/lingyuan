import { useEffect, useState } from 'react'
import { scope, useStoreStatus, safeError } from '../core/app'
import { library, type SavedTool } from './storage'

const empty: SavedTool[] = []
export function useShelf() {
  const owner = useStoreStatus((s) => s.scope)
  const [view, set] = useState<{ owner: string; rows: SavedTool[]; error?: string }>()
  useEffect(() => {
    let closed = false,
      serial = 0
    function refresh() {
      const ticket = ++serial
      const current = () => !closed && ticket === serial && scope() === owner
      void library(owner)
        .then((rows) => {
          if (current()) set({ owner, rows })
        })
        .catch((error) => {
          if (current()) set({ owner, rows: [], error: safeError(error) })
        })
    }
    refresh()
    window.addEventListener('lingyuan:personal-tools', refresh)
    return () => {
      closed = true
      window.removeEventListener('lingyuan:personal-tools', refresh)
    }
  }, [owner])
  return {
    owner,
    rows: view?.owner === owner ? view.rows : empty,
    error: view?.owner === owner ? view.error : undefined,
    loading: view?.owner !== owner,
  }
}
