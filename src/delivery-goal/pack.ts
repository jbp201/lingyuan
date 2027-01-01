import { data, threadById, useStoreStatus } from '../core/app'
import type { ChatEntry, Thread } from '../core/types'
import { checkOfficeLocation } from '../office/check'
import { assemblePackage } from '../outputshelf/batch/build'
import { packagePlan, startName, type BatchOptions } from '../outputshelf/batch/naming'
import { outputIndex, type Output, type Summary } from '../outputshelf/model'
import { openEditor, studioLabel, studioRevision } from '../studio/library'
import { validGoal } from './model'
import { officeProgress } from './office'

export type Request = { session: ReturnType<typeof useStoreStatus.getState>; entry: ChatEntry }
type Saved = Summary & { revision: number }
export type PackageItem = {
  id: string
  name: string
  original?: string
  changed: boolean
  problem?: string
  saved?: Saved
  row: Output
}

export class StaleReview extends Error {
  constructor() {
    super('本轮作品或交付记录已变化，请重新核对。')
  }
}
const options: BatchOptions = { notes: false, numbered: false, inventory: false }

function confirmed(entry?: ChatEntry) {
  const spec = entry?.aim?.spec
  if (
    !entry ||
    entry.role !== 'assistant' ||
    entry.state !== 'done' ||
    entry.interrupted ||
    entry.origin ||
    entry.sentBy ||
    entry.contextForeign ||
    entry.importedFrom ||
    !spec?.office ||
    !validGoal(spec)
  )
    return
  const progress = officeProgress(spec.office, entry)
  if (!progress.done) return
  return spec.office.map((kind) => {
    const work = progress.results.get(kind)!
    const step = entry.steps!.find(
      (s) =>
        s.name === 'create_work' &&
        s.status === 'success' &&
        s.reference === 'studio:' + work.id &&
        s.args?.kind === kind,
    )!
    const version = entry.exportLinks?.find((link) => link.version?.id === work.id)?.version
    return {
      work: { id: work.id, kind, title: work.title },
      call: step.id,
      start: Math.max(entry.at, step.startedAt, step.decisionAt ?? 0),
      end: step.endedAt,
      issued: version,
    }
  })
}

// Resolve by this message's identity. A thread may also appear in a project
// assistant or local branch, so the currently focused conversation is not proof.
export function capture(request: Request) {
  const { session, entry } = request
  const thread = data().threads.find((t) => !t.origin && t.entries.includes(entry))
  const items = confirmed(entry)
  if (!thread || !items || !session.ready || session !== useStoreStatus.getState()) throw new StaleReview()
  const key = JSON.stringify(items)
  const { id, created, private: local } = thread
  const { id: message, at } = entry
  const current = () => {
    if (session !== useStoreStatus.getState()) return false
    const t = threadById(id)
    if (!t || t.origin || t.created !== created || !!t.private !== !!local) return false
    const row = t.entries.find((m) => m.id === message && m.at === at)
    return JSON.stringify(confirmed(row)) === key
  }
  // Reuse the file shelf's exact filename and format rules, but give it
  // only the approved artifacts, never attachments, file sets or other turns.
  const limited: Thread = {
    id,
    created,
    updated: thread.updated,
    title: '',
    private: local,
    entries: [{ id: message, at, role: 'assistant', text: '', artifacts: items.map((i) => i.work) }],
  }
  return { owner: session.scope, items, current, limited }
}
export type Source = ReturnType<typeof capture>

async function metadata(id: string, owner: string): Promise<Saved | undefined> {
  const [info, title] = await Promise.all([studioRevision(id, owner), studioLabel(id, owner)])
  if (
    !info ||
    typeof title !== 'string' ||
    !info.revision ||
    info.revision < 1 ||
    !Number.isSafeInteger(info.revision) ||
    !Number.isSafeInteger(info.createdAt) ||
    !Number.isSafeInteger(info.updatedAt)
  )
    return
  return {
    id,
    title,
    kind: info.kind,
    revision: info.revision,
    createdAt: info.createdAt,
    updatedAt: info.updatedAt,
  }
}
function clean(owner: string, saved: Saved) {
  const draft = openEditor(saved.id, owner)?.read()
  return (
    !draft ||
    (draft.status === 'ready' &&
      draft.work.revision === saved.revision &&
      draft.work.updatedAt === saved.updatedAt)
  )
}

