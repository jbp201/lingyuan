import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Draft } from './session'
import type { StudioRequest, StudioSummary } from './contract'
import { requestContent } from './ingest'
import {
  defaultNames,
  summaryOf,
  titleFromText,
  uid,
  type Source,
  type StudioContent,
  type Work,
} from './model'
import { compileCitations, reference } from './research/citations'
import { delimited } from './sheets/delimited'
import { notebookText } from './pdf/notebook'
import { outlineText } from './slides/outline'

type Key = [string, string]
interface Library extends DBSchema {
  summaries: { key: Key; value: StudioSummary & { revision?: number } }
  works: { key: Key; value: Work }
  files: { key: Key; value: Uint8Array }
}

export const defaultScope = 'device'
export const changeEvent = 'lingyuan:studio-changed'
let database: Promise<IDBPDatabase<Library>> | undefined

const editors = new Map<string, Draft>()
export function registerSave(scope: string, id: string, draft: Draft) {
  const key = JSON.stringify([scope, id])
  editors.set(key, draft)
  return () => {
    if (editors.get(key) === draft) editors.delete(key)
  }
}

export function openEditor(id: string, scope = defaultScope) {
  return editors.get(JSON.stringify([scope, id]))
}
export async function flushStudioItem(id: string, scope = defaultScope) {
  await openEditor(id, scope)?.flush()
}

function db() {
  if (!database) {
    database = openDB<Library>('lingyuan.studio', 1, {
      upgrade(store) {
        store.createObjectStore('summaries')
        store.createObjectStore('works')
        store.createObjectStore('files')
      },
      terminated() {
        database = undefined
      },
    }).catch((error) => {
      database = undefined
      throw error
    })
  }
  return database
}

function broadcast(scope: string, id: string) {
  if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent(changeEvent, { detail: { scope, id } }))
}

