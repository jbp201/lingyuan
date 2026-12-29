import { unzipSync } from 'fflate'
import { createBoard, listBoards } from '../board/library'
import { importText, parseBoard } from '../board/parse'
import type { Note } from '../core/types'
import { decodeText, fileContent } from '../studio/ingest'
import { createWork, listStudioItems, loadWork, saveWork } from '../studio/library'
import type { ReadingLink } from '../studio/model'
import type { Targets } from '../studio/reading/portable'
import { studyStore } from '../studio/reading/archive'
import type { Archive, Incoming, Job, Receipt, ReceiptLine, TransferProps } from './contracts'
import { entryBytes, verifyEntry } from './archive'
import { check, decode, errText, labels, progress } from './shared'

type Context = Pick<TransferProps, 'scope' | 'notes' | 'projects' | 'restoreNotes'>
type PdfMap = Targets['pdfs']

function renamed(title: string, names: Set<string>, limit = 500) {
  const clean = (title.trim() || '未命名').slice(0, limit)
  let next = clean
  for (let n = 1; names.has(next); n++) {
    const suffix = ' · 副本' + (n > 1 ? ' ' + n : '')
    next = clean.slice(0, limit - suffix.length) + suffix
  }
  names.add(next)
  return next
}

function readNote(bytes: Uint8Array, item: Incoming): Note {
  const now = Date.now()
  if (item.ext === 'md') {
    const text = decodeText(bytes)
    return {
      id: crypto.randomUUID(),
      title: item.title,
      tags: [],
      content: text.replace(/^# [^\n]*\r?\n\r?\n/, ''),
      created: now,
      updated: now,
    }
  }
  const payload = JSON.parse(decode(bytes))
  const note = payload?.note
  if (
    payload?.format !== 'lingyuan.note' ||
    payload.version !== 1 ||
    !note ||
    typeof note.title !== 'string' ||
    typeof note.content !== 'string' ||
    !Array.isArray(note.tags) ||
    !note.tags.every((v: unknown) => typeof v === 'string') ||
    (item.originId && item.originId !== note.id)
  )
    throw new Error('笔记结构不受支持。')
  const timestamp = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(new Date(value).getTime()) ? value : now
  return {
    id: crypto.randomUUID(),
    title: note.title,
    content: note.content,
    tags: note.tags,
    project: typeof note.project === 'string' ? note.project : undefined,
    source: typeof note.source === 'string' ? note.source : undefined,
    created: timestamp(note.created),
    updated: timestamp(note.updated),
  }
}

// Only point readings at PDF objects explicitly restored in this operation, never a coincidental local ID.
async function relink(scope: string, id: string, pdfs: PdfMap) {
  const work = await loadWork(id, scope)
  const content = work.content
  const sources =
    content.kind === 'research' ? content.sources : content.kind === 'document' ? content.references : []
  let missing = 0,
    linked = 0,
    changed = false
  for (const source of sources) {
    if (!source.readings?.length) continue
    const links: ReadingLink[] = []
    for (const link of source.readings) {
      const target = pdfs.get(link.documentId)
      if (!target) {
        changed = true
        missing++
        continue
      }
      links.push({ ...link, documentId: target.id, title: target.title })
      if (target.id !== link.documentId || target.title !== link.title) changed = true
      linked++
    }
    source.readings = links
  }
  if (changed) await saveWork({ ...work, revision: work.revision + 1 }, work.revision, scope)
  return { linked, missing }
}

type RestoreState = {
  scope: string
  pdfs: PdfMap
  catalogues: Targets['catalogues']
  boardNames: Set<string>
  studioNames: Set<string>
  warnings: string[]
}

async function addMaterial(
  bundle: Archive,
  item: Incoming,
  state: RestoreState,
  job: Job,
): Promise<ReceiptLine> {
  const { scope, pdfs, studioNames, boardNames, warnings } = state
  const { kind, title, ext, originId } = item
  const bytes = entryBytes(bundle, item)
  if (kind === 'note') throw new Error('笔记需要单独保存。')
  if (kind === 'reading') {
    if (ext !== 'lyreading') throw new Error('无法恢复这份研读工作集。')
    const { decodeStudy, remapStudy } = await import('../studio/reading/portable')
    const restored = remapStudy(decodeStudy(bytes, originId), state)
    check(job)
    const copy = await studyStore(scope).restore(restored.study, job.signal)
    const partial = restored.study.files.filter((f) => f.record && !f.record.library).length
    if (partial) warnings.push(`「${copy.title}」有 ${partial} 条题录仅保留书目快照，请重新选择题录来源。`)
    if (restored.missing)
      warnings.push(
        `「${copy.title}」缺少 ${restored.missing} 份原件。${restored.mismatch ? restored.mismatch + ' 份内容校验值不同。' : ''}工作集记录已保留，请使用「找回原件」。`,
      )
    return {
      kind,
      title: copy.title,
      id: copy.id,
      ok: true,
      message: `已恢复 ${restored.study.clips.length} 条笔记，重连 ${restored.linked} 份 PDF、${restored.bound} 处题录来源。请重新核对原句和题录。`,
    }
  }
  if (kind === 'board') {
    const data =
      ext === 'md' ? importText(decode(bytes), title, 'mind') : parseBoard(JSON.parse(decode(bytes)), true)
    const next = renamed(data.title, boardNames, 120)
    const created = await createBoard(scope, { ...data, title: next })
    return {
      kind,
      title: next,
      ok: true,
      id: created.id,
      message:
        ext === 'md'
          ? '已按白板大纲重建，位置和样式需核对。'
          : next !== data.title
            ? '已创建可编辑副本。'
            : '已恢复可编辑白板。',
    }
  }
  if (ext === 'lywork') {
    const { restoreStudioItem } = await import('../studio/transfer')
    const summary = await restoreStudioItem(bytes, scope)
    studioNames.add(summary.title)
    const statuses = [originId !== summary.id ? '编号已存在，已另存副本。' : '已恢复可编辑作品。']
    if (kind === 'pdf' && originId) {
      // restoreStudioItem already verified this PDF digest against its attachment.
      const meta = unzipSync(bytes, {
        filter: (entry) => entry.name === 'manifest.json' && entry.originalSize <= 4096,
      })
      const stamp = JSON.parse(decode(meta['manifest.json'])).pdf
      pdfs.set(originId, { id: summary.id, title: summary.title, stamp })
    }
    if (kind === 'document' || kind === 'research') {
      if (originId) state.catalogues.set(originId, summary.id)
      try {
        const { linked, missing } = await relink(scope, summary.id, pdfs)
        if (linked) statuses.push('已重连 ' + linked + ' 处 PDF 页码。')
        if (missing) warnings.push(summary.title + ' 有 ' + missing + ' 条未选中原件的阅读链接，已跳过。')
      } catch {
        warnings.push(summary.title + ' 已恢复，但未能更新 PDF 阅读关联。请核对题录。')
      }
    }
    return {
      kind: summary.kind,
      title: summary.title,
      id: summary.id,
      ok: true,
      message: statuses.join(' '),
    }
  }
  const content = await fileContent({ name: item.file.path, bytes })
  if (content.kind !== kind) throw new Error('文件类型与清单不一致。')
  if (content.kind === 'research' && !content.sources.length) throw new Error('文件没有可读取的题录。')
  if (content.kind === 'pdf') content.filename = item.file.path.split(/[\\/]/).at(-1) || content.filename
  const next = renamed(title, studioNames)
  const created = await createWork(next, content, scope, content.kind === 'pdf' ? { bytes } : {})
  const message =
    content.kind === 'research'
      ? content.sources.length + ' 条题录'
      : content.kind === 'sheet'
        ? content.sheets.length + ' 张工作表'
        : content.kind === 'slides'
          ? content.slides.length + ' 页演示'
          : labels[content.kind]
  return {
    kind,
    title: next,
    id: created.id,
    ok: true,
    message: ext.toUpperCase() + ' · ' + message + (next !== title ? ' · 已另存副本' : ''),
  }
}

function fail(item: Incoming, error: unknown): ReceiptLine {
  return { kind: item.kind, title: item.title, ok: false, message: errText(error) }
}

export async function restoreSelected(
  api: Context,
  bundle: Archive,
  chosen: readonly string[],
  targetProject: string | undefined,
  job: Job = {},
): Promise<Receipt> {
  const keys = new Set(chosen)
  const items = bundle.entries.filter((item) => keys.has(item.key))
  if (!items.length) throw new Error('请先选择需要恢复的内容。')
  if (targetProject && !api.projects?.some((p) => p.id === targetProject))
    throw new Error('目标项目已移除，请重新选择。')
  const { scope } = api
  const lines: ReceiptLine[] = [],
    warnings: string[] = []
  const count = items.length * 2
  const originals = new Set<string>()
  const catalogs = new Set<string>()
  // Verify the entire selected set before creating the first work.
  for (const [i, item] of items.entries()) {
    await progress(job, i, count, '检查文件 · ' + item.title)
    await verifyEntry(bundle, item)
    if (item.kind === 'pdf' && item.originId) {
      if (originals.has(item.originId)) throw new Error('包含多个相同编号的 PDF，请每次只选一个副本。')
      originals.add(item.originId)
    }
    if ((item.kind === 'research' || item.kind === 'document') && item.originId) {
      if (catalogs.has(item.originId))
        throw new Error('所选题录来源含重复编号，请分开恢复，避免误连工作集。')
      catalogs.add(item.originId)
    }
  }
  const [boards, works] = await Promise.all([listBoards(scope), listStudioItems(scope)])
  const state: RestoreState = {
    scope,
    boardNames: new Set(boards.map((i) => i.title)),
    studioNames: new Set(works.map((i) => i.title)),
    pdfs: new Map(),
    catalogues: new Map(),
    warnings,
  }
  const noteNames = new Set(api.notes.map((n) => n.title))
  const notes: Note[] = [],
    noteItems: Incoming[] = []
  const priority = (item: Incoming) =>
    item.kind === 'pdf' ? 0 : item.kind === 'reading' ? 2 : item.kind === 'note' ? 3 : 1
  let orphanNotes = 0
  items.sort((a, b) => priority(a) - priority(b))
  for (const [i, item] of items.entries()) {
    if (job.signal?.aborted) break
    try {
      await progress(job, items.length + i, count, '恢复 · ' + item.title)
      if (item.kind === 'note') {
        const note = readNote(entryBytes(bundle, item), item)
        note.title = renamed(note.title, noteNames)
        if (targetProject !== undefined) note.project = targetProject || undefined
        else if (note.project && !api.projects?.some((project) => project.id === note.project)) {
          note.project = undefined
          orphanNotes++
        }
        notes.push(note)
        noteItems.push(item)
      } else {
        const result = await addMaterial(bundle, item, state, job)
        lines.push(result)
      }
    } catch (error) {
      if (job.signal?.aborted) break
      lines.push(fail(item, error))
    }
  }
  if (notes.length && !job.signal?.aborted) {
    try {
      check(job)
      await api.restoreNotes(notes, scope)
      for (const note of notes)
        lines.push({
          kind: 'note',
          title: note.title,
          id: note.id,
          ok: true,
          message: '已保存为独立笔记。',
        })
      if (orphanNotes) warnings.push(orphanNotes + ' 份笔记的原项目不在此空间，已作为未关联笔记保存。')
    } catch (error) {
      for (const item of noteItems) lines.push(fail(item, error))
    }
  }
  const cancelled = job.signal?.aborted && lines.length < items.length
  if (cancelled)
    warnings.push('已停止。已写入的项目会保留，另有 ' + (items.length - lines.length) + ' 项未处理。')
  return {
    task: 'restore',
    filename: bundle.name,
    bytes: bundle.bytes.byteLength,
    finished: Date.now(),
    lines,
    warnings,
    cancelled,
  }
}
