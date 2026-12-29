import { createContext, useContext } from 'react'
import type { StudioLocator } from '../contract'
import type { Archive } from './archive'
import type { ReadingSeed } from './contract'
import type { Readers } from './documents'
import type { Clip, Layer, Original, Side, Study, Summary } from './model'
import type { Span } from './PageView'
import type { Audit } from './verify'

export type NoteSeed = {
  file: string
  page: number
  span?: Span
  layer?: Layer
  existing?: Clip
  queue?: { ids: string[]; index: number }
}
export type DialogName =
  | { kind: 'worksets' }
  | { kind: 'sources'; side?: Side; seed?: ReadingSeed; files?: File[] }
  | { kind: 'bind'; file: string }
  | { kind: 'restore'; clip: Original }
  | { kind: 'capture'; from: NoteSeed }
  | { kind: 'arrange'; items: Clip[] }
  | { kind: 'imports'; file: string; page: number }
  | { kind: 'topics'; topic?: string }
  | { kind: 'output'; items: Clip[] }
  | { kind: 'guide' }
  | { kind: 'unsaved' }

export interface Room {
  store: Archive
  study: Study
  sets: Summary[]
  readers: Readers
  mode: 'reading' | 'notebook'
  show: (view?: DialogName) => void
  status: (message: string) => void
  revisit: (items: Clip[]) => void
  openOriginal: (id: string, locator: StudioLocator) => void
  leave: () => void
  leaveInMemory: () => void
  refresh: () => void
  switchTab: (view: Room['mode']) => void
  focus: Partial<Record<Side, Clip>>
  selected: Set<string>
  select: (ids: Set<string>) => void
  proof?: Audit
  report: (result?: Audit) => void
}
export const ReadingContext = createContext<Room | null>(null)
export function useRoom() {
  const room = useContext(ReadingContext)
  if (!room) throw new Error('请从科研办公打开多篇研读。')
  return room
}
