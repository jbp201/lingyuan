import type { StudioKind, StudioSummary } from './contract'
import type { PivotDefinition } from './sheets/pivot-model'

export type CitationStyle = 'gb' | 'apa' | 'ieee'
export type PaperStyle = 'paper' | 'report' | 'memo'
export type SourceType = 'journal' | 'book' | 'conference' | 'thesis' | 'online' | 'other'
export type ReadingLink = {
  documentId: string
  title: string
  page: number
  /** Optional positions in the linked PDF. Never duplicate the original quote in metadata. */
  anchors?: {
    offset: number
    length: number
    layer: 'pdf' | 'ocr'
    fileStamp: string
    pageStamp: string
  }[]
}
export type Source = {
  key: string
  type: SourceType
  title: string
  authors: string[]
  year?: string
  publication?: string
  publisher?: string
  place?: string
  volume?: string
  issue?: string
  pages?: string
  doi?: string
  url?: string
  abstract?: string
  provenance: 'local' | 'Crossref' | 'OpenAlex' | 'Europe PMC'
  flag?: 'withdrawn' | 'correction'
  notes?: string
  tags?: string
  readings?: ReadingLink[]
}

export type Figure = { data: string; width: number; height: number; format: 'png' | 'jpg' }

export type ThesisHeading = {
  font: '黑体' | '宋体' | '仿宋' | '楷体' | '微软雅黑'
  points: number
  bold: boolean
  align: 'left' | 'center'
  before: number
  after: number
}
/** Formatting only. A reusable profile never stores text or locations from a manuscript. */
export type ThesisRules = {
  frontNumbers: 'upperRoman' | 'lowerRoman' | 'decimal' | 'none'
  mainStart: number
  footer: 'center' | 'right'
  header: 'none' | 'title' | 'authorTitle' | 'chapter'
  contentsAt: 'before' | 'after'
  depth: 1 | 2 | 3
  includeFront: boolean
  omitCoverTitle: boolean
  newChapter: boolean
  numbering: 'keep' | 'decimal' | 'chapter'
  preserveHeadingText: boolean
  headings: [ThesisHeading, ThesisHeading, ThesisHeading]
  western: 'Times New Roman' | 'Arial' | 'Calibri'
  fixedLine?: number
  bodyBefore: number
  bodyAfter: number
  margins?: { top: number; bottom: number; left: number; right: number; header: number; footer: number }
  table: 'grid' | 'three'
  captions: 'keep' | 'continuous' | 'chapter'
  captionPoints: number
}
/** Per-manuscript pointers, kept outside reusable formatting. */
export type ThesisAnchor = { title: string; line: number; occurrence: number; count: number }
export type ThesisLayout = {
  version: 1
  rules: ThesisRules
  start?: ThesisAnchor
  end?: ThesisAnchor
}

export type PaperLayout = {
  font: '宋体' | '仿宋' | '楷体' | '微软雅黑'
  points: number
  margins: 'normal' | 'binding' | 'compact'
  contents: boolean
  cover: boolean
  school: string
  category: string
  major: string
  student: string
  supervisor: string
  date: string
  thesis?: ThesisLayout
}

export type ReviewAnchor = {
  start: number
  quote: string
  before: string
  after: string
  detached?: boolean
}
export type ReviewDecision = 'open' | 'accepted' | 'declined' | 'resolved'
export type ReviewThread = {
  id: string
  author: string
  message: string
  created: number
  origin: 'manual' | 'word' | 'tracked'
  original: string
  anchor: ReviewAnchor
  suggestion?: string
  appliedFrom?: string
  status: ReviewDecision
  decided?: number
  replies: { author: string; text: string; created: number }[]
}
export type PaperVersion = { id: string; name: string; created: number; text: string; checkpoint?: boolean }
export type PaperReview = { threads: ReviewThread[]; versions: PaperVersion[] }

export type Paper = {
  kind: 'document'
  text: string
  style: PaperStyle
  author: string
  references: Source[]
  citationStyle: CitationStyle
  indent: boolean
  lineSpacing: number
  pageNumbers: boolean
  layout?: PaperLayout
  figures?: Record<string, Figure>
  review?: PaperReview
}

export type Worksheet = {
  name: string
  rows: string[][]
  /** Only sheets created by the conversation delivery pipeline opt in. */
  generated?: import('./sheets/generated/types').GeneratedSheet
  /** Assigned only when linked to a refreshable report. Legacy sheets have no ID. */
  sheetId?: string
  pivot?: PivotDefinition
  message?: string
  /** Native Excel number formats indexed by A1 address. Formula text stays in rows. */
  percentFormats?: Record<string, string>
}
export type Workbook = {
  kind: 'sheet'
  sheets: Worksheet[]
  active: number
  message?: string
}
export type SlideTheme =
  | 'iris'
  | 'ocean'
  | 'forest'
  | 'night'
  | 'campus'
  | 'business'
  | import('./slides/themes/catalog').CollectionId
