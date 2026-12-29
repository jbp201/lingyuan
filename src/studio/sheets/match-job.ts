import type { Workbook } from '../model'
import { compareTables, type Report } from './match-engine'
import type { MatchInput } from './match-model'
import { assembleResult, type Delivery } from './match-output'
import { cellsIn } from './ranges'

export type MatchTask = { kind: 'compare'; input: MatchInput } | ({ kind: 'deliver' } & Delivery)
export type MatchReply = { result: Report | Workbook } | { error: string }

function snapshot(input: MatchInput): MatchInput {
  const minimal = (source: Workbook): Workbook => ({
    kind: 'sheet',
    active: source.active,
    sheets: source.sheets.map((s) => ({
      name: s.name,
      rows: s.rows,
      percentFormats: s.percentFormats,
      pivot: s.pivot,
    })),
  })
  // Formula evaluation needs access to cross-sheet references. Avoid
  // cloning unrelated message templates or cloning the same book twice.
  const a = minimal(input.left.book)
  const b = input.left.book === input.right.book ? a : minimal(input.right.book)
  return { left: { ...input.left, book: a }, right: { ...input.right, book: b }, plan: input.plan }
}
export function executeMatch(task: MatchTask) {
  return task.kind === 'compare' ? compareTables(task.input) : assembleResult(task)
}
export function runMatch(task: { kind: 'compare'; input: MatchInput }, signal: AbortSignal): Promise<Report>
export function runMatch(task: { kind: 'deliver' } & Delivery, signal: AbortSignal): Promise<Workbook>
export async function runMatch(task: MatchTask, signal: AbortSignal): Promise<Report | Workbook> {
  signal.throwIfAborted()
  if (task.kind === 'deliver' && task.product === 'summary') return executeMatch(task)
  const { left, right } = task.input
  const small =
    cellsIn(left.range) + cellsIn(right.range) < 12000 &&
    left.range.bottom - left.range.top < 800 &&
    right.range.bottom - right.range.top < 800 &&
    [left, right].every((source) => source.book.sheets.every((sheet) => sheet.rows.length <= 1200))
  if (small || typeof Worker === 'undefined') return executeMatch(task)
  let worker: Worker
  try {
    worker = new Worker(new URL('./match-worker.ts', import.meta.url), {
      type: 'module',
      name: 'Lingyuan table matching',
    })
  } catch {
    return executeMatch(task)
  }
  return new Promise((resolve, reject) => {
    const dispose = () => {
      signal.removeEventListener('abort', cancel)
      clearTimeout(timer)
      worker.terminate()
    }
    function fail(reason: unknown) {
      dispose()
      reject(reason)
    }
    const cancel = () => fail(signal.reason ?? new Error('已停止核对。'))
    const timer = setTimeout(() => fail(new Error('核对耗时较长，请缩小明细范围后重试。')), 25000)
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }: MessageEvent<MatchReply>) => {
      dispose()
      if ('error' in data) reject(new Error(data.error))
      else resolve(data.result)
    }
    worker.onerror = (e) => {
      e.preventDefault()
      fail(new Error('未完成本机核对，请缩小范围后重试。'))
    }
    worker.onmessageerror = () => fail(new Error('无法读取核对结果，请重试。'))
    try {
      worker.postMessage({ ...task, input: snapshot(task.input) })
    } catch (e) {
      fail(e)
    }
  })
}
