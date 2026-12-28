import { commitParts, readData } from '../../core/storage'
import { decisionCount, type Review, type ReviewSummary } from './model'

const active = new Map<string, Promise<void>>()
const root = (scope: string) => 'review/v1/' + encodeURIComponent(scope)
const entry = (id: string) => 'study/' + id
const list = (scope: string) => readData<ReviewSummary[]>(root(scope) + '/index', [])
const read = (scope: string, id: string) => readData<Review | null>(root(scope) + '/' + entry(id), null)

// Keep the v1 index and study paths (also their encrypted storage bindings).
// A failed commit leaves both the prior body and its revision discoverable.
function commit(scope: string, index: ReviewSummary[] | null, changes: Map<string, Review | null>) {
  const parts = new Map<string, unknown>(changes)
  parts.set('index', index)
  return commitParts(root(scope), { version: 1, count: index?.length ?? 0 }, parts)
}

function serialize<T>(scope: string, task: () => Promise<T>) {
  const run = () =>
    typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request(root(scope), task)
      : task()
  const work = (active.get(scope) ?? Promise.resolve()).then(run)
  const done = work.then(
    () => {},
    () => {},
  )
  active.set(scope, done)
  void done.then(() => {
    if (active.get(scope) === done) active.delete(scope)
  })
  return work
}
export async function listReviews(scope: string) {
  await active.get(scope)
  return list(scope)
}
export async function loadReview(scope: string, id: string) {
  await active.get(scope)
  const review = await read(scope, id)
  if (!review) throw new Error('这份综述已移除或不在当前空间。')
  return review
}
export function saveReview(scope: string, review: Review) {
  return serialize(scope, async () => {
    const all = await list(scope)
    const prior = all.find((x) => x.id === review.id)
    if ((prior?.revision ?? 0) !== review.revision) {
      // Before atomic writes an interruption could leave the v1 index behind
      // its body. Recover only if this editor actually loaded that newer body.
      const current = await read(scope, review.id)
      if (!current || current.revision !== review.revision || (prior?.revision ?? 0) > review.revision)
        throw new Error('此综述已在另一处更新。请另存副本以保留当前记录。')
    }
    const revision = Math.max(Date.now(), review.revision + 1)
    const next = { ...review, revision }
    const summary: ReviewSummary = {
      id: review.id,
      title: review.title,
      question: review.question,
      count: review.rows.length,
      included: decisionCount(review, 'include'),
      revision,
    }
    await commit(
      scope,
      [summary, ...all.filter((item) => item.id !== review.id)],
      new Map([[entry(review.id), next]]),
    )
    return next
  })
}
export function removeReview(scope: string, id: string) {
  return serialize(scope, async () => {
    const all = await list(scope)
    await commit(
      scope,
      all.filter((item) => item.id !== id),
      new Map([[entry(id), null]]),
    )
  })
}
export function clearReviews(scope: string) {
  return serialize(scope, async () => {
    const all = await list(scope)
    await commit(scope, null, new Map(all.map((row) => [entry(row.id), null])))
  })
}
