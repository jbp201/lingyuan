export interface PythonFile {
  name: string
  bytes: Uint8Array
}
export interface PythonRequest {
  id: string
  title?: string
  code?: string
  files?: PythonFile[]
}
export interface PythonStudioProps {
  scope: string
  saveFile: (name: string, mime: string, bytes: Uint8Array) => Promise<void>
  ask: (prompt: string) => void
  request?: PythonRequest
  onConsumed?: () => void
  openTable?: (file: PythonFile) => void | Promise<void>
  openReport?: (title: string, markdown: string) => void
}

export type Field = string | number | boolean | null
export type FigureKind = 'line' | 'bar' | 'scatter' | 'histogram' | 'dots' | 'paired'
export interface DataView {
  type: 'table'
  title: string
  columns: string[]
  rows: Field[][]
  total: number
  file?: string
}
export interface Figure {
  type: 'figure'
  title: string
  kind: FigureKind
  xTitle: string
  yTitle: string
  labels: (number | string)[]
  series: { name: string; values: (number | null)[] }[]
  guide?: [number, number]
}
export type Display = Figure | DataView
export interface RunInput {
  source: string
  standardOnly?: boolean
  stdin: string
  datasets: { name: string; csv: string }[]
  params: Record<string, string | number | boolean>
  filename: string
  lineOffset?: number
}
export interface RunSummary {
  output: Display[]
  files: PythonFile[]
  variables: { name: string; type: string; value: string }[]
  elapsed: number
  error?: { message: string; line?: number }
}
export interface Progress {
  stage?: string
  stdout?: string
  stderr?: string
}
