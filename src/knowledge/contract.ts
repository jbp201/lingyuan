import type { Note, Project, Attachment } from '../core/types'
import type { StudioKind, StudioLocator, StudioProps, StudioRequest } from '../studio/contract'

export interface KnowledgeProps {
  scope: string
  notes: readonly Note[]
  projects?: readonly Project[]
  project?: string
  openStudio: (request: Omit<StudioRequest, 'id'>) => void
  openNote: (id?: string) => void
  saveNote: (note: Pick<Note, 'title' | 'content' | 'tags' | 'project' | 'source'>) => void | Promise<void>
  askChat?: (prompt: string, attachments: Attachment[]) => void
  generate?: StudioProps['generate']
  saveFile?: StudioProps['saveFile']
  openUrl?: StudioProps['openUrl']
  recognizeText?: StudioProps['recognizeText']
}

export interface KnowledgeSource {
  id: string
  title: string
  kind: 'note' | StudioKind
  originId: string
  updated: number
  project?: string
  count: number
  size?: number
  pages?: number
  unreadablePages?: number
}

export interface KnowledgeHit {
  id: string
  source: KnowledgeSource
  quote: string
  label: string
  locator?: StudioLocator
  score: number
  revision?: string
  url?: string
  ordinal?: number
  kind?: 'text' | 'ocr' | 'annotation' | 'data' | 'record'
  /** UTF-16 position in this specific PDF page and text layer, if indexed. */
  pdfAnchor?: { offset: number; stamp: string }
}

export interface KnowledgeSearchOptions {
  scope: string
  query: string
  /** Required, explicit allow-list. Empty means retrieve nothing. */
  sourceIds: readonly string[]
  notes: readonly Note[]
  limit?: number
  signal?: AbortSignal
  excludeHitId?: string
  diverse?: boolean
}

export const typeLabel: Record<NonNullable<KnowledgeHit['kind']>, string> = {
  text: '正文',
  ocr: 'OCR 识别',
  annotation: '个人标注',
  data: '表格数据',
  record: '题录或摘要',
}
