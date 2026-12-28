import type { Note } from '../core/types'
import type { StudioSummary } from '../studio/contract'
import type { Work } from '../studio/model'
import { listStudioItems, loadWork } from '../studio/library'
import type { IndexedSource } from './storage'

export type SourceStatus = 'ready' | 'changed' | 'missing'
export type CurrentIndex = IndexedSource & { status: SourceStatus }

export function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('已停止', 'AbortError')
}
export async function pause(signal?: AbortSignal) {
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  check(signal)
}

async function fingerprint(value: unknown): Promise<string> {
  const text = new TextEncoder().encode(JSON.stringify(value))
  const digest = await crypto.subtle.digest('SHA-256', text)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function noteStamp(note: Note) {
  return fingerprint([note.title, note.content, note.project, note.source])
}

// Moving a cursor, changing a theme or rehearsing a slide does not change any cited text.
// The Studio attachment of a PDF is immutable for its lifetime.
export function workStamp(work: Work) {
  const c = work.content
  const content = () => {
    switch (c.kind) {
      case 'document':
        return [c.text, c.references, c.citationStyle]
      case 'sheet':
        return c.sheets.map((s) =>
          s.percentFormats ? [s.name, s.rows, s.percentFormats] : [s.name, s.rows],
        )
      case 'slides':
        return c.slides.map((s) => [s.title, s.body, s.notes])
      case 'pdf':
        return [c.filename, c.notes, c.ocr, c.marks?.map((m) => [m.page, m.quote, m.comment])]
      case 'research':
        return [c.style, c.sources]
    }
  }
  return fingerprint([work.createdAt, work.kind, work.title, content()])
}

async function status(
  index: IndexedSource,
  note?: Note,
  work?: StudioSummary & { revision?: number },
  scope?: string,
): Promise<SourceStatus> {
  const { source } = index
  if (source.kind === 'note') {
    if (!note) return 'missing'
    return (await noteStamp(note)) === index.fingerprint ? 'ready' : 'changed'
  }
  if (!work) return 'missing'
  if (work.title !== source.title || work.kind !== source.kind) return 'changed'
  if (work.updatedAt === source.updated && work.revision === index.workRevision) return 'ready'
  try {
    return (await workStamp(await loadWork(work.id, scope))) === index.fingerprint ? 'ready' : 'changed'
  } catch {
    return 'missing'
  }
}

export async function availability(
  scope: string,
  indexes: readonly IndexedSource[],
  notes: readonly Note[],
  signal?: AbortSignal,
  summaries?: readonly StudioSummary[],
): Promise<CurrentIndex[]> {
  check(signal)
  const selectedNotes = new Map(notes.map((n) => [n.id, n]))
  const works =
    summaries ?? (indexes.some((i) => i.source.kind !== 'note') ? await listStudioItems(scope) : [])
  const live = new Map(works.map((work) => [work.id, work]))
  const result: CurrentIndex[] = []
  for (let i = 0; i < indexes.length; i += 4) {
    check(signal)
    const ready = await Promise.all(
      indexes.slice(i, i + 4).map(async (index) => {
        const id = index.source.originId
        return { ...index, status: await status(index, selectedNotes.get(id), live.get(id), scope) }
      }),
    )
    result.push(...ready)
  }
  check(signal)
  return result
}
