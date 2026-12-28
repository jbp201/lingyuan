import type { Note } from '../../core/types'
import { flushStudioItem, loadAttachment, loadWork } from '../../studio/library'
import type { Source } from '../../studio/model'
import { availability, check } from '../freshness'
import { chosenSources, readParts } from '../storage'
import { haveClaim, type Field, type Review, type Study, type Support } from './model'

export interface PageText {
  title: string
  page: number
  total: number
  text: string
  ocr: boolean
  stamp: string
}
export interface RecordState {
  current: boolean
  text: string
  latest?: Source
}
export interface Proof {
  available: boolean
  verified: boolean
  primary: boolean
  text: string
}
export interface Verification {
  time: number
  records: Map<string, RecordState>
  proofs: Map<string, Proof>
  verified: number
  stale: number
}
export interface Task {
  scope: string
  notes?: readonly Note[]
  signal?: AbortSignal
  progress?: (message: string) => void
}

function referenceStamp(item: Source) {
  return JSON.stringify([
    item.type,
    item.title,
    item.authors,
    item.year,
    item.publication,
    item.publisher,
    item.place,
    item.volume,
    item.issue,
    item.pages,
    item.doi,
    item.url,
    item.abstract,
    item.flag,
  ])
}
async function sourceStates(task: Task, rows: readonly Study[]) {
  const result = new Map<string, RecordState>(),
    groups = new Map<string, Study[]>()
  for (const row of rows) {
    if (row.source && !row.origin) result.set(row.id, { current: true, text: '导入的题录快照' })
    if (row.origin) {
      const key = row.origin.workId
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(row)
    }
    if (row.material) result.set(row.id, { current: true, text: '本机资料，不生成学术题录' })
  }
  for (const [workId, studies] of groups) {
    check(task.signal)
    try {
      await flushStudioItem(workId, task.scope)
      const work = await loadWork(workId, task.scope)
      const c = work.content
      const records = c.kind === 'research' ? c.sources : c.kind === 'document' ? c.references : []
      const index = new Map(records.map((record) => [record.key, record]))
      for (const row of studies) {
        const latest = index.get(row.origin!.key)
        const current = !!(latest && row.source && referenceStamp(latest) === referenceStamp(row.source))
        result.set(row.id, {
          current,
          latest,
          text: current
            ? '原题录与快照一致'
            : latest
              ? '原题录字段已修改，请比较后刷新。'
              : '未找到原题录。',
        })
      }
    } catch {
      for (const row of studies) result.set(row.id, { current: false, text: '原文献库或文稿已移除。' })
    }
  }
  return result
}

export async function readPages(task: Task, id: string, pages: number[]) {
  const { scope, signal } = task
  check(signal)
  await flushStudioItem(id, scope)
  const { content, title } = await loadWork(id, scope)
  if (content.kind !== 'pdf') throw new Error('找不到对应的 PDF 原件。')
  const { openPdf, pageText } = await import('../../studio/pdf/pdf')
  const bytes = await loadAttachment(id, scope)
  const buffer =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : Uint8Array.from(bytes)
  const hash = await crypto.subtle.digest('SHA-256', buffer)
  const stamp = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  const job = openPdf(bytes)
  const output = new Map<number, PageText>()
  try {
    const doc = await job.promise
    for (const page of new Set(pages)) {
      check(signal)
      if (!Number.isInteger(page) || page < 1 || page > doc.numPages)
        throw new Error('页码不在范围内，这份 PDF 共 ' + doc.numPages + ' 页。')
      const original = await pageText(doc, page).catch(() => '')
      const text = original || content.ocr?.[page] || ''
      output.set(page, { page, total: doc.numPages, title, text, ocr: !original && !!text, stamp })
      const obj = await doc.getPage(page).catch(() => null)
      obj?.cleanup()
    }
    return output
  } finally {
    await job.destroy()
  }
}

export async function readPage(task: Task, id: string, page: number) {
  return (await readPages(task, id, [page])).get(page)!
}

const unavailable = (reason: string): Proof => ({
  verified: false,
  available: false,
  primary: false,
  text: reason,
})
function checked(row: Study, item: Support, primary: boolean, label: string): Proof {
  if (!primary) return { verified: false, available: true, primary: false, text: label + ' · 辅助材料' }
  if (!haveClaim(row, item))
    return {
      verified: false,
      available: true,
      primary,
      text: row.values[item.field].trim() ? '摘录对应的字段已修改，需重新确认。' : '尚未填写对应字段。',
    }
  return {
    available: true,
    primary,
    verified: !!item.checked,
    text: item.checked ? label + ' · 摘录一致，已人工核对' : label + ' · 尚未人工核对',
  }
}

