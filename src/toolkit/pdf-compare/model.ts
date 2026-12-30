import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Tags } from '../compare'

export type Source = { file?: File; range: string }
export type Sources = [Source, Source]
export type Progress = { label: string; current: number; total: number }
export type Step = (value: Progress) => void
export type FileLimit = {
  pages: number
  bytes: number
  single: number
  chars: number
  edge: number
  proof: number
}
export const MB = 1024 * 1024
export function limits(mobile: boolean): FileLimit {
  return {
    pages: mobile ? 160 : 360,
    bytes: (mobile ? 64 : 100) * MB,
    single: 50 * MB,
    chars: mobile ? 1200000 : 3000000,
    edge: mobile ? 640 : 824,
    proof: mobile ? 1460 : 1940,
  }
}

export type Grid = { hash: string; ink: Uint8Array; amount: number; w: number; h: number }
export type Leaf = {
  n: number
  w: number
  h: number
  rotate: number
  text: string
  image?: Grid
  issues: string[]
}
export type Edition = {
  name: string
  size: number
  count: number
  range: string
  doc: PDFDocumentProxy
  pages: Leaf[]
}
export type Matrix = {
  scores: Float32Array
  leftBest: Float32Array
  rightBest: Float32Array
  leftSecond: Float32Array
  rightSecond: Float32Array
}
export type MatchData = { left: Leaf[]; right: Leaf[]; matrix: Matrix }
export type Job = { old: Edition; next: Edition; data: MatchData; cap: FileLimit; release: () => void }
export type Images = 'same' | 'different' | 'unknown'
export type Shape = 'edit' | 'insert' | 'delete' | 'same' | 'unclear'
export const terms: Record<Shape, string> = {
  edit: '有变化',
  insert: '新增页',
  delete: '删去页',
  same: '未见差异',
  unclear: '未判定',
}
export type Entry = {
  key: string
  a?: Leaf
  b?: Leaf
  shape: Shape
  auto: boolean
  uncertain: boolean
  reason: string
  textChanged: boolean
  visible: Images
  sizeChanged: boolean
  tags: Tags[]
  issues: string[]
  noText: boolean
  folio: boolean
}
export type Rule = { a?: number; b?: number }
export type Review = { checked?: boolean; note?: string }
export type Marks = Map<string, Review>
export type ExportOptions = { names: boolean; snippets: boolean; notes: boolean }
export type ExportArgs = { job: Job; entries: Entry[]; marks: Marks; options: ExportOptions }
export const clean = (s: string) => s.replace(/[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]/gu, ' ').trim()
export const short = (s: string, count = 88) => {
  const line = clean(s).replace(/\s+/g, ' ')
  return line.length > count ? line.slice(0, count).replace(/[\uD800-\uDBFF]$/u, '') + '…' : line
}
export const label = (n?: number) => (n === undefined ? '—' : String(n))
export const pageKey = (x: Rule) => label(x.a) + ' → ' + label(x.b)
export function pageSize(leaf: Leaf, detailed = false) {
  const mm = (points: number) => Number(((points * 25.4) / 72).toFixed(detailed ? 3 : 1))
  return leaf.w && leaf.h ? mm(leaf.w) + ' × ' + mm(leaf.h) + ' mm' : '尺寸未读出'
}
export const countBy = (entries: Entry[]) => {
  const count = { edit: 0, insert: 0, delete: 0, same: 0, unclear: 0 }
  for (const e of entries) count[e.shape]++
  return count
}
export const mismatch = (e: Entry) => e.shape !== 'same' || e.uncertain || e.issues.length > 0
export const changes = (e: Entry) => {
  const out: string[] = []
  if (e.textChanged)
    out.push(
      e.folio
        ? '首尾页码疑变'
        : e.tags.includes('space')
          ? '文字空白'
          : e.tags.includes('number')
            ? '数字或单位变化'
            : e.tags.includes('meaning')
              ? '文字含条件变动'
              : '提取文字',
    )
  if (e.visible === 'different') out.push('画面')
  if (e.sizeChanged) out.push('尺寸或转向')
  return out
}
export function description(e: Entry) {
  const words = changes(e)
  if (!words.length) words.push(terms[e.shape])
  if (e.uncertain) words.push('配对待核')
  if (e.issues.length) words.push('读取受限')
  return words.join(' · ')
}
export function pause(signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => signal.throwIfAborted())
}
