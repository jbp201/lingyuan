import type { FileSnapshot, WorkspaceProject } from '../contracts'
import type { CodeWorkspace } from '../workspace'
import { maySearch } from '../find/glob'
import { checkEdits, subscribeCheck } from './options'
import { permitted, showable, type Position, type Visibility } from './visibility'
import { categoryFor, skipped, type Checked, type Summary, type Reason } from './receipt'

const maximum = 5
const sizeLimit = 128 * 1024
const totalLimit = 384 * 1024
const positionLimit = 8
const duration = 2800
type Parsed = { ok: boolean; positions: Position[]; limited: boolean }
type Candidate = { file: FileSnapshot; category: string; known: Visibility }

/** Runs after a confirmed write. Check only its own returned snapshots.
 * Re-read by lease after parsing so stale positions are not reported. */
export async function inspectWritten(
  workspace: CodeWorkspace,
  project: WorkspaceProject,
  files: FileSnapshot[],
  visible: Map<string, Visibility>,
  signal: AbortSignal,
): Promise<Summary> {
  const count = files.length
  if (!checkEdits()) return skipped(count, 'off')
  if (signal.aborted) return skipped(count, 'stopped')
  const candidates: Candidate[] = []
  const reasons = new Set<Reason>()
  let total = 0
  for (const file of files) {
    const known = visible.get(file.path)
    const category = categoryFor(file.path)
    if (!known || !category || !maySearch(file.path) || !showable(file.path)) {
      reasons.add('format')
      continue
    }
    if (
      candidates.length >= maximum ||
      file.size > sizeLimit ||
      file.text.length > sizeLimit ||
      total + file.size > totalLimit
    ) {
      reasons.add('limit')
      continue
    }
    candidates.push({ file, category, known })
    total += file.size
  }
  if (!candidates.length) return { ...skipped(count, 'format'), reasons: [...reasons] }
  if (typeof Worker === 'undefined') return skipped(count, 'unavailable')
  const controller = new AbortController()
  const started = performance.now()
  let parser: Worker | undefined
  const cancel = () => controller.abort('stopped')
  const until = setTimeout(() => controller.abort('timeout'), duration)
  const release = subscribeCheck(() => {
    if (!checkEdits()) controller.abort('off')
  })
  signal.addEventListener('abort', cancel, { once: true })
  function guard() {
    controller.signal.throwIfAborted()
    if (performance.now() - started > duration) controller.abort('timeout')
    if (
      workspace.project?.lease !== project.lease ||
      workspace.project.id !== project.id ||
      workspace.getState().opening
    )
      controller.abort('version')
    if (signal.aborted) cancel()
    controller.signal.throwIfAborted()
  }
  function parse(file: FileSnapshot) {
    guard()
    const worker = (parser ??= new Worker(new URL('./check.worker.ts', import.meta.url), {
      type: 'module',
      name: 'Lingyuan edit syntax',
    }))
    return new Promise<Parsed>((resolve, reject) => {
      const stop = () => reject(controller.signal.reason)
      const done = () => {
        controller.signal.removeEventListener('abort', stop)
        worker.onmessage = worker.onerror = worker.onmessageerror = null
      }
      const fail = () => {
        done()
        controller.abort('unavailable')
        reject('unavailable')
      }
      controller.signal.addEventListener('abort', stop, { once: true })
      worker.onmessage = ({ data }) => {
        done()
        resolve(data)
      }
      worker.onmessageerror = fail
      worker.onerror = (e) => {
        e.preventDefault()
        fail()
      }
      worker.postMessage({ path: file.path, text: file.text })
    })
  }
  async function run(): Promise<Summary> {
    const checked: Checked[] = []
    let issues = 0
    for (const { file, known, category } of candidates) {
      const answer = await parse(file)
      guard()
      if (!answer.ok || !Array.isArray(answer.positions)) {
        reasons.add('unavailable')
        continue
      }
      const saved = await workspace.read(file.path, project.lease).catch(() => null)
      guard()
      if (
        !saved ||
        saved.path !== file.path ||
        saved.version !== file.version ||
        saved.text !== file.text
      ) {
        reasons.add('version')
        continue
      }
      const positions: Position[] = []
      if (answer.limited) reasons.add('omitted')
      for (const point of answer.positions) {
        if (positions.some((p) => p.line === point.line && p.column === point.column)) continue
        if (positions.length >= 3 || issues >= positionLimit || !permitted(file.text, point, known)) {
          reasons.add('omitted')
          continue
        }
        positions.push({ line: point.line, column: point.column })
        issues++
      }
      checked.push({ path: file.path, category, positions })
    }
    guard()
    return {
      status: issues ? 'issues' : !checked.length ? 'skipped' : reasons.size ? 'partial' : 'checked',
      checked: checked.length,
      issues,
      skipped: count - checked.length,
      files: checked,
      reasons: reasons.size ? [...reasons] : undefined,
    }
  }
  try {
    // A stalled platform read must not hold a completed write open.
    return await Promise.race([
      run(),
      new Promise<Summary>((resolve) => {
        const end = () => resolve(skipped(count, controller.signal.reason))
        if (controller.signal.aborted) end()
        else controller.signal.addEventListener('abort', end, { once: true })
      }),
    ])
  } catch {
    return skipped(count, controller.signal.aborted ? controller.signal.reason : 'unavailable')
  } finally {
    release()
    clearTimeout(until)
    signal.removeEventListener('abort', cancel)
    parser?.terminate()
  }
}
