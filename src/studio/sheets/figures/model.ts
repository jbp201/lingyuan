import type { Workbook } from '../../model'
import type { Calculate } from '../analysis'
import type { Range } from '../ranges'

export interface FigureProps {
  book: Workbook
  evaluate: Calculate
  selection?: Range
  close: () => void
  locate: (row: number, col: number) => void
}

export type Kind = 'line' | 'columns' | 'bars' | 'scatter'
export type Interpretation = 'auto' | 'raw' | 'fraction' | 'points'
export type Style = 'contrast' | 'mono'
export type UnitMode = 'auto' | 'custom' | 'omit'
export const labels: Record<Kind, string> = {
  line: '折线图',
  columns: '柱状图',
  bars: '条形图',
  scatter: '散点图',
}
export const modes: Record<Interpretation, string> = {
  auto: '按单元格格式',
  raw: '按存储值，50% 显示 0.5',
  fraction: '普通数转百分比，0.5 显示 50%',
  points: '普通数已是百分数，50 显示 50%',
}
export const maxSeries = 6

export interface Field {
  col: number
  letter: string
  name: string
  label: string
  unit: string
}
export type Columns = {
  area: Range
  header: boolean
  fields: Field[]
  category: number
  metrics: number[]
  spread: Record<number, number>
}
export type Reading = {
  row: number
  col: number
  address: string
  raw: string
  display: string
  numeric?: number
  percent?: boolean
  unit?: string
  converted?: boolean
  issue?: '空白' | '文本' | '日期' | '逻辑值' | '错误'
  detail?: string
}
export interface RecordRow {
  row: number
  key: Reading
  cells: Reading[]
  total: boolean
  errors: (Reading | undefined)[]
}
export type Series = { col: number; name: string; uncertainty?: Field }
export type DataSource = {
  name: string
  range: string
  fields: Columns
  key: Field
  metrics: Field[]
  records: RecordRow[]
  pivot?: string
  stale: boolean
}
export type AxisRules = {
  interpretation: Interpretation
  unit: string
  unitMode: UnitMode
  title: string
}
export type Rules = {
  kind: Kind
  excluded: boolean
  completeOnly: boolean
  x: AxisRules
  y: AxisRules
  names: Record<number, string>
  measure: string
  spreadScale: 'ask' | 'fraction' | 'points'
}
export type Presentation = {
  title: string
  caption: string
  origin: boolean
  paper: 85 | 135 | 175
  typeSize: 8 | 9 | 10
  style: Style
  grid: boolean
  legend: 'top' | 'bottom' | 'off'
  categoryLabels: 'auto' | 'full' | 'rows'
  markers: boolean
  dataLabels: boolean
  zero: boolean
  minimum: string
  maximum: string
  decimals: 'auto' | '0' | '1' | '2' | '3' | '4'
}
export const axisDefaults = (): AxisRules => ({
  interpretation: 'auto',
  title: '',
  unit: '',
  unitMode: 'auto',
})
export function defaultRules(): Rules {
  return {
    kind: 'line',
    excluded: true,
    completeOnly: false,
    x: axisDefaults(),
    y: axisDefaults(),
    names: {},
    measure: '',
    spreadScale: 'ask',
  }
}
export function defaultStyle(): Presentation {
  return {
    title: '',
    caption: '',
    origin: false,
    paper: 135,
    typeSize: 9,
    style: 'contrast',
    grid: true,
    legend: 'top',
    categoryLabels: 'auto',
    markers: true,
    dataLabels: false,
    zero: false,
    minimum: '',
    maximum: '',
    decimals: 'auto',
  }
}
export type UnitInfo = { percent: boolean; unit: string; title: string }
export type Spread = { amount: number; low: number; high: number }
export type SpreadRead = { cell: Reading; reason?: string; extent?: Spread }
export type RowData = {
  row: number
  label: string
  x: number
  values: (number | null)[]
  spread: (Spread | undefined)[]
}
export type Audit = {
  source: RecordRow
  point?: RowData
  reason?: string
  fallback?: boolean
  review?: (SpreadRead | undefined)[]
}
export type Data = {
  kind: Kind
  series: Series[]
  rows: RowData[]
  x: UnitInfo
  y: UnitInfo
  origin: string
  errorNote?: string
}
export type Findings = {
  audit: Audit[]
  data?: Data
  issues: string[]
  notices: string[]
  skippedTotals: number
  omitted: number
  blanks: number
  errors: number
  converted: number
  points: number
  fallback: number
}
