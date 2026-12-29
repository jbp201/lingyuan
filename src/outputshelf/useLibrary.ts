import { useEffect, useReducer, useState } from 'react'
import { scope, useStoreStatus } from '../core/app'
import type { Summary } from './model'

type Index = { items?: Map<string, Summary>; error?: string; busy: boolean }

/** One summary query for this scope, never a full work or its attachments while listing. */
export function useLibrary(owner: string, required: boolean) {
  const [index, setIndex] = useState<Index>({ busy: required })
  const [version, refresh] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!required) return
    let live = true
    let latest = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const current = () => live && scope() === owner && useStoreStatus.getState().ready
    const load = async () => {
      if (!current()) return
      const request = ++latest
      setIndex((old) => ({ ...old, busy: true, error: undefined }))
      try {
        const { listStudioItems } = await import('../studio/library')
        if (!current() || request !== latest) return
        const summaries = await listStudioItems(owner)
        if (!current() || request !== latest) return
        const items = new Map<string, Summary>()
        for (const { id, kind, title, createdAt, updatedAt } of summaries)
          items.set(id, { id, kind, title, createdAt, updatedAt })
        setIndex({ items, busy: false })
      } catch {
        if (current() && request === latest)
          setIndex({ busy: false, error: '暂时无法核对办公作品，请稍后刷新。' })
      }
    }
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ scope?: string }>).detail?.scope !== owner) return
      clearTimeout(timer)
      timer = setTimeout(() => void load(), 90)
    }
    const leave = () => {
      live = false
      clearTimeout(timer)
    }
    window.addEventListener('lingyuan:studio-changed', changed)
    window.addEventListener('lingyuan:scope-leave', leave)
    void load()
    return () => {
      leave()
      window.removeEventListener('lingyuan:studio-changed', changed)
      window.removeEventListener('lingyuan:scope-leave', leave)
    }
  }, [owner, required, version])
  return { ...index, busy: required && index.busy, refresh }
}
