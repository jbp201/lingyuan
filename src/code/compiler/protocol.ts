import type { SourceFile } from '../contracts'
import type { Issue } from '../syntax'

export type Scope = 'file' | 'project'
export const supported = (name: string) => /\.(?:[cm]?[tj]s|[tj]sx)$/i.test(name)
export interface Findings {
  issues: Issue[]
  count: number
  truncated: boolean
  notes: string[]
}
export type Task =
  | { kind: 'transpile'; source: SourceFile }
  | {
      kind: 'inspect'
      scope: Scope
      active: string
      changed: SourceFile[]
      removed: string[]
      available: string[]
    }
export type Reply =
  | { kind: 'failure'; reason: string }
  | { kind: 'imports'; paths: string[] }
  | { kind: 'script'; source: string }
  | { kind: 'report'; findings: Findings }
