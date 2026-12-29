import type { Workbook } from '../../model'
import type { Calculate } from '../analysis'
import type { Range } from '../ranges'

export type Props = {
  book: Workbook
  evaluate: Calculate
  selection?: Range
  close: () => void
  locate: (row: number, col: number) => void
}
export type Template = 'tent' | 'badge' | 'portrait' | 'stub' | 'label'
export type Theme = 'teal' | 'blue' | 'mono'
export type Slot = 'primary' | 'secondary' | 'unit' | 'code'
export type Mapping = Record<Slot, number>
export type Layout = {
  template: Template
  landscape: boolean
  width: number
  height: number
  left: number
  top: number
  right: number
  bottom: number
  gapX: number
  gapY: number
  skip: number
  copies: number
}
export type Style = {
  title: string
  target: number
  theme: Theme
  cuts: boolean
  fold: boolean
  align: 'auto' | 'left' | 'center'
}
export type Geometry = {
  width: number
  height: number
  panel: number
  flat: number
  columns: number
  rows: number
  capacity: number
  across: number
  down: number
  right: number
  bottom: number
}
export type Field = { index: number; letter: string; title: string }
export type Spec = { area: Range; header: boolean; fields: Field[]; mapping: Mapping; digits: number }
export type Value = {
  slot: Slot
  column: number
  address: string
  display: string
  original?: string
  error?: string
  formula: boolean
}
export type Person = {
  row: number
  fields: Value[]
  name: string
  code: string
  issues: string[]
  empty: Slot[]
  duplicates: number[]
  codes: number[]
}
export type List = { items: Person[]; blank: number; totals: number; pivot?: string; range: string }
export type Placement = {
  page: number
  position: number
  col: number
  row: number
  x: number
  y: number
  person: Person
  copy: number
}
export type Plan = {
  paper: Layout
  geometry: Geometry
  pages: Placement[][]
  count: number
  people: number
}
export type Decision = { title: string; plan: Plan; style: Style }
export type Progress = (message: string) => void
export type ProofRow = { row: number; size: number; lines: number; compact: boolean }
export type Product = {
  decision: Decision
  bytes: Uint8Array
  alerts: string[]
  proof: Map<number, ProofRow>
}

export const slots: Slot[] = ['primary', 'secondary', 'unit', 'code']
export const names: Record<Slot, string> = {
  primary: '主文字',
  secondary: '副文字',
  unit: '单位或分组',
  code: '编号',
}
export const titles: Record<Template, string> = {
  tent: '折叠桌牌',
  badge: '横版胸牌',
  portrait: '竖版胸牌',
  stub: '签到凭条',
  label: '资料标签',
}
export const defaultStyle: Style = {
  title: '',
  target: 0,
  theme: 'teal',
  cuts: true,
  fold: true,
  align: 'auto',
}
export const perMM = 72 / 25.4
export const maxPages = 400
export const maxCards = 2400
export const fixed = (value: number) => String(Number(value.toFixed(3)))
