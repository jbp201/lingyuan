import type { StudioLocator } from '../../studio/contract'
import type { Work } from '../../studio/model'

export type OfficeKind = 'document' | 'sheet' | 'slides'
export interface OfficeVersion {
  id: string
  kind: OfficeKind
  revision: number
  createdAt: number
  updatedAt: number
  /** Local identity of the freshly created work, never returned to the model. */
  digest: string
}
export type OfficeLocator = Pick<StudioLocator, 'sheet' | 'row' | 'slide' | 'offset' | 'length'> & {
  column?: number
}
export interface OfficeIssue {
  severity: 'warning' | 'error'
  /** Static diagnostics only. No snippets, names, formulas, or exception details. */
  message: string
  address?: string
  locator?: OfficeLocator
}
export interface OfficeMetric {
  label: string
  value: number
  unit?: string
}
export interface OfficeReport {
  schema: 1
  version: OfficeVersion
  kind: OfficeKind
  status: 'checked' | 'attention' | 'blocked'
  bytes: number
  metrics: OfficeMetric[]
  issues: OfficeIssue[]
  errors: number
  warnings: number
  note: string
}
export interface OfficeInspection {
  /** The only value the assistant may receive. */
  text: string
  /** Local UI and verified revisit only. */
  report: OfficeReport
}
export interface OfficeChecks {
  register(runId: string, work: Work): string | undefined
  /** Local receipt only. Does not export, read a document body, or count as an inspection. */
  version(runId: string, key: string, signal: AbortSignal): Promise<OfficeVersion>
  inspect(runId: string, key: string, signal: AbortSignal): Promise<OfficeInspection>
  clear(): void
}
