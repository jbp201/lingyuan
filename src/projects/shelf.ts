import { useEffect, useState } from 'react'
import { safeError, scope, useData } from '../core/app'
import type { LocalItem } from '../transfer/contracts'

export function useInventory() {
  const notes = useData((s) => s.notes)
  const [all, items] = useState<LocalItem[]>([])
  const [error, fail] = useState('')
  const [ready, setReady] = useState(false)
  const [key, bump] = useState(0)
  const refresh = () => bump((k) => k + 1)
  useEffect(() => {
    const owner = scope()
    const reload = (event: Event) => {
      if (
        !('detail' in event) ||
        !(event as CustomEvent).detail?.scope ||
        (event as CustomEvent).detail.scope === owner
      )
        refresh()
    }
    const names = ['lingyuan:studio-changed', 'lingyuan:board-change', 'lingyuan:reading-changed']
    names.forEach((name) => window.addEventListener(name, reload))
    return () => names.forEach((name) => window.removeEventListener(name, reload))
  }, [])
  useEffect(() => {
    let listen = true
    const owner = scope()
    fail('')
    void import('../transfer/review')
      .then((m) => m.inventory({ scope: owner, notes }))
      .then((rows) => {
        if (listen && owner === scope()) {
          items(rows)
          setReady(true)
        }
      })
      .catch((e) => {
        if (listen && owner === scope()) {
          fail(safeError(e))
          setReady(true)
        }
      })
    return () => {
      listen = false
    }
  }, [notes, key])
  return { all, ready, error, refresh }
}
