import { strFromU8, unzipSync } from 'fflate'
import { scope, useStoreStatus } from '../../../core/app'
import { checkZip, fileContent, readLocalFile } from '../../ingest'
import { listStudioItems, loadWork, openEditor, studioRevision } from '../../library'
import { uid, type Workbook, type Work } from '../../model'
import type { StackImport } from '../excel'
import { source, safeName, type Batch, type Input, type Source, type Stamp } from './model'

export function active(owner: string, signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('已取消本次读取。', 'AbortError')
  if (!owner || !useStoreStatus.getState().ready || scope() !== owner)
    throw Error('当前资料空间已切换，请重新打开工作簿。')
}
export async function shelves(owner: string, current: string, signal: AbortSignal) {
  active(owner, signal)
  const items = await listStudioItems(owner)
  active(owner, signal)
  return items
    .filter((v) => v.kind === 'sheet' && v.id !== current)
    .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))
}

function batch(
  book: Workbook,
  id: string,
  title: string,
  origin: Source['origin'],
  stamp?: Stamp,
  widths?: Map<number, Record<string, number>>,
  info?: StackImport,
): Batch {
  const choices = book.sheets.flatMap((sheet, tab) => {
    const entry = source({
      id: id + '/' + tab,
      book: id,
      title,
      origin,
      tab,
      sheet,
      stamp,
      widths: widths?.get(tab),
      hints: info?.sheets.get(tab),
      hiddenSheets: info?.hiddenSheets,
    })
    return entry ? [entry] : []
  })
  return { id, title, choices }
}
export function currentBatch(book: Workbook, id: string, title: string) {
  return batch(book, 'current:' + id, title.trim() || '当前工作簿', 'current')
}
function same(
  stamp: Stamp,
  item?: { createdAt: number; updatedAt: number; revision?: number; kind: string },
) {
  return (
    !!item &&
    item.kind === 'sheet' &&
    stamp.createdAt === item.createdAt &&
    stamp.updatedAt === item.updatedAt &&
    (item.revision === undefined || stamp.revision === item.revision)
  )
}
function available(id: string, owner: string) {
  const view = openEditor(id, owner)?.read()
  if (view && view.status !== 'ready')
    throw Error('所选工作簿还有未保存的修改。请先保存，或从当前编辑稿汇总。')
}
export async function loadSaved(id: string, owner: string, signal: AbortSignal) {
  active(owner, signal)
  available(id, owner)
  const work = await loadWork(id, owner)
  active(owner, signal)
  const stamp = { id, revision: work.revision, createdAt: work.createdAt, updatedAt: work.updatedAt }
  if (work.id !== id || work.content.kind !== 'sheet' || !same(stamp, await studioRevision(id, owner)))
    throw Error('工作簿已变化或移除，请重新选择。')
  active(owner, signal)
  available(id, owner)
  return batch(work.content, 'saved:' + id, work.title, 'library', stamp)
}

function checkPackage(bytes: Uint8Array) {
  checkZip(bytes)
  const invalid = () => Error('不能汇总含宏、嵌入程序或结构异常的工作簿，请先另存为普通 XLSX。')
  const manifest = '[Content_Types].xml'
  const seen = new Set<string>()
  const data = unzipSync(bytes, {
    filter: (part) => {
      const name = part.name
      if (
        seen.has(name) ||
        /^[\\/]|[\\:\p{Cc}]|(?:^|\/)\.\.(?:\/|$)/u.test(name) ||
        /(?:^|\/)(?:vba(?:project|data)|macrosheets?\/|activeX\/|embeddings\/)/i.test(name)
      )
        throw invalid()
      seen.add(name)
      if (name !== manifest) return false
      if (part.originalSize > 2 * 1024 * 1024) throw invalid()
      return true
    },
  })
  if (!data[manifest]) throw invalid()
  const body = strFromU8(data[manifest])
  if (
    !body.includes('spreadsheetml.sheet.main+xml') ||
    /macroEnabled|vbaProject|macrosheet|activeX|<!DOCTYPE|<!ENTITY/i.test(body)
  )
    throw invalid()
}

export async function loadLocal(file: File, owner: string, signal: AbortSignal): Promise<Batch> {
  active(owner, signal)
  if (!/\.(xlsx|csv|tsv)$/i.test(file.name)) throw Error('请选择普通 XLSX、CSV 或 TSV 文件。')
  const { name, bytes } = await readLocalFile(file)
  active(owner, signal)
  const id = 'file:' + uid()
  if (/\.xlsx$/i.test(name)) {
    checkPackage(bytes)
    const widths = new Map<number, Record<string, number>>()
    const info: StackImport = { hiddenSheets: 0, sheets: new Map() }
    const { readWorkbook } = await import('../excel')
    active(owner, signal)
    const book = await readWorkbook(bytes, widths, info)
    active(owner, signal)
    return batch(book, id, safeName(name), 'xlsx', undefined, widths, info)
  }
  const book = await fileContent({ name, bytes })
  active(owner, signal)
  if (book.kind !== 'sheet') throw Error('没有找到可读取的表格。')
  return batch(book, id, safeName(name), 'delimited')
}

function unchanged(selected: Source, work: Work) {
  if (
    work.content.kind !== 'sheet' ||
    !selected.stamp ||
    !same(selected.stamp, work) ||
    selected.title !== work.title
  )
    return false
  const sheet = work.content.sheets[selected.tab]
  if (!sheet || sheet.name !== selected.sheet.name || sheet.pivot) return false
  const rows = selected.sheet.rows
  return (
    sheet.rows.length === rows.length &&
    sheet.rows.every(
      (line, i) => line.length === rows[i].length && line.every((v, x) => v === rows[i][x]),
    ) &&
    JSON.stringify(sheet.generated) === JSON.stringify(selected.sheet.generated) &&
    JSON.stringify(sheet.percentFormats) === JSON.stringify(selected.sheet.percentFormats)
  )
}
export async function verify(inputs: Input[], owner: string, id: string, signal: AbortSignal) {
  const check = () => {
    active(owner, signal)
    const editor = openEditor(id, owner)?.read().work
    if (editor?.content.kind !== 'sheet') throw Error('原工作簿已关闭，请重新选择。')
    for (const input of inputs) {
      const { src } = input
      if (src.origin === 'current' && editor.content.sheets[src.tab] !== src.sheet)
        throw Error('当前编辑稿已变化，请移除对应来源后重新添加。')
      if (src.stamp) available(src.stamp.id, owner)
    }
  }
  check()
  const checked = new Set<string>()
  for (const { src } of inputs) {
    if (!src.stamp || checked.has(src.stamp.id)) continue
    const key = src.stamp.id
    const latest = await loadWork(key, owner).catch(() => undefined)
    check()
    if (
      !latest ||
      latest.id !== key ||
      inputs.some((i) => i.src.stamp?.id === key && !unchanged(i.src, latest))
    )
      throw Error('「' + src.title + '」已变化或移除，请返回来源重新选择。')
    checked.add(key)
  }
  for (const { src } of inputs) {
    if (!src.stamp || !checked.delete(src.stamp.id)) continue
    const stamp = await studioRevision(src.stamp.id, owner)
    check()
    if (!same(src.stamp, stamp)) throw Error('「' + src.title + '」已变化，请返回来源重新选择。')
  }
}
