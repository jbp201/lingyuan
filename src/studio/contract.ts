export type StudioKind = 'document' | 'sheet' | 'slides' | 'pdf' | 'research'

/** Pages, slides, sheets, rows and columns are 1-based. Text offsets use UTF-16 indices from 0. */
export interface StudioLocator {
  page?: number
  row?: number
  column?: number
  sheet?: number
  slide?: number
  offset?: number
  length?: number
  sourceKey?: string
  /** One local navigation only. Never persist the excerpt or draft route
   * in PDF notes, the source index, a publication or a linked device. */
  pdfTarget?: {
    layer: 'pdf' | 'ocr' | 'annotation'
    quote?: string
    selection?: string
    selectionOffset?: number
    fileStamp?: string
    pageStamp?: string
    back?: { owner: string; thread: string; created: number }
  }
}

export interface StudioFile {
  name: string
  bytes: Uint8Array
}

/** id identifies one delivery. Reopening an existing work always uses itemId. */
export interface StudioRequest {
  id: string
  kind: StudioKind
  /** Open a specific local reading set without creating an empty bibliography. */
  readingId?: string
  title?: string
  text?: string
  itemId?: string
  locator?: StudioLocator
  file?: StudioFile
}

export interface StudioSummary {
  id: string
  kind: StudioKind
  title: string
  updatedAt: number
  createdAt: number
  preview: string
}

export interface StudioProps {
  request?: StudioRequest | null
  onConsumed?: (id: string) => void
  generate?: (prompt: string, signal: AbortSignal) => Promise<string>
  saveFile?: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  openUrl?: (url: string) => void
  askChat?: (prompt: string) => void
  sendToDevice?: (item: StudioSummary) => void
  recognizeText?: (bytes: Uint8Array) => Promise<string>
  readPublic?: (url: string, signal: AbortSignal) => Promise<string>
  scope?: string
}
