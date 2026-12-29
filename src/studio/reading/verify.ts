import { flushStudioItem, listStudioItems, loadWork } from '../library'
import type { Source } from '../model'
import { findDoi } from '../research/citations'
import { excerptMatches, textOf } from './capture'
import { check, readDocument, readPage, stampOf, type Reader } from './documents'
import type { Clip, Material, Study } from './model'

/** Citation snapshots exclude private annotations, uncited readings, tags and abstracts. */
export function publicSource(item: Source): Source {
  const {
    key,
    type,
    title,
    authors,
    year,
    publication,
    publisher,
    place,
    volume,
    issue,
    pages,
    doi,
    url,
    flag,
    provenance,
  } = item
  return {
    key,
    type,
    title,
    authors: [...authors],
    year,
    publication,
    publisher,
    place,
    volume,
    issue,
    pages,
    doi,
    url,
    flag,
    provenance,
  }
}
export function signature(item: Source) {
  const { key, provenance, ...fields } = publicSource(item)
  return JSON.stringify(fields)
}
export async function recordsFrom(id: string, scope: string, signal: AbortSignal) {
  check(signal)
  await flushStudioItem(id, scope)
  check(signal)
  const { content } = await loadWork(id, scope)
  check(signal)
  if (content.kind === 'research') return content.sources
  if (content.kind === 'document') return content.references
  throw new Error('请选择文献库或含题录的文稿。')
}
export interface Proof {
  detached?: boolean
  /** True only for a checked quote that still matches both the original PDF and page text. */
  verified: boolean
  cite: boolean
  quoteStatus: string
  recordStatus: string
  title: string
}
export type Audit = Map<string, Proof>

function checkConflicts(sources: Material[]) {
  const known = new Map<string, string>(),
    conflicts = new Set<string>()
  for (const file of sources) {
    const source = file.record?.source
    if (!source) continue
    const doi = findDoi(source.doi || '').toLowerCase()
    if (!doi) continue
    if (known.has(doi) && known.get(doi) !== signature(source)) conflicts.add(doi)
    known.set(doi, signature(source))
  }
  return conflicts
}

async function referenceStates(files: Material[], scope: string, signal: AbortSignal) {
  const states = new Map<string, string>()
  const conflicts = checkConflicts(files)
  const byLibrary = new Map<string, Material[]>()
  for (const file of files) {
    const link = file.record
    if (!link) continue
    if (!link.library) {
      states.set(file.id, '仅有题录快照，请在本机重新关联')
      continue
    }
    if (!byLibrary.has(link.library)) byLibrary.set(link.library, [])
    byLibrary.get(link.library)!.push(file)
  }
  for (const [library, materials] of byLibrary) {
    let records: Source[] = []
    try {
      records = await recordsFrom(library, scope, signal)
    } catch {
      check(signal)
    }
    const lookup = new Map(records.map((s) => [s.key, s]))
    for (const file of materials) {
      const link = file.record!
      const current = lookup.get(link.key)
      const issue = !current
        ? '原题录已移除或无法读取'
        : current.flag === 'withdrawn'
          ? '题录标有撤稿信息'
          : !link.confirmed || !current.title.trim()
            ? '尚未核对题录'
            : signature(current) !== signature(link.source)
              ? '原题录已变化，请重新关联'
              : conflicts.has(findDoi(current.doi || '').toLowerCase())
                ? '相同 DOI 的题录信息不一致'
                : ''
      states.set(file.id, issue)
    }
  }
  return states
}

function unknown(clip: Clip, message: string): Proof {
  return {
    detached: true,
    verified: false,
    cite: false,
    quoteStatus: message,
    recordStatus: '无法回查',
    title: clip.title,
  }
}

