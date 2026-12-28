import type { StudioRequest } from '../studio/contract'

/** One delivery of original PDFs, from the file picker or the office reader. */
export interface AssembleRequest {
  id: string
  files: File[]
}

export interface AssembleProps {
  scope: string
  request?: AssembleRequest | null
  onConsumed?: (id: string) => void
  saveFile: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  openStudio: (request: Omit<StudioRequest, 'id'>) => void
}
