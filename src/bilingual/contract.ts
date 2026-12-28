import type { StudioRequest } from '../studio/contract'

/** One local source per delivery. Opening a source never starts a model request. */
export type BilingualRequest = { id: string } & (
  { itemId: string; page?: number } | { file: File } | { text: string; title?: string }
)

export interface BilingualProps {
  scope: string
  request?: BilingualRequest | null
  onConsumed?: (id: string) => void
  saveFile: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  openStudio: (request: Omit<StudioRequest, 'id'>) => void
  generate?: (prompt: string, signal: AbortSignal) => Promise<string>
  model?: { id: string; name: string }
  chooseModel?: () => void
}