export type SlideLayout =
  | 'cover'
  | 'bullets'
  | 'compare'
  | 'quote'
  | 'bars'
  | 'image'
  | 'columns'
  | 'line'
  | 'table'
  | 'steps'
  | 'metrics'
  | 'section'
  | 'closing'
  | 'equation'
export type Slide = {
  title: string
  subtitle?: string
  coverArt?: 'fit' | 'split' | 'backdrop'
  body: string
  layout: SlideLayout
  notes: string
  image?: Figure
  kicker?: string
  source?: string
  theme?: SlideTheme
  build?: 'each' | 'pairs'
}
export type Rehearsal = {
  at: number
  goalSeconds: number
  totalMs: number
  pages: { title: string; ms: number; visits: number }[]
}
export type Deck = {
  kind: 'slides'
  slides: Slide[]
  active: number
  theme: SlideTheme
  rehearsals?: Rehearsal[]
  goalSeconds?: number
}
export type PageRect = { x: number; y: number; w: number; h: number }
export type PdfMark = {
  id: string
  page: number
  quote: string
  /** UTF-16 offset in pageText or the saved OCR layer. Older marks have no recorded position. */
  textAnchor?: { offset: number; layer: 'pdf' | 'ocr' }
  comment: string
  color: 'amber' | 'mint' | 'violet'
  rect?: PageRect
  crop?: Figure
}
export type PdfNotes = {
  kind: 'pdf'
  filename: string
  page: number
  bookmarks: number[]
  marks?: PdfMark[]
  ocr?: Record<number, string>
  notes: Record<number, string>
}
export type Collection = { kind: 'research'; sources: Source[]; style: CitationStyle }
export type StudioContent = Paper | Workbook | Deck | PdfNotes | Collection
export type Work<T extends StudioContent = StudioContent> = StudioSummary & {
  content: T
  revision: number
}
export type WorkPatch = (item: Work) => Work
export type AuthoringKind = Exclude<StudioKind, 'pdf'>

export const kindNames: Record<StudioKind, string> = {
  document: '文档',
  sheet: '工作簿',
  slides: '演示',
  pdf: 'PDF',
  research: '文献库',
}

export const defaultNames: Record<StudioKind, string> = {
  document: '未命名文档',
  sheet: '未命名工作簿',
  slides: '未命名演示',
  pdf: 'PDF 阅读',
  research: '我的文献库',
}

export function uid(): string {
  return crypto.randomUUID()
}

export function titleFromText(value: string): string {
  const line = value.match(/^\s*#\s+(.+)/m)?.[1] ?? value.trim().split(/\r?\n/, 1)[0] ?? ''
  return line.replace(/[*_`]/g, '').trim().slice(0, 60)
}

export function blankPaper(text = '', style: PaperStyle = 'report'): Paper {
  return {
    kind: 'document',
    text,
    style,
    author: '',
    citationStyle: 'gb',
    references: [],
    lineSpacing: style === 'paper' ? 1.5 : 1.4,
    indent: style === 'paper',
    pageNumbers: true,
  }
}

export function withoutFence(text: string): string {
  const block = text.trim().match(/^```(?:[a-z0-9_+-]+)?\s*\n([\s\S]*?)\n```$/i)
  return block?.[1] ?? text
}

export function summaryOf(work: Work): StudioSummary {
  const { id, kind, title, preview, createdAt, updatedAt } = work
  return { id, kind, title, preview, createdAt, updatedAt }
}

export function fileStem(value: string): string {
  // Keep the display title intact. Exports may contain full-width punctuation
  // which turns into a path separator or a reserved character under NFKC.
  const clean = Array.from(value, (c) =>
    /[\/\\<>:"|?*\p{Cc}\p{Cf}\p{Cs}]/u.test(c.normalize('NFKC')) ? '-' : c,
  )
    .join('')
    .trim()
    .replace(/^[.． ]+/u, '')
    .slice(0, 110)
    .replace(/[\uD800-\uDBFF]$/u, '')
    .replace(/[.． ]+$/u, '')
  if (!clean) return '灵元作品'
  return /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu.test(clean.normalize('NFKC'))
    ? '灵元-' + clean
    : clean
}

export function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : '操作未完成，请重试。'
}
