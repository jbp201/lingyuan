import type { BoardRequest } from '../board/contracts'
import type { Note, Project } from '../core/types'
import type { StudioKind, StudioLocator, StudioProps, StudioRequest } from '../studio/contract'

export interface TransferProps {
  archive?: File
  preset?: { id: string; title: string; keys: string[]; from: string }
  onConsumed?: () => void
  scope: string
  notes: readonly Note[]
  projects?: readonly Project[]
  saveFile: NonNullable<StudioProps['saveFile']>
  /** The host checks the active scope immediately before appending the new notes. */
  restoreNotes: (notes: Note[], scope: string) => Promise<void> | void
  openStudio?: (request: Omit<StudioRequest, 'id'>) => void
  openBoard?: (request: Omit<BoardRequest, 'id'>) => void
  openNote?: (id: string) => void
  openReading?: (id: string) => void
}
export type Kind = StudioKind | 'board' | 'note' | 'reading'
export type Mode = 'delivery' | 'migration'
export interface Selection {
  key: string
  kind: Kind
  title: string
  updated?: number
  bytes?: number
  originId?: string
  project?: string
  detail?: string
}
export interface LocalItem extends Selection {
  originId: string
  updated: number
}
export type Concern =
  | 'name'
  | 'contact'
  | 'image'
  | 'title'
  | 'author'
  | 'cover'
  | 'speaker'
  | 'private'
  | 'pdf'
  | 'citation'
  | 'annotation'
export interface Flag {
  issue: Concern
  text: string
  /** True only for specific structured fields removed from the output copy. */
  removable?: boolean
  locator?: StudioLocator
}
export interface Reviewed extends LocalItem {
  estimate: number
  revision?: number
  flags: Flag[]
  linked: string[]
  reading?: {
    revision: string
    catalogues: string[]
    notes: number
    cited: number
    local: number
    pending: number
    personal: number
    privateFields: number
    detached: number
    proof?: string
  }
  problem?: string
}
export interface Review {
  items: Reviewed[]
  mode: Mode
  estimated: number
}
export interface Job {
  signal?: AbortSignal
  progress?: (value: { at: number; count: number; message: string; final?: boolean }) => void
}

export interface Entry {
  path: string
  size: number
  sha256: string
}
export interface RecordItem {
  kind: Kind
  title: string
  updated?: number
  originId?: string
  files: Entry[]
}
export interface Manifest {
  format: 'lingyuan.outcomes'
  version: 1
  created: string
  mode: Mode
  items: RecordItem[]
}
export interface Incoming extends Selection {
  file: Pick<Entry, 'path' | 'size'> & Partial<Pick<Entry, 'sha256'>>
  bytes: number
  ext: string
}
export interface Archive {
  name: string
  bytes: Uint8Array
  mode: Mode | 'legacy' | 'single'
  entries: Incoming[]
  skipped: string[]
}

export interface ReceiptLine {
  kind: Kind
  title: string
  message: string
  id?: string
  ok: boolean
}
export interface Receipt {
  task: Mode | 'restore'
  filename: string
  bytes: number
  finished: number
  lines: ReceiptLine[]
  warnings: string[]
  cancelled?: boolean
  files?: number
}
