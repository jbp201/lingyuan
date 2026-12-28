import type { Slide, SlideTheme } from '../studio/model'
export interface PdfOptions {
  signal?: AbortSignal
  onProgress?: (value: { phase: string; done: number; total: number }) => void
}
export type PdfResult = { bytes: Uint8Array; pages: number; warnings: string[] }
export type SheetOptions = {
  sheet?: number | 'all'
  range?: string
  repeatHeader?: boolean
  landscape?: boolean
}
export type PdfBlock =
  | { kind: 'heading'; text: string; level?: number }
  | { kind: 'paragraph' | 'quote' | 'code'; text: string }
  | { kind: 'list'; items: string[]; ordered?: boolean }
  | { kind: 'table'; rows: string[][]; repeatHeader?: boolean; sheet?: boolean; label?: string }
  | { kind: 'math'; tex: string }
  | { kind: 'image'; data: string | Uint8Array; caption?: string }
  | { kind: 'rule' | 'pageBreak' }

export interface PdfFormat {
  author?: string
  points?: number
  lineSpacing?: number
  indent?: boolean
  contents?: boolean
  pageNumbers?: boolean
  landscape?: boolean
  margins?: 'normal' | 'compact' | 'binding'
  cover?: { title: string; school: string; category: string; date: string; fields: string[][] }
}
export type PdfInput = { title: string; warnings?: string[] } & (
  | { kind: 'markdown'; text: string; figures?: Record<string, { data: string }>; format?: PdfFormat }
  | { kind: 'document'; blocks: PdfBlock[]; format?: PdfFormat }
  | { kind: 'slides'; slides: Slide[]; theme?: SlideTheme }
)
export interface Job {
  check: () => void
  step: (phase: string, done: number, total: number) => Promise<void>
  warn: (message: string) => void
}
