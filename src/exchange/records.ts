import { readData, readParts, commitParts } from '../core/storage'
import { scope } from '../core/app'
import { corresponds, type Request, type Packet } from './packet'

export type Origin = {
  side: 'home'
  work: string
  request: Request
  revision: number
  start: number
  left: string
  right: string
  unique: boolean
  last?: { at: number; count: number }
}
export type Away = {
  side: 'away'
  work: string
  request: Request
  comment: string
  last?: { at: number; count: number }
}
export type Link = Origin | Away
export type Summary = {
  ticket: string
  work: string
  side: Link['side']
  title: string
  issued: number
  last?: Link['last']
}

const root = (owner: string) => 'document-review-v1/' + owner
const key = (side: Link['side'], ticket: string) => side + '-' + ticket
const records = (owner: string) => readData<Summary[]>(root(owner), [])
let tail = Promise.resolve()
export async function list(owner: string, work: string) {
  await tail
  return (await records(owner)).filter((x) => x.work === work)
}
export async function obtain(owner: string, side: Link['side'], ticket: string): Promise<Link | undefined> {
  await tail
  const known = await records(owner)
  if (!known.some((x) => x.ticket === ticket && x.side === side)) return
  const ref = key(side, ticket)
  return (await readParts(root(owner), [ref])).get(ref) as Link
}
export async function associated(owner: string, packet: Packet) {
  const link = await obtain(owner, packet.kind === 'reply' ? 'home' : 'away', packet.ticket)
  if (link && !corresponds(link.request, packet))
    throw Error('编号相同，但标题、原文或说明与记录不符。请取回原返修单并重新核对。')
  return link
}
function mutate(
  owner: string,
  build: (items: Summary[]) => { next: Summary[]; diff: Map<string, Link | null> } | undefined,
) {
  const op = tail.then(async () => {
    const change = build(await records(owner))
    if (!change) return
    if (scope() !== owner) throw Error('资料空间已切换，请重新打开文稿。')
    await commitParts(root(owner), change.next, change.diff)
  })
  tail = op.catch(() => {})
  return op
}
export function remember(owner: string, link: Link) {
  return mutate(owner, (items) => {
    const {
      side,
      work,
      last,
      request: { ticket, title, issued },
    } = link
    const previous = items.find((x) => x.side === side && x.ticket === ticket)
    if (previous && previous.work !== work) throw Error('此返修单已关联另一份文稿。')
    const next = [{ ticket, side, work, title, issued, last }, ...items.filter((x) => x !== previous)]
    return { next, diff: new Map([[key(side, ticket), link]]) }
  })
}
export function forget(owner: string, work: string, one?: Summary) {
  return mutate(owner, (items) => {
    const selected = items.filter(
      (x) => x.work === work && (!one || (one.ticket === x.ticket && one.side === x.side)),
    )
    if (!selected.length) return
    const drop = new Set(selected)
    return {
      next: items.filter((x) => !drop.has(x)),
      diff: new Map(selected.map((x) => [key(x.side, x.ticket), null])),
    }
  })
}
