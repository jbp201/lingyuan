export type Preset = 'research' | 'expenses' | 'attachments'
export interface OrganizeRequest {
  id: string
  files?: File[]
  preset?: Preset
  source?: 'picked' | 'shared'
  rules?: string
}
export interface OrganizeProps {
  scope: string
  request?: OrganizeRequest
  onConsumed?: () => void
  saveFile: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  shareFile?: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  ask?: (prompt: string) => void
}
export type FolderLayout =
  'type' | 'month' | 'day' | 'typeMonth' | 'monthType' | 'source' | 'custom' | 'flat'
export type FolderRule = {
  match: 'contains' | 'starts' | 'extension' | 'folder'
  pattern: string
  folder: string
}
export interface Rule {
  layout: FolderLayout
  date: 'auto' | 'name' | 'modified'
  order: 'name' | 'source' | 'date' | 'size'
  pattern: string
  start: number
  digits: number
  perFolder: boolean
  prefix: string
  suffix: string
  find: string
  replace: string
  folders: FolderRule[]
  duplicates: 'one' | 'all'
  collision: 'number' | 'skip'
}
export type Profile = { id: string; name: string; rule: Rule }
export interface Source {
  id: string
  path: string
  name: string
  directory: string
  stem: string
  extension: string
  type: string
  size: number
  modified?: number
  namedDate?: string
  file?: File
  invalid?: string
  /** Members share the same content identifier only after comparing every byte. */
  group?: string
  check?: 'verified' | 'different' | 'skipped' | 'error'
}
export type Override = { folder?: string; stem?: string }
export type RowState = 'included' | 'unselected' | 'duplicate' | 'conflict' | 'invalid'
export interface OutputRow {
  source: Source
  state: RowState
  path: string
  folder: string
  date?: string
  via?: 'name' | 'modified'
  duplicate?: string
  count?: number
  conflict?: boolean
  adjusted?: boolean
  detail: string
  part?: number
  number?: number
}
export type Bundle = { number: number; rows: OutputRow[]; bytes: number }
export type Preview = {
  items: OutputRow[]
  selected: OutputRow[]
  archive: Bundle[]
  duplicateCount: number
  conflictCount: number
  skipped: number
  unchecked: number
  indexOnly: number
  bytes: number
  saved: number
  cap: number
  problem?: string
}
export interface Progress {
  step: string
  done: number
  count: number
  name?: string
}
export type Job = { signal: AbortSignal; progress: (value: Progress) => void }
export const MB = 1024 * 1024
export const maxFiles = 2200
