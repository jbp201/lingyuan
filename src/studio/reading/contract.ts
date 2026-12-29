import type { CitationStyle } from '../model'

export type ReadingSeed =
  | { kind: 'workset'; id: string }
  | { kind: 'pdf'; id: string; page: number; text?: string; offset?: number; ocr?: boolean }
  | { kind: 'research'; id: string; keys: string[]; style?: CitationStyle }

/** Mount inside Studio's ServicesContext. The original work is never edited by this dialog. */
export interface ReadingRoomProps {
  close: () => void
  seed?: ReadingSeed
}
