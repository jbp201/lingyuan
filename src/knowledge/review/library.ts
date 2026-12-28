import { readData, writeData } from '../../core/storage'
import { decisionCount, type Review, type ReviewSummary } from './model'

const active = new Map<string, Promise<void>>()
const root = (scope: string) => 'review/v1/' + encodeURIComponent(scope) + '/'
const entry = (scope: string, id: string) => root(scope) + 'study/' + id
const list = (scope: string) => readData<ReviewSummary[]>(root(scope) + 'index', [])
function serialize<T>(scope: string, task: () => Promise<T>) {
  const work = (active.get(scope) || Promise.resolve()).then(task, task)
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
  const review = await readData<Review | null>(entry(scope, id), null)
  if (!review) throw new Error('这份综述已移除或不在当前空间。')
  return review
}
export function saveReview(scope: string, review: Review) {
  return serialize(scope, async () => {
    const location = entry(scope, review.id)
    const all = await list(scope)
    const prior = all.find((x) => x.id === review.id)
    if ((prior?.revision || 0) !== review.revision)
      throw new Error('此综述已在另一处更新。请另存副本以保留当前记录。')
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
    await writeData(location, next)
    await writeData(root(scope) + 'index', [summary, ...all.filter((item) => item.id !== review.id)])
    return next
  })
}
export function removeReview(scope: string, id: string) {
  return serialize(scope, async () => {
    const all = await list(scope)
    await writeData(entry(scope, id), null)
    await writeData(
      root(scope) + 'index',
      all.filter((item) => item.id !== id),
    )
  })
}
export function clearReviews(scope: string) {
  return serialize(scope, async () => {
    const all = await list(scope)
    for (const row of all) await writeData(entry(scope, row.id), null)
    await writeData(root(scope) + 'index', null)
  })
}
