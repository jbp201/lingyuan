import type { Workbook } from '../model'
import { buildPivot, type PivotResult } from './pivot'
import type { PivotRecipe } from './pivot-model'

export type PivotTask = { book: Workbook; sourceIndex: number; recipe: PivotRecipe }
export type PivotReply = { data: Omit<PivotResult, 'book' | 'recipe'> } | { error: string }

/** Small reports do not need another script. Large or cross-sheet scans are
 * isolated from scrolling and typing and released as soon as the job ends. */
export async function computePivot(task: PivotTask, signal: AbortSignal): Promise<PivotResult> {
  const { book, sourceIndex, recipe } = task
  signal.throwIfAborted()
  const local = () => buildPivot(book, sourceIndex, recipe)
  if (typeof Worker === 'undefined' || !book.sheets.some((s) => !s.pivot && s.rows.length > 1200))
    return local()
  let worker: Worker
  try {
    worker = new Worker(new URL('./pivot-worker.ts', import.meta.url), {
      type: 'module',
      name: 'Lingyuan reports',
    })
  } catch {
    return local()
  }
  // Only send the local data needed for formula evaluation. In particular
  // exclude notification templates and any other report's generated rows.
  const input: Workbook = {
    kind: 'sheet',
    active: book.active,
    sheets: book.sheets.map((s) =>
      s.pivot
        ? { name: s.name, rows: [], pivot: s.pivot }
        : { name: s.name, rows: s.rows, percentFormats: s.percentFormats },
    ),
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const fail = (reason: unknown) => {
      cleanup()
      reject(reason)
    }
    const cancel = () => fail(signal.reason ?? new Error('已停止计算。'))
    const timer = setTimeout(() => fail(new Error('报表计算耗时较长，请减少列数或缩小明细范围。')), 20_000)
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }: MessageEvent<PivotReply>) => {
      cleanup()
      if ('error' in data) reject(new Error(data.error))
      else resolve({ ...data.data, book, recipe })
    }
    worker.onerror = (event) => {
      event.preventDefault()
      fail(new Error('本机报表计算未完成，请缩小范围后重试。'))
    }
    worker.onmessageerror = () => fail(new Error('读取报表结果失败，请重试。'))
    try {
      worker.postMessage({ ...task, book: input })
    } catch (reason) {
      fail(reason)
    }
  })
}
