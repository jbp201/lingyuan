import { scope, useStoreStatus } from '../../core/app'
import type { Work } from '../../studio/model'
import { loadWork, openEditor, studioRevision } from '../../studio/library'
import { checkedPlace, fingerprint, queueExport } from './shared'
import type { OfficeChecks, OfficeInspection, OfficeKind, OfficeLocator, OfficeVersion } from './contract'
export type * from './contract'
export type { Work } from '../../studio/model'

type Stamp = Omit<OfficeVersion, 'digest'>
type Ticket = { stamp: Stamp; digest: Promise<string | undefined> }
const isKind = (value: unknown): value is OfficeKind =>
  value === 'document' || value === 'sheet' || value === 'slides'
const stale = () => Error('作品已改动、移除或工作区已切换。请打开当前版本重新核对。')
const invalid = () => Error('只能检查本次任务刚创建的 Word、演示或工作簿，请使用实际返回的核查编号。')
let epoch = 0
if (typeof window !== 'undefined') {
  const leave = () => {
    epoch++
  }
  window.addEventListener('lingyuan:scope-leave', leave)
  window.addEventListener('lingyuan:sign-out', leave)
}
function current(owner: string, generation: number) {
  const state = useStoreStatus.getState()
  return !!owner && epoch === generation && state.ready && scope() === owner
}
function guard(owner: string, generation: number, signal: AbortSignal, active: () => boolean) {
  return () => {
    if (signal.aborted) throw new DOMException('已取消本机核查。', 'AbortError')
    if (!current(owner, generation)) throw stale()
    if (!active()) throw invalid()
  }
}
function valid(s: Stamp) {
  return (
    typeof s.id === 'string' &&
    !!s.id &&
    s.id.length <= 200 &&
    isKind(s.kind) &&
    s.revision === 1 &&
    Number.isSafeInteger(s.updatedAt) &&
    s.updatedAt >= 0 &&
    Number.isSafeInteger(s.createdAt) &&
    s.createdAt >= 0
  )
}
function snapshot(work: Work): Stamp | undefined {
  if (!work?.content) return
  const { id, kind, revision, createdAt, updatedAt } = work
  if (!isKind(kind) || kind !== work.content.kind) return
  const stamp = { id, kind, revision, createdAt, updatedAt }
  return valid(stamp) ? stamp : undefined
}
function versionOf(v: OfficeVersion): OfficeVersion {
  if (!v || !valid(v) || typeof v.digest !== 'string' || !/^[a-f0-9]{64}$/.test(v.digest)) throw stale()
  const { id, kind, revision, createdAt, updatedAt, digest } = v
  return Object.freeze({ id, kind, revision, createdAt, updatedAt, digest })
}
function same(s: Stamp, item?: { kind: string; revision?: number; createdAt: number; updatedAt: number }) {
  return (
    !!item &&
    s.kind === item.kind &&
    s.revision === item.revision &&
    s.createdAt === item.createdAt &&
    s.updatedAt === item.updatedAt
  )
}

function ready(owner: string, v: OfficeVersion, check: () => void) {
  check()
  const editor = openEditor(v.id, owner)?.read()
  if (editor && (editor.status !== 'ready' || !same(v, editor.work))) throw stale()
}

async function metadata(owner: string, v: OfficeVersion, check: () => void) {
  ready(owner, v, check)
  const stamp = await studioRevision(v.id, owner).catch(() => undefined)
  ready(owner, v, check)
  if (!same(v, stamp)) throw stale()
}

async function verified(owner: string, v: OfficeVersion, check: () => void) {
  await metadata(owner, v, check)
  ready(owner, v, check)
  const work = await loadWork(v.id, owner).catch(() => undefined)
  ready(owner, v, check)
  if (!work || !same(v, work) || work.content.kind !== v.kind || work.id !== v.id) throw stale()
  const digest = await fingerprint(owner, work)
  ready(owner, v, check)
  if (digest !== v.digest) throw stale()
  await metadata(owner, v, check)
  check()
  return work
}

function inspect(
  owner: string,
  version: OfficeVersion,
  signal: AbortSignal,
  check: () => void,
): Promise<OfficeInspection> {
  const run = async () => {
    const work = await verified(owner, version, check)
    const { inspectExport } = await import('./scan').catch(() => {
      throw Error('本机核查组件不可用，请重试。')
    })
    check()
    const result = await inspectExport(work, version, signal, check)
    // A same-ID replacement or an edit made during export invalidates even
    // a successful earlier check. Do not save a draft in order to inspect it.
    await verified(owner, version, check)
    return result
  }
  return queueExport(run)
}

/** Instantiate inside the current tool run. Only the trusted create_work
 * success path may register a Work. The assistant cannot supply a Work,
 * a local id, a file path, or a version object to this interface. */
export function createOfficeChecks(owner: string): OfficeChecks {
  const generation = epoch
  const tickets = new Map<string, Ticket>()
  let bound: string | undefined
  let closed = false
  async function resolve(runId: string, key: string, signal: AbortSignal) {
    const entry = tickets.get(key)
    const check = guard(
      owner,
      generation,
      signal,
      () => !closed && bound === runId && !!entry && tickets.get(key) === entry,
    )
    check()
    if (!entry) throw invalid()
    const digest = await entry.digest
    check()
    if (!digest) throw Error('本机未能确认创建时的版本，未读取作品。')
    return { version: versionOf({ ...entry.stamp, digest }), check }
  }
  return {
    register(runId, work) {
      if (!runId || closed || !current(owner, generation) || (bound !== undefined && bound !== runId))
        return
      const stamp = snapshot(work)
      if (!stamp) return
      for (const [key, ticket] of tickets)
        if (ticket.stamp.id === work.id) return same(stamp, ticket.stamp) ? key : undefined
      bound = runId
      const key = 'F' + (tickets.size + 1)
      tickets.set(key, { stamp, digest: fingerprint(owner, work) })
      return key
    },
    async version(runId, key, signal) {
      const { version, check } = await resolve(runId, key, signal)
      await metadata(owner, version, check)
      check()
      return version
    },
    async inspect(runId, key, signal) {
      const { version, check } = await resolve(runId, key, signal)
      return inspect(owner, version, signal, check)
    },
    clear() {
      closed = true
      tickets.clear()
    },
  }
}

/** Local report UI only. Do not expose either revisit API to model arguments. */
export async function recheckOffice(
  owner: string,
  version: OfficeVersion,
  signal: AbortSignal,
): Promise<OfficeInspection> {
  const check = guard(owner, epoch, signal, () => true)
  check()
  return inspect(owner, versionOf(version), signal, check)
}
export async function checkOfficeLocation(
  owner: string,
  version: OfficeVersion,
  locator?: OfficeLocator,
  signal: AbortSignal = new AbortController().signal,
): Promise<{ kind: OfficeKind; itemId: string; locator?: OfficeLocator }> {
  const v = versionOf(version)
  const place = locator && {
    sheet: locator.sheet,
    row: locator.row,
    column: locator.column,
    slide: locator.slide,
    offset: locator.offset,
    length: locator.length,
  }
  const check = guard(owner, epoch, signal, () => true)
  const work = await verified(owner, v, check)
  return { kind: v.kind, itemId: v.id, locator: place ? checkedPlace(work, place) : undefined }
}
