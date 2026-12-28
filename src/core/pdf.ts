import { create } from 'zustand'
import type { Work } from '../studio/model'

export type PdfSource = { kind: 'office'; work: Work } | { kind: 'text'; title: string; text: string }
type Request = { id: string; source: PdfSource }
export const usePrint = create<{ request?: Request }>(() => ({}))
export const openPdfExport = (source: PdfSource) =>
  usePrint.setState({ request: { id: crypto.randomUUID(), source } })
export const closePdfExport = () => usePrint.setState({ request: undefined })
window.addEventListener('lingyuan:scope-leave', closePdfExport)
