import { unzipSync } from 'fflate'
import { run } from '../assemble/jobs'
import {
  append,
  blank,
  fileStem,
  limits,
  maxFile,
  maxSources,
  partName,
  type Source,
} from '../assemble/pages'
import { isAndroid, platform } from '../platform'
import { MAX_TRANSFER } from '../shared/lan'
import type { Plan } from './plan'
import type { Task } from './work'

export interface PdfFile {
  name: string
  mime: string
  bytes: Uint8Array
}
export interface Bundle extends PdfFile {
  stem: string
  sizes: number[]
  titles: string[]
  created: number
}
export const pdf = 'application/pdf'
export const zip = 'application/zip'
export const capacity = () =>
  limits(isAndroid || (matchMedia('(pointer: coarse)').matches && innerWidth <= 760))
export type Room = ReturnType<typeof capacity>
const whole = (bytes: Uint8Array) =>
  bytes.buffer instanceof ArrayBuffer &&
  bytes.byteOffset === 0 &&
  bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : Uint8Array.from(bytes).buffer
const asFile = (item: PdfFile) => new File([whole(item.bytes)], item.name, { type: item.mime })

export function available(sources: Source[], room: Room) {
  return {
    sources: maxSources - sources.length,
    pages: room.pages - sources.reduce((sum, s) => sum + s.count, 0),
    bytes: room.bytes - sources.reduce((sum, s) => sum + s.file.size, 0),
  }
}

export async function officeFiles(ids: string[], room: Room, task: Task) {
  if (!ids.length || ids.length > room.sources) throw Error('可再添加 ' + room.sources + ' 份 PDF。')
  const { listStudioItems, loadAttachment } = await import('../studio/library')
  task.check()
  const list = (await listStudioItems(task.owner)).filter((item) => item.kind === 'pdf')
  task.check()
  const files: File[] = []
  let remain = room.bytes
  for (const id of ids) {
    const work = list.find((v) => v.id === id)
    if (!work) throw Error('原作品已移除或不属于当前工作区。')
    task.report('读取所选作品', files.length + 1, ids.length)
    const bytes = await loadAttachment(work.id, task.owner)
    task.check()
    if (bytes.length > remain) throw Error('这批作品超过剩余容量，请减少文件数。')
    remain -= bytes.length
    files.push(asFile({ bytes, mime: pdf, name: (fileStem(work.title) || '本机作品') + '.pdf' }))
  }
  return files
}

/** Add a complete batch or keep the previous selection, so a rejected
 * middle file cannot silently change the aliases used in a request. */
export async function addBatch(existing: Source[], files: File[], room: Room, task: Task) {
  task.check()
  if (!files.length) return existing
  const remaining = available(existing, room)
  if (files.length > remaining.sources) throw Error('本次可再添加 ' + remaining.sources + ' 份 PDF。')
  const bad = files.find((file) => !file.size || file.size > maxFile)
  if (bad) throw Error(bad.name + ' · 请使用非空且不超过 50 MB 的 PDF。')
  if (files.reduce((n, file) => n + file.size, 0) > remaining.bytes)
    throw Error('这批文件超过剩余容量，请分批选择。')
  const { added, errors } = await run({ kind: 'read', files, room: remaining }, task.signal, (p) =>
    task.report(p.title, p.current, p.total),
  )
  task.check()
  if (errors.length || added.length !== files.length)
    throw Error(
      '本批未加入，已选原件不变。' +
        errors.slice(0, 3).join(' ') +
        (errors.length > 3 ? ' 另有 ' + (errors.length - 3) + ' 份无法处理。' : ''),
    )
  // The worker returns structured clones. For a fully accepted ordered
  // batch retain the caller's File references so a draft is only offered once.
  return added.reduce((deck, { info }, index) => append(deck, files[index], info), {
    ...blank(),
    sources: existing,
  }).sources
}

export function describeSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1048576) return Math.ceil(bytes / 1024) + ' KB'
  return (bytes / 1048576).toFixed(1) + ' MB'
}

function validate(bytes: Uint8Array) {
  if (!bytes.length || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')
    throw Error('没有生成可用 PDF，请返回核对页码。')
}
export async function generate(
  plan: Plan,
  sources: Source[],
  title: string,
  room: Room,
  task: Task,
): Promise<Bundle> {
  task.check()
  const stem = fileStem(title)
  if (!stem) throw Error('请填写新文件名。')
  const bytes = await run(
    { kind: 'write', sources, parts: plan.parts, stem, limit: room.bytes },
    task.signal,
    (p) => task.report(p.title, p.current, p.total),
  )
  task.check()
  const single = plan.parts.length === 1
  const titles = plan.parts.map((_, i) => (single ? stem + '.pdf' : partName(stem, i)))
  let sizes: number[]
  if (single) {
    validate(bytes)
    sizes = [bytes.length]
  } else {
    // Only inspect ZIP files created in this operation, and do not unpack
    // hundreds of PDFs in memory just to preview a single result.
    const index = new Map<string, number>()
    unzipSync(bytes, {
      filter: (entry) => {
        index.set(entry.name, entry.originalSize)
        return false
      },
    })
    sizes = titles.map((name) => index.get(name) ?? 0)
    if (
      index.size !== titles.length ||
      sizes.some((n) => n <= 0) ||
      sizes.reduce((n, s) => n + s, 0) > room.bytes
    )
      throw Error('拆分结果目录不完整，请减少拆分份数后重试。')
  }
  return {
    name: stem + (single ? '.pdf' : '.zip'),
    stem,
    bytes,
    mime: single ? pdf : zip,
    sizes,
    titles,
    created: Date.now(),
  }
}
export function part(bundle: Bundle, i: number): PdfFile {
  const name = bundle.titles[i]
  if (!name) throw Error('找不到这一份 PDF。')
  const bytes =
    bundle.mime === pdf
      ? bundle.bytes
      : unzipSync(bundle.bytes, {
          filter: (entry) => entry.name === name && entry.originalSize === bundle.sizes[i],
        })[name]
  if (!bytes || bytes.length !== bundle.sizes[i]) throw Error('拆分结果不完整。')
  validate(bytes)
  return { name, mime: pdf, bytes }
}
export function previewOutput(bundle: Bundle, i: number, count: number): Source {
  return { file: asFile(part(bundle, i)), count, id: 'result', marked: [], layers: false }
}

/** System write/share is only entered from the final local preview. */
export async function deliver(item: PdfFile, share: boolean, task: Task) {
  task.check()
  if (share && !platform.shareFile) {
    if (item.bytes.length > MAX_TRANSFER)
      throw Error('设备接力每份文件最多 16 MB。请另存到本机后自行分享。')
    const { beginSend } = await import('../ui/Reach')
    task.check()
    beginSend({ file: asFile(item) })
    return ''
  }
  task.report(share ? '等待系统分享' : '等待系统保存', undefined, undefined, false)
  if (share && platform.shareFile) await platform.shareFile(item.name, item.mime, item.bytes)
  else await platform.saveFile(item.name, item.mime, item.bytes)
  task.check()
  return share ? '已交给系统分享。' : '已保存 ' + item.name
}