function check(source: Source, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!source.current()) throw new StaleReview()
}

export async function review(source: Source, signal: AbortSignal): Promise<PackageItem[]> {
  check(source, signal)
  const records = await Promise.all(source.items.map(({ work }) => metadata(work.id, source.owner)))
  check(source, signal)
  const summaries = new Map<string, Saved>()
  const problems = source.items.map<string | undefined>(({ work, start, end, issued }, i) => {
    const saved = records[i]
    if (!saved) return '找不到已保存的作品，未加入'
    if (
      saved.kind !== work.kind ||
      !Number.isSafeInteger(start) ||
      !end ||
      !Number.isSafeInteger(end) ||
      saved.createdAt < start ||
      saved.createdAt > end ||
      (issued && (saved.createdAt !== issued.createdAt || saved.kind !== issued.kind)) ||
      (saved.revision === 1 && saved.title !== work.title)
    )
      return '无法确认是原作品，未加入'
    summaries.set(work.id, saved)
    if (!clean(source.owner, saved)) return '有未保存的修改，请先回到编辑器核对'
  })
  // When the Office check has a first-version fingerprint, reject even a
  // same-ID, same-title replacement. Verify sequentially to bound memory.
  for (const [i, { issued }] of source.items.entries()) {
    if (!issued || problems[i] || records[i]?.revision !== 1) continue
    try {
      await checkOfficeLocation(source.owner, issued, undefined, signal)
    } catch {
      problems[i] = '本机内容与生成时不符，未加入'
    }
    check(source, signal)
  }
  const rows = outputIndex([], summaries)([source.limited])
  return source.items.map(({ work }, i) => {
    const row = rows.find((v) => v.type === 'work' && v.work.id === work.id)
    if (!row || row.type !== 'work' || row.work.kind !== work.kind) throw new StaleReview()
    const saved = summaries.get(work.id)
    return {
      id: work.id,
      name: problems[i] ? row.name : packagePlan([{ row, name: startName(row) }], options)[0].name,
      original: saved && saved.title !== work.title ? work.title : undefined,
      row,
      saved,
      problem: problems[i],
      changed: !!saved && (saved.revision !== 1 || saved.updatedAt !== saved.createdAt),
    }
  })
}

function matches(a: Saved, b: Saved | undefined) {
  return (
    !!b &&
    a.kind === b.kind &&
    a.id === b.id &&
    a.title === b.title &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt &&
    a.revision === b.revision
  )
}

export async function build(
  source: Source,
  items: PackageItem[],
  chosen: ReadonlySet<string>,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const selected = items.filter((entry) => chosen.has(entry.id))
  const guard = () => {
    check(source, signal)
    if (
      !selected.length ||
      selected.length !== chosen.size ||
      selected.some(
        ({ row, problem, saved, id }) =>
          problem ||
          !saved ||
          row.type !== 'work' ||
          row.work.id !== id ||
          row.work.kind !== saved.kind ||
          !source.items.some(({ work }) => work.id === id && work.kind === saved.kind) ||
          !clean(source.owner, saved),
      )
    )
      throw new StaleReview()
  }
  const verify = async () => {
    guard()
    const records = await Promise.all(selected.map((r) => metadata(r.id, source.owner)))
    guard()
    if (selected.some((r, i) => !matches(r.saved!, records[i]))) throw new StaleReview()
  }
  await verify()
  const plan = packagePlan(
    selected.map(({ row }) => ({ row, name: startName(row) })),
    options,
  )
  const result = await assemblePackage(source.owner, plan, options, signal, (n, label) => {
    // assemblePackage normally flushes pending edits. Check synchronously
    // before every member so this shortcut never commits a dirty editor.
    guard()
    progress(n + ' / ' + selected.length + '　' + label)
  })
  await verify()
  if (
    result.items.length !== plan.length ||
    plan.some((p, i) => p.name !== result.items[i].path || p.name !== selected[i].name)
  )
    throw new StaleReview()
  return result.bytes
}
