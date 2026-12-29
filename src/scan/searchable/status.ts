import type { Run } from './layout'

export type ProofPage = { number: number; image: Uint8Array; runs: readonly Run[] }
export type SearchReport = {
  total: number
  indexed: number
  protected: number[]
  blank: number[]
  failed: number[]
  incomplete: number[]
}

export type Decision = 'continue' | 'retry' | 'cancel' | ReadonlyMap<Run, string>
export type Review = (summary: SearchReport, signal: AbortSignal, pages?: ProofPage[]) => Promise<Decision>
export type ReviewPrompt = { summary: SearchReport; pages?: ProofPage[]; answer: (value: Decision) => void }
export type PdfStep = (index: number, total?: number, phase?: string, system?: boolean) => void
export type OutputCheck = () => void
