export type StudioKind = 'document' | 'sheet' | 'slides' | 'pdf' | 'research'

export interface StudioFile {
  name: string
  bytes: Uint8Array
}

/** id identifies one delivery. Reopening an existing work always uses itemId. */
export interface StudioRequest {
  id: string
  kind: StudioKind
  title?: string
  text?: string
  itemId?: string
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