type Pair = { row: Study; item: Support }
async function checkPdf(task: Task, items: Map<string, Pair[]>, result: Map<string, Proof>) {
  let i = 0
  for (const [id, entries] of items) {
    check(task.signal)
    task.progress?.('核对 PDF 原页 · ' + ++i + ' / ' + items.size)
    try {
      const pages = await readPages(
        task,
        id,
        entries.map((e) => e.item.page!),
      )
      for (const { row, item } of entries) {
        const info = pages.get(item.page!)
        const valid =
          info &&
          (!item.documentStamp || item.documentStamp === info.stamp) &&
          info.ocr === (item.type === 'ocr') &&
          info.text.includes(item.quote)
        result.set(
          item.id,
          valid
            ? checked(row, item, true, info.ocr ? 'OCR 文本' : 'PDF 正文')
            : unavailable('PDF 已更换或原页找不到相同摘录，请重新核对。'),
        )
      }
    } catch (error) {
      check(task.signal)
      const reason = error instanceof Error ? error.message : 'PDF 已变动或无法访问。'
      for (const { item } of entries) result.set(item.id, unavailable(reason))
    }
  }
}
export async function verify(task: Task, rows: readonly Study[]): Promise<Verification> {
  check(task.signal)
  task.progress?.('比较原题录与已存快照')
  const records = await sourceStates(task, rows)
  const proofs = new Map<string, Proof>(),
    pdfs = new Map<string, Pair[]>(),
    indexed = new Map<string, Pair[]>()
  for (const row of rows) {
    for (const item of row.evidence) {
      if (item.type === 'abstract') {
        const present = row.source?.abstract?.includes(item.quote) && records.get(row.id)?.current
        proofs.set(item.id, present ? checked(row, item, false, '题录摘要') : unavailable('摘要已变化。'))
      } else if (item.hit) {
        const id = item.hit.source.id
        if (!indexed.has(id)) indexed.set(id, [])
        indexed.get(id)!.push({ row, item })
      } else if (item.pdf && item.page) {
        if (!pdfs.has(item.pdf)) pdfs.set(item.pdf, [])
        pdfs.get(item.pdf)!.push({ row, item })
      } else proofs.set(item.id, unavailable('没有有效的定位信息。'))
    }
  }
  const ids = [...new Set([...indexed.keys(), ...rows.flatMap((r) => (r.material ? [r.material.id] : []))])]
  if (ids.length) {
    task.progress?.('回查知识库原件与索引')
    const indexes = await availability(
      task.scope,
      await chosenSources(task.scope, ids),
      task.notes || [],
      task.signal,
    )
    const lookup = new Map(indexes.map((index) => [index.source.id, index]))
    for (const row of rows) {
      if (!row.material) continue
      const index = lookup.get(row.material.id)
      if (!index || index.status !== 'ready') {
        const text =
          !task.notes && row.material.kind === 'note'
            ? '请从知识库打开综述以核对笔记。'
            : '知识库原件已变动或移除，请检查。'
        records.set(row.id, { current: false, text })
      }
    }
    for (const [id, entries] of indexed) {
      check(task.signal)
      const index = lookup.get(id)
      if (!index || index.status !== 'ready') {
        for (const { item } of entries)
          proofs.set(
            item.id,
            unavailable(
              !task.notes && item.hit?.source.kind === 'note'
                ? '请从知识库核对笔记。'
                : '索引已过期或原件已移除。',
            ),
          )
        continue
      }
      const parts = await readParts(
        task.scope,
        index,
        entries.map((e) => e.item.hit!.ordinal ?? -1),
      )
      for (const { row, item } of entries) {
        const hit = item.hit!
        const part = parts.get(hit.ordinal ?? -1)
        if (
          !part ||
          part.quote !== hit.quote ||
          !part.quote.includes(item.quote) ||
          part.label !== hit.label ||
          part.kind !== hit.kind ||
          JSON.stringify(part.locator) !== JSON.stringify(hit.locator)
        ) {
          proofs.set(item.id, unavailable('对应片段已重新定位，请重新摘录。'))
          continue
        }
        const primary = hit.source.kind !== 'note' && hit.kind !== 'annotation' && hit.kind !== 'record'
        const label = primary
          ? hit.kind === 'ocr'
            ? 'OCR 文本'
            : hit.kind === 'data'
              ? '表格记录'
              : '原文'
          : '笔记或题录'
        proofs.set(item.id, checked(row, item, primary, label))
      }
    }
  }
  await checkPdf(task, pdfs, proofs)
  check(task.signal)
  const all = [...proofs.values()]
  return {
    time: Date.now(),
    records,
    proofs,
    verified: all.filter((p) => p.verified).length,
    stale: all.filter((p) => !p.available).length,
  }
}

export function usable(row: Study, evidence: Support, state: Verification) {
  if (!state.records.get(row.id)?.current || row.source?.flag === 'withdrawn') return false
  if (row.source && (!row.metadataChecked || !row.source.title)) return false
  return !!state.proofs.get(evidence.id)?.verified
}

export function supportFor(row: Study, field: Field, state: Verification) {
  return row.evidence.filter((item) => item.field === field && usable(row, item, state))
}

export function allProofs(review: Review) {
  return review.rows.reduce((n, row) => n + row.evidence.length, 0)
}
