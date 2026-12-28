import type { Attachment } from '../../core/types'

/** An explicit, immutable selection on this one user message. Never place csv in material.text. */
export type AnalysisTable = {
  version: 1
  scope: string
  columns: string[]
  rows: number
  csv: string
  shareSummary: boolean
  example?: boolean
}
export type AnalysisAttachment = Attachment & { analysis: AnalysisTable }
export interface AnalysisPickerProps {
  scope: string
  close: () => void
  choose: (file: AnalysisAttachment) => void
  file?: File
  workbookId?: string
}
export interface AnalysisResultProps {
  scope: string
  reference: string
}
export type AnalysisMethod = 'summary' | 'clean' | 'paired' | 'welch' | 'regression'
