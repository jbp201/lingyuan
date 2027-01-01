import type { SourceFile } from '../contracts'
import type { Issue } from '../syntax'

export type Scope = 'file' | 'project'
export const inFolder = (path: string, folder: string) =>
  folder === '.' ? !path.includes('/') : path.startsWith(folder + '/')
export const supported = (name: string) => /\.(?:[cm]?[tj]s|[tj]sx)$/i.test(name)
export interface Findings {
  issues: Issue[]
  count: number
  truncated: boolean
  notes: string[]
}
export type AtSymbol = 'definition' | 'references' | 'hover' | 'implementation'
export type SymbolMode = 'outline' | 'project' | AtSymbol | 'rename'
export const savedInsight = (mode: string) => mode === 'hover' || mode === 'implementation'
export const followImports = (mode: string) => mode === 'definition' || mode === 'hover'
export type SymbolPoint = { line: number; column: number }
export type LookupPoint = { symbol?: string; line?: number; column?: number }
export type SymbolQuery =
  | { mode: 'project'; search: string }
  | ({ mode: AtSymbol } & SymbolPoint)
  | { mode: AtSymbol; lookup: LookupPoint }
  | ({ mode: 'rename'; keepAliases: boolean; verify?: { name: string; selected: string[] } } & SymbolPoint)

export interface SymbolSpot extends SymbolPoint {
  path: string
  /** UTF-16 offsets in the same normalized text used by CodeMirror and TypeScript. */
  start: number
  length: number
  name: string
  snippet: string
  offset: number
  kind?: string
  container?: string
  depth?: number
  role?: 'definition' | 'alias' | 'read' | 'write' | 'hover' | 'implementation'
  /** Populated only by the local dialog. Never included in tool output. */
  savedVersion?: string
  prefix?: string
  suffix?: string
}
export const spotKey = (s: Pick<SymbolSpot, 'path' | 'start' | 'length'>) =>
  s.path + ':' + s.start + ':' + s.length
export interface RenameCheck {
  warnings: string[]
  issues: Issue[]
  // Positions are in the proposed text, including any earlier edits on that line.
  conflicts: { row: SymbolSpot; existing: boolean; before: string; after: string }[]
}
export type TypeHint = {
  signature: string
  documentation?: string
  tags?: string[]
  limited?: boolean
}
export interface Symbols {
  mode: SymbolMode
  name: string
  kind?: string
  rows: SymbolSpot[]
  notes: string[]
  count: number
  truncated: boolean
  /** An identifier may be declared by another global script outside the import tree. */
  unbound?: boolean
  limitedConfig?: boolean
  alternate?: boolean
  localOnly?: boolean
  ambiguous?: boolean
  hover?: TypeHint
  checked?: RenameCheck
}
export type AliasTable = { root: string; rules: [string, string[]][] }
export type ModuleCandidate = { name: string; parameters: string }
export type Task =
  | { kind: 'aliases'; source: SourceFile }
  | { kind: 'transpile'; source: SourceFile; module?: boolean; suggest?: boolean }
  | { kind: 'outline'; source: SourceFile }
  | {
      kind: 'inspect'
      scope: Scope
      active: string
      changed: SourceFile[]
      removed: string[]
      available: string[]
      probe?: boolean
      query?: SymbolQuery
    }
export type Reply =
  | { kind: 'aliases'; table: AliasTable }
  | { kind: 'failure'; reason: string }
  | { kind: 'unavailable'; reason: string }
  | { kind: 'imports'; paths: string[] }
  | { kind: 'resolved' }
  | { kind: 'script'; source: string; imports?: string[]; functions?: ModuleCandidate[] }
  | { kind: 'report'; findings: Findings }
  | { kind: 'symbols'; result: Symbols }