export function previewOf(content: StudioContent): string {
  switch (content.kind) {
    case 'document':
      return content.text
        .slice(0, 320)
        .replace(/[#*`|>_\n]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120)
    case 'sheet':
      return (
        content.sheets.length +
        ' 张工作表 · ' +
        content.sheets.reduce((n, s) => n + s.rows.length, 0) +
        ' 行'
      )
    case 'slides':
      return content.slides.length + ' 页 · ' + content.slides[0].title.slice(0, 70)
    case 'research':
      return content.sources.length + ' 篇 · ' + (content.sources[0]?.title.slice(0, 70) || '等待添加文献')
    case 'pdf':
      return (
        '读至第 ' +
        content.page +
        ' 页 · ' +
        Object.values(content.notes).filter(Boolean).length +
        ' 页笔记 · ' +
        (content.marks?.length ?? 0) +
        ' 处批注'
      )
  }
}

export async function listStudioItems(scope = defaultScope): Promise<StudioSummary[]> {
  const items = await (await db()).getAll('summaries', IDBKeyRange.bound([scope], [scope, []]))
  return items.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function studioLabel(id: string, scope = defaultScope) {
  return (await (await db()).get('summaries', [scope, id]))?.title
}

/** Look up one local version without loading the work or enumerating the shelf. */
export async function studioRevision(id: string, scope: string) {
  const item = await (await db()).get('summaries', [scope, id])
  if (!item) return
  const { kind, revision, createdAt, updatedAt } = item
  return { kind, revision, createdAt, updatedAt }
}

export async function loadWork(id: string, scope = defaultScope): Promise<Work> {
  const value = await (await db()).get('works', [scope, id])
  if (!value) throw new Error('没有找到这份作品，请确认当前账号或重新导入。')
  return value
}

export async function loadAttachment(id: string, scope = defaultScope): Promise<Uint8Array> {
  const bytes = await (await db()).get('files', [scope, id])
  if (!bytes) throw new Error('未找到原始 PDF 文件，请重新导入。')
  return bytes
}

/** Parse all lesson inputs before publishing a single editable project batch. */
export async function createLessonFiles(files: { title: string; content: StudioContent }[], owner: string) {
  const now = Date.now()
  const works = files.map<Work>(({ title, content }, index) => ({
    id: uid(),
    kind: content.kind,
    title,
    revision: 1,
    createdAt: now,
    updatedAt: now - index,
    content,
    preview: previewOf(content),
  }))
  const tx = (await db()).transaction(['works', 'summaries'], 'readwrite')
  const operations: Promise<unknown>[] = [tx.done]
  for (const work of works) {
    const key: Key = [owner, work.id]
    operations.push(
      tx.objectStore('works').add(work, key),
      tx.objectStore('summaries').add({ ...summaryOf(work), revision: work.revision }, key),
    )
  }
  await Promise.all(operations)
  for (const work of works) broadcast(owner, work.id)
  return works.map(summaryOf)
}

export async function createWork(
  title: string,
  content: StudioContent,
  scope = defaultScope,
  options: {
    id?: string
    bytes?: Uint8Array
    duplicateOnConflict?: boolean
    createdAt?: number
    updatedAt?: number
  } = {},
): Promise<Work> {
  const now = Date.now()
  const work: Work = {
    id: options.id || uid(),
    title: title.trim() || defaultNames[content.kind],
    revision: 1,
    kind: content.kind,
    createdAt: options.createdAt ?? now,
    updatedAt: options.updatedAt ?? now,
    content,
    preview: previewOf(content),
  }
  let key: Key = [scope, work.id]
  const tx = (await db()).transaction(['works', 'summaries', 'files'], 'readwrite')
  const existing = await tx.objectStore('works').get(key)
  if (existing && !options.duplicateOnConflict) {
    await tx.done
    return existing
  }
  if (existing) {
    work.id = uid()
    work.title += ' · 副本'
    work.createdAt = now
    work.updatedAt = now
    key = [scope, work.id]
  }
  await Promise.all([
    tx.objectStore('works').add(work, key),
    tx.objectStore('summaries').add({ ...summaryOf(work), revision: work.revision }, key),
    options.bytes && tx.objectStore('files').add(options.bytes, key),
    tx.done,
  ])
  broadcast(scope, work.id)
  return work
}

export async function createStudioItem(
  request: StudioRequest,
  scope = defaultScope,
): Promise<StudioSummary> {
  if (request.itemId) return summaryOf(await loadWork(request.itemId, scope))
  if (request.file && /\.lywork$/i.test(request.file.name)) {
    return (await import('./transfer')).restoreStudioItem(request.file.bytes, scope)
  }
  if (request.id) {
    const existing = await (await db()).get('summaries', [scope, request.id])
    if (existing) return existing
  }
  const content = await requestContent(request)
  const inferred =
    request.file?.name.replace(/\.[^.]+$/, '') ??
    (content.kind === 'document'
      ? titleFromText(content.text)
      : content.kind === 'slides'
        ? content.slides[0].title
        : '')
  const work = await createWork(request.title?.trim() || inferred, content, scope, {
    id: request.id,
    bytes: content.kind === 'pdf' ? request.file?.bytes : undefined,
  })
  return summaryOf(work)
}

export async function saveWork(work: Work, previous: number, scope = defaultScope): Promise<void> {
  const tx = (await db()).transaction(['works', 'summaries'], 'readwrite')
  const key: Key = [scope, work.id]
  const before = await tx.objectStore('summaries').get(key)
  if (!before) throw new Error('文件已删除。当前内容仍可导出。')
  // Newer summary rows already carry the revision. No need to read every embedded image
  // a second time while saving text or moving a cursor in a large PDF notebook.
  const revision = before.revision ?? (await tx.objectStore('works').get(key))?.revision
  if (revision !== previous) throw new Error('这份作品在另一处已更新，请先导出当前版本再重新打开。')
  await Promise.all([
    tx.objectStore('works').put(work, key),
    tx.objectStore('summaries').put({ ...summaryOf(work), revision: work.revision }, key),
    tx.done,
  ])
  broadcast(scope, work.id)
}

export async function removeWork(id: string, scope = defaultScope): Promise<void> {
  if (typeof window !== 'undefined' && scope !== defaultScope) {
    const { forget } = await import('../exchange/records')
    await forget(scope, id)
  }
  const tx = (await db()).transaction(['works', 'summaries', 'files'], 'readwrite')
  const key: Key = [scope, id]
  await Promise.all([
    tx.objectStore('works').delete(key),
    tx.objectStore('summaries').delete(key),
    tx.objectStore('files').delete(key),
    tx.done,
  ])
  broadcast(scope, id)
}

export async function copyWork(work: Work, scope = defaultScope): Promise<Work> {
  return createWork(work.title + ' · 副本', work.content, scope, {
    bytes: work.kind === 'pdf' ? await loadAttachment(work.id, scope) : undefined,
  })
}

export async function citationLibrary(scope: string): Promise<Source[]> {
  const entries = (await listStudioItems(scope)).filter((entry) => entry.kind === 'research')
  const all = await Promise.all(entries.map((entry) => loadWork(entry.id, scope)))
  return all.flatMap((item) => (item.content.kind === 'research' ? item.content.sources : []))
}

export function contentText(content: StudioContent): string {
  switch (content.kind) {
    case 'document':
      return compileCitations(content.text, content.references, content.citationStyle).markdown
    case 'sheet':
      return content.sheets.map((s) => '# ' + s.name + '\n' + delimited(s.rows, '\t')).join('\n\n')
    case 'slides':
      return outlineText(content)
    case 'research':
      return content.sources
        .map((s, i) => [reference(s, content.style, i + 1), s.abstract, s.notes].filter(Boolean).join('\n'))
        .join('\n\n')
    case 'pdf':
      return notebookText(content)
  }
}

export async function readStudioText(
  itemId: string,
  scope = defaultScope,
  maxChars = 100000,
): Promise<string> {
  await flushStudioItem(itemId, scope)
  const { content } = await loadWork(itemId, scope)
  const limit = Math.max(0, Math.floor(maxChars))
  const text = contentText(content).slice(0, limit)
  if (content.kind !== 'pdf' || text.length >= limit) return text
  const bytes = await loadAttachment(itemId, scope)
  const { pdfText } = await import('./pdf/pdf')
  const extracted = await pdfText(bytes, limit - text.length, content.ocr)
  return [text, extracted].filter(Boolean).join('\n\n').slice(0, limit)
}
