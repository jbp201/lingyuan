import type { SourceFile } from '../contracts'

export type Point = { line: number; column: number }
export type Part = Point & {
  name: string
  kind: string
  owner?: string
  top: boolean
  start: number
  startColumn: number
  end: number
  endColumn: number
}
export type Edge = Point & {
  to: string
  kind: 'import' | 'type' | 'reexport' | 'require'
}
export type Unit = {
  path: string
  lines: number
  parts: Part[]
  edges: Edge[]
  external: number
  dynamic: number
  limited: boolean
  broken: boolean
  width?: number
}
export type Batch = {
  inventory?: string[]
  files: SourceFile[]
  line?: number
  term?: string
}
export type Graph = {
  units: Map<string, Unit>
  versions: Map<string, string>
  total: number
  partial: boolean
  scopeOnly: boolean
  drafts: boolean
}
// One run only. No file texts, readers, workspaces or syntax trees.
export type ScanMemo = { names?: string; graph?: Graph; term?: string }
export type Role =
  | 'module'
  | 'scope'
  | 'section'
  | 'imports'
  | 'incoming'
  | 'testImport'
  | 'testCandidate'
  | 'candidate'
  | 'focus'
export type Row = Point & {
  path: string
  role: Role
  name?: string
  kind?: string
  owner?: string
  length?: number
  range?: [number, number]
  via?: number
  read?: { startLine: number; endLine: number; startColumn?: number }
  imports?: number
  importers?: number
  lines?: number
}
export type Result = {
  center?: string
  rows: Row[]
  notes: string[]
  partial: boolean
}
export const labels: Record<Role, string> = {
  focus: '查询行',
  module: '模块',
  scope: '所属范围',
  section: '文件声明',
  imports: '引入的模块',
  incoming: '引入当前文件',
  testImport: '引入本文件的测试',
  testCandidate: '按名称匹配的测试候选',
  candidate: '匹配位置',
}
