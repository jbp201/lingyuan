import { useMemo, useSyncExternalStore } from 'react'

export function useMedia(query: string) {
  const media = useMemo(() => window.matchMedia(query), [query])
  return useSyncExternalStore(
    (change) => {
      media.addEventListener('change', change)
      return () => media.removeEventListener('change', change)
    },
    () => media.matches,
  )
}
