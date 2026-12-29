import { useEffect, useState } from 'react'
import { go, scope } from '../core/app'

export type ReviewSelection = { model: string; group: string }
type Target = 'usage' | 'models'
type Pending = { target: Target; owner: string; selection: ReviewSelection }
let pending: Pending | undefined

/** A one-use view filter. No binding, token, project or model setting is written. */
export function reviewLink(target: Target, selection: ReviewSelection) {
  pending = { target, owner: scope(), selection }
  go(target)
}
export function useReviewLink(target: Target) {
  const [arrival] = useState(() =>
    pending?.target === target && pending.owner === scope() ? pending : undefined,
  )
  useEffect(() => {
    if (pending === arrival) pending = undefined
  }, [arrival])
  return arrival?.owner === scope() ? arrival.selection : undefined
}
if (typeof window !== 'undefined')
  window.addEventListener('lingyuan:scope-leave', () => {
    pending = undefined
  })
