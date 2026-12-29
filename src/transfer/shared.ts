import type { Job, Kind, Mode, Receipt } from './contracts'
import { kindNames } from '../studio/model'

export const labels: Record<Kind, string> = {
  ...kindNames,
  board: '白板',
  note: '笔记',
  reading: '研读工作集',
}
export const kinds = Object.keys(labels) as Kind[]
export const folders: Record<Kind, string> = {
  document: '01-文稿',
  sheet: '02-工作簿',
  slides: '03-演示',
  research: '04-参考文献',
  pdf: '05-PDF',
  board: '06-图解白板',
  note: '07-笔记',
  reading: '08-研读工作集',
}
export const delivery: Record<Kind, string[]> = {
  document: ['docx'],
  sheet: ['xlsx'],
  slides: ['pptx'],
  research: ['ris', 'bib'],
  pdf: ['pdf'],
  board: ['svg', 'md'],
  note: ['md'],
  reading: ['docx', 'xlsx'],
}
export function extensions(kind: Kind, mode: Mode): string[] {
  return mode === 'migration'
    ? [
        kind === 'board'
          ? 'lyboard'
          : kind === 'note'
            ? 'json'
            : kind === 'reading'
              ? 'lyreading'
              : 'lywork',
      ]
    : delivery[kind]
}
export const formatLabel = (kind: Kind, mode: Mode) =>
  extensions(kind, mode)
    .map((x) => x.toUpperCase())
    .join(' + ')
export const MB = 1024 * 1024
// Kept below the existing Studio ZIP decoder budget (128 MiB expanded).
export const bundleLimit = 120 * MB
export function inputLimit(ext: string) {
  return ext === 'lywork' ? 100 * MB : ext === 'lyboard' ? 6 * MB : ext === 'json' ? 12 * MB : 50 * MB
}
export const itemLimit = 250
export const encode = (text: string) => new TextEncoder().encode(text)
export const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
export const jsonBytes = (value: unknown) => encode(JSON.stringify(value))
export const errText = (e: unknown) => (e instanceof Error ? e.message : '操作未完成，请重试。')
export const keyOf = (kind: Kind, id: string) => kind + ':' + id
export const extension = (file: string) => file.slice(file.lastIndexOf('.') + 1).toLowerCase()
export const numbered = (i: number) => String(i + 1).padStart(3, '0')
export function sizeText(bytes: number) {
  if (bytes < 1024) return Math.ceil(bytes) + ' B'
  if (bytes < MB) return (bytes / 1024).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' KB'
  return (bytes / MB).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' MB'
}
export function dateStamp() {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function check(job: Job) {
  if (job.signal?.aborted) throw new DOMException('已停止', 'AbortError')
}
export async function progress(job: Job, at: number, count: number, message: string, final = false) {
  check(job)
  job.progress?.({ at, count, message, final })
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  check(job)
}
export async function digest(bytes: Uint8Array) {
  const input =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : Uint8Array.from(bytes)
  const hash = await crypto.subtle.digest('SHA-256', input)
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
}
export function receiptText(result: Receipt) {
  return [
    '灵元 · ' + (result.task === 'restore' ? '恢复' : '导出') + '收据',
    result.filename + ' · ' + sizeText(result.bytes),
    new Date(result.finished).toLocaleString('zh-CN'),
    '',
    ...result.lines.map(
      (line, i) =>
        numbered(i) + ' ' + (line.ok ? '完成' : '未完成') + '　' + line.title + '\n' + line.message,
    ),
    '',
    ...result.warnings,
  ].join('\n')
}
