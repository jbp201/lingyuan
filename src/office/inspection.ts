import type { Deck } from '../studio/model'
import type { MarkDelta } from './anchors'
import type { FormulaImpact } from './impact'
export type PageChange = { label: string; from?: number; to?: number }
export type TextChange = { label: string; before: string; after: string; result?: string }
export type Review =
  | { kind: 'slides'; before: Deck; after: Deck; pages: PageChange[]; notes: boolean }
  | { kind: 'document'; rows: TextChange[]; marks?: MarkDelta[] }
  | { kind: 'sheet'; rows: TextChange[]; impact?: FormulaImpact }

const approvals = new WeakSet<Review>()
export function approveMarks(review: Review, confirmed: boolean) {
  if (confirmed) approvals.add(review)
  else approvals.delete(review)
}
export function needsMarkReview(review?: Review) {
  return !!review && review.kind === 'document' && !!review.marks?.length && !approvals.has(review)
}

// Approvals may be forwarded, but these richer local previews never enter
// chat storage, the model prompt, or a device message.
const cache = new Map<string, { owner: string; review: Review }>()
export function holdReview(owner: string, run: string, call: string, review: Review) {
  const key = JSON.stringify([run, call])
  const entry = { owner, review }
  cache.set(key, entry)
  return () => {
    approvals.delete(review)
    if (cache.get(key) === entry) cache.delete(key)
  }
}
export function readReview(owner: string, run: string, call: string) {
  const item = cache.get(JSON.stringify([run, call]))
  return item?.owner === owner ? item.review : undefined
}
