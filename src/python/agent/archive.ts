import { scope } from '../../core/app'
import { commitParts, readData, readParts } from '../../core/storage'
import type { RunInput, Display } from '../contracts'
import type { ResearchReport } from '../research/analysis'
import type { AnalysisMethod } from './contracts'

export interface AnalysisCard {
  id: string
  title: string
  at: number
  rows: number
  example: boolean
  method: AnalysisMethod
}
export interface AnalysisRun extends AnalysisCard {
  elapsed: number
  input: RunInput
  output: Display[]
  csvFiles: { name: string; csv: string }[]
  report?: ResearchReport
  feedback: string
  shared: boolean
}

const key = (owner: string) => 'python/analysis/v1/' + encodeURIComponent(owner)

export function current(owner: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (scope() !== owner) throw new Error('已切换账号，请在原账号查看分析结果。')
}
export function refId(reference: string) {
  const id = reference.match(/^python:([a-f0-9-]{36})$/i)?.[1]
  if (!id) throw new Error('分析项目编号无效。')
  return id
}

export async function savedAnalyses(owner: string) {
  current(owner)
  const cards = await readData<AnalysisCard[]>(key(owner), [])
  current(owner)
  return cards
}
export async function analysisRun(owner: string, reference: string) {
  const id = refId(reference)
  if (!(await savedAnalyses(owner)).some((item) => item.id === id))
    throw new Error('此分析项目已从本机移除。')
  const parts = await readParts(key(owner), [id])
  current(owner)
  return parts.get(id) as AnalysisRun
}

let pending = Promise.resolve()
function commit(owner: string, id: string, value: AnalysisRun | null, signal?: AbortSignal) {
  const store = key(owner)
  async function change() {
    current(owner, signal)
    const items = (await savedAnalyses(owner)).filter((item) => item.id !== id)
    if (value) {
      const { title, at, rows, example, method } = value
      items.unshift({ id, title, at, rows, example, method })
    }
    current(owner, signal)
    await commitParts(store, items, new Map([[id, value]]))
  }
  const save = () => (navigator.locks ? navigator.locks.request(store, change) : change())
  const next = pending.then(save)
  pending = next.catch(() => {})
  return next
}
export function saveAnalysis(owner: string, run: AnalysisRun, signal: AbortSignal) {
  return commit(owner, run.id, run, signal)
}
export function removeAnalysis(owner: string, reference: string) {
  return commit(owner, refId(reference), null)
}
