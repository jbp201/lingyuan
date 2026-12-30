import type { Attachment, Note } from '../core/types'
import type { StudioRequest } from '../studio/contract'

export interface ScanRequest {
  id: string
  files: File[]
  /** Keep a separate camera batch out of an unrelated open scan. */
  fresh?: boolean
}

export interface ScanProps {
  scope: string
  request?: ScanRequest | null
  onConsumed?: (id: string) => void
  openStudio: (request: Omit<StudioRequest, 'id'>) => void
  saveNote: (note: Pick<Note, 'title' | 'content' | 'tags' | 'source'>) => void | Promise<void>
  askChat: (prompt: string, attachments: Attachment[]) => void
}

export type Point = { x: number; y: number }
/** Points use the corrected page, with both axes normalized to 0…1. */
export type Mask = { kind: 'mask'; from: Point; to: Point }
export type Ink = { kind: 'ink'; color: string; width: number; points: Point[] }
export type ScanMark = Mask | Ink
export type Quad = [Point, Point, Point, Point]
export type Rotation = 0 | 1 | 2 | 3
export type Filter = 'original' | 'paper' | 'gray' | 'mono'
export type Paper = 'a4' | 'letter' | 'image'
export interface Adjustment {
  corners: Quad
  rotation: Rotation
  filter: Filter
}
export interface ScanPage extends Adjustment {
  id: string
  /** Only set when the user explicitly adds a bundled practice page. */
  practice?: true
  name: string
  type: string
  parts: number
  width: number
  height: number
  thumb: string
  detected?: Quad
  text: string
  textFor?: string
  edited?: boolean
  marks?: ScanMark[]
  markRevision?: string
  maskRevision?: string
  textMask?: string
}
export interface ScanBook {
  id: string
  title: string
  updated: number
  pages: ScanPage[]
  selected?: string
}
export interface Shelf {
  active: string
  books: ScanBook[]
}
export interface Raster {
  width: number
  height: number
  pixels: Uint8ClampedArray<ArrayBuffer>
}
export type ProcessInput = Raster & { corners: Quad; filter: Filter; masks?: Mask[] }
export type Progress = { label: string; current: number; total: number; system?: boolean }
