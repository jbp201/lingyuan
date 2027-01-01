import type { ChatEntry } from '../../core/types'
import type { Checkpoint } from '../contracts'
import { categoryFor, reasons, type Checked, type Reason, type Summary } from './receipt'

const small = (n: unknown, max: number): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max
const coordinate = (n: unknown) => small(n, 131073) && n >= 1

function parse(text: string | undefined, row: Checkpoint) {
  if (!text || text.length > 4096) return
  try {
    const { checkpoint, saved, savedCount, syntax } = JSON.parse(text)
    if (
      checkpoint !== row.id ||
      !syntax ||
      typeof syntax !== 'object' ||
      !['off', 'unfinished', 'issues', 'checked', 'skipped', 'partial'].includes(syntax.status) ||
      !small(syntax.issues, 8)
    )
      return
    if (savedCount !== undefined && savedCount !== row.paths.length) return
    if (saved !== undefined && (!Array.isArray(saved) || saved.some((name, i) => name !== row.paths[i])))
      return
    if (syntax.checked === undefined) {
      if (savedCount !== row.paths.length) return
      return {
        checked: 0,
        issues: syntax.issues,
        skipped: 0,
        status: syntax.status,
        reasons: ['budget'],
      } as Summary
    }
    if (
      !small(syntax.checked, 5) ||
      !small(syntax.skipped, 30) ||
      syntax.checked + syntax.skipped !== row.paths.length
    )
      return
    if (syntax.files) {
      if (!Array.isArray(syntax.files) || syntax.files.length > syntax.checked) return
      const seen = new Set()
      let count = 0
      for (const file of syntax.files) {
        if (
          !row.paths.includes(file.path) ||
          seen.has(file.path) ||
          file.category !== categoryFor(file.path) ||
          !Array.isArray(file.positions) ||
          file.positions.length > 3
        )
          return
        for (const point of file.positions) if (!coordinate(point.line) || !coordinate(point.column)) return
        count += file.positions.length
        seen.add(file.path)
      }
      if (count > syntax.issues) return
    }
    if (
      syntax.reasons &&
      (!Array.isArray(syntax.reasons) ||
        syntax.reasons.length > 12 ||
        syntax.reasons.some(
          (reason: unknown) => typeof reason !== 'string' || !Object.hasOwn(reasons, reason),
        ))
    )
      return
    return syntax as Summary
  } catch {
    return
  }
}

export type CheckedFile = Checked & { id: string }

/** The run's newest retained checkpoint for each path owns its summary.
 * Never revive positions from an older, superseded or reverted edit. */
export function recorded(entry: ChatEntry, rows: Checkpoint[]) {
  const audit = new Map(
    entry.steps
      ?.filter(
        (step) =>
          step.name === 'edit_files' &&
          step.risk === 'write' &&
          step.status === 'success' &&
          step.decision === 'allowed' &&
          step.reference,
      )
      .map((s) => [s.reference, s]),
  )
  const seen = new Set<string>(),
    notes = new Set<Reason>()
  const files: CheckedFile[] = []
  let checked = 0,
    issues = 0,
    skipped = 0,
    batches = 0
  for (const row of rows) {
    if (row.runId !== entry.id) continue
    const paths = row.paths.filter((path) => {
      const id = path.toLowerCase()
      if (seen.has(id)) return false
      seen.add(id)
      return !row.pending && !row.undone && !row.undonePaths?.includes(path)
    })
    if (!paths.length) continue
    const summary = parse(audit.get(row.id)?.result, row)
    if (!summary) continue
    batches++
    const shown = (summary.files ?? []).filter((f) => paths.includes(f.path))
    for (const file of shown) files.push({ ...file, id: row.id })
    const complete = paths.length === row.paths.length
    checked += complete ? summary.checked : shown.length
    issues += complete ? summary.issues : shown.reduce((n, file) => n + file.positions.length, 0)
    skipped += complete ? summary.skipped : paths.length - shown.length
    for (const reason of summary.reasons ?? []) notes.add(reason)
  }
  return batches ? { checked, issues, skipped, notes: [...notes], files } : undefined
}
