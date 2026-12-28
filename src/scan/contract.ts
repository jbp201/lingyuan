import type { Attachment, Note } from '../core/types'
import type { StudioRequest } from '../studio/contract'

export interface ScanRequest {
  id: string
  files: File[]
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
export type ProcessInput = Raster & { corners: Quad; filter: Filter }
export type Progress = { label: string; current: number; total: number }
