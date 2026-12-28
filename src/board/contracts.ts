import type { StudioProps, StudioRequest } from '../studio/contract'

export type BoardTemplate =
  'research' | 'mind' | 'process' | 'architecture' | 'gantt' | 'timeline' | 'blank'

export interface BoardRequest {
  /** Identifies a single delivery. To open a saved board, set itemId. */
  id: string
  itemId?: string
  title?: string
  text?: string
  template?: BoardTemplate
}

export interface BoardProps {
  scope: string
  request?: BoardRequest | null
  onConsumed?: (id: string) => void
  saveFile?: StudioProps['saveFile']
  generate?: StudioProps['generate']
  openStudio?: (request: Omit<StudioRequest, 'id'>) => void
}

export interface Point {
  x: number
  y: number
}
export interface Bounds extends Point {
  w: number
  h: number
}
export type Layout = 'free' | 'mind' | 'horizontal' | 'vertical' | 'grid' | 'timeline' | 'gantt'
export type Theme = 'iris' | 'ocean' | 'copper' | 'forest' | 'mono' | 'midnight'
export type Shape = 'card' | 'pill' | 'diamond' | 'ellipse' | 'note' | 'database' | 'text'
export type Fill = 'solid' | 'soft' | 'paper'
export type Routing = 'curve' | 'elbow' | 'line'
export type Arrow = 'end' | 'both' | 'none'
export type Unit = 'day' | 'week' | 'month'

/** Periods are 1-based and progress is a percentage. */
export interface Span {
  start: number
  duration: number
  progress: number
}
export interface DiagramNode extends Point {
  id: string
  label: string
  detail: string
  shape: Shape
  fill: Fill
  tone: number
  width: number
  group?: string
  span?: Span
}
export interface DiagramEdge {
  id: string
  from: string
  to: string
  label: string
  routing: Routing
  arrow: Arrow
  dashed: boolean
}
export interface DiagramGroup {
  id: string
  label: string
  tone: number
}

export interface BoardData {
  format: 'lingyuan.board'
  version: 1
  title: string
  layout: Layout
  theme: Theme
  nodes: DiagramNode[]
  edges: DiagramEdge[]
  groups: DiagramGroup[]
  calendar: { origin: string; unit: Unit }
}

export interface BoardSummary {
  id: string
  title: string
  updated: number
  nodes: number
  edges: number
  theme: Theme
  layout: Layout
}

export interface BoardProject {
  id: string
  revision: number
  data: BoardData
}

export type Choice = { nodes: string[]; edge?: string; group?: string }