async function verifyFile(
  file: Material,
  reader: Reader,
  entries: Clip[],
  recordProblem: string,
  results: Audit,
  signal: AbortSignal,
  onPage: (number: number) => void,
) {
  const record = file.record
  const issue = record && record.stamp !== reader.stamp ? '文件与绑定题录时不一致' : recordProblem
  const recordStatus =
    issue || (record?.source.flag === 'correction' ? '题录一致 · 有更正标记' : '题录一致')
  const byPage = new Map<number, Clip[]>()
  for (const item of entries) {
    if (!byPage.has(item.page)) byPage.set(item.page, [])
    byPage.get(item.page)!.push(item)
  }
  for (const [n, pageItems] of byPage) {
    check(signal)
    onPage(n)
    const needsText = pageItems.some((c) => c.stamp === reader.stamp && c.quote)
    const page = needsText ? await readPage(reader, n, signal).catch(() => undefined) : undefined
    check(signal)
    const originalStamp = page?.original ? await stampOf(page.original) : ''
    const ocrStamp = page?.ocr ? await stampOf(page.ocr) : ''
    for (const item of pageItems) {
      const { quote } = item
      const label = quote?.layer === 'ocr' ? 'OCR 文字' : 'PDF 文字'
      const problem =
        item.stamp !== reader.stamp
          ? 'PDF 文件已变化'
          : n < 1 || n > reader.pdf.numPages
            ? '原件页码无效'
            : !quote
              ? item.unplaced
                ? '旧摘录未定位'
                : '仅个人记录'
              : !page || !textOf(page, quote.layer)
                ? label + '不可用'
                : (quote.layer === 'pdf' ? originalStamp : ocrStamp) !== quote.pageStamp ||
                    !excerptMatches(page, quote)
                  ? label + '或位置已变化'
                  : !quote.checked
                    ? '已定位，待人工核对'
                    : ''
      results.set(item.id, {
        detached: item.stamp !== reader.stamp,
        verified: !problem,
        cite: !problem && !issue,
        quoteStatus: problem || label + '一致，已人工核对',
        recordStatus,
        title: item.stamp === reader.stamp ? reader.title : item.title,
      })
    }
  }
}

/** Catch a change to a paper that was checked near the start of a long, multi-file pass.
 * The normal Studio summary holds an optional revision on newer local records. */
async function clockFor(scope: string, ids: Set<string>, signal: AbortSignal) {
  check(signal)
  const current = await listStudioItems(scope)
  check(signal)
  const versions = current
    .filter((entry) => ids.has(entry.id))
    .map((entry) => [
      entry.id,
      entry.createdAt,
      entry.updatedAt,
      'revision' in entry ? entry.revision : undefined,
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  return JSON.stringify(versions)
}

/** Always reopen one file at a time. Neither the viewport cache nor a prior "checked"
 * badge is sufficient evidence for a new output. */
export async function audit(
  study: Study,
  entries: Clip[],
  scope: string,
  signal: AbortSignal,
  step: (label: string) => void,
): Promise<Audit> {
  const grouped = new Map<string, Clip[]>()
  for (const entry of entries) {
    if (!grouped.has(entry.file)) grouped.set(entry.file, [])
    grouped.get(entry.file)!.push(entry)
  }
  const files = study.files.filter((f) => !f.missing && grouped.has(f.id))
  step('核对原始题录')
  const ids = new Set(files.flatMap((f) => (f.record?.library ? [f.id, f.record.library] : [f.id])))
  for (const id of ids) {
    check(signal)
    await flushStudioItem(id, scope)
  }
  const before = await clockFor(scope, ids, signal)
  const states = await referenceStates(files, scope, signal)
  const results: Audit = new Map()
  for (const [id, items] of grouped) {
    if (!files.some((f) => f.id === id))
      for (const item of items)
        results.set(
          item.id,
          unknown(
            item,
            study.files.some((f) => f.id === id && f.missing) ? '迁入后缺少原件' : '原件已移出工作集',
          ),
        )
  }
  for (const [i, file] of files.entries()) {
    check(signal)
    const label = `回查 ${i + 1}/${files.length} · `
    step(label + file.title)
    const entries = grouped.get(file.id)!
    let reader: Reader | undefined
    try {
      reader = await readDocument(scope, file.id, signal)
      await verifyFile(file, reader, entries, states.get(file.id) ?? '未关联题录', results, signal, (n) =>
        step(label + '第 ' + n + ' 页'),
      )
    } catch {
      check(signal)
      for (const item of entries) results.set(item.id, unknown(item, '原件已移除或无法读取'))
    } finally {
      await reader?.close()
    }
  }
  check(signal)
  if (before !== (await clockFor(scope, ids, signal)))
    throw new Error('回查期间原件或题录有变化，请重新回查。')
  return results
}

export function sameAudit(a: Audit, b: Audit) {
  if (a.size !== b.size) return false
  for (const [id, entry] of a) if (JSON.stringify(entry) !== JSON.stringify(b.get(id))) return false
  return true
}
