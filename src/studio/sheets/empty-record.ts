import type { Result } from './formula'

/** An input sheet can reserve formulas on otherwise empty rows. Inspect
 * ordinary literals first so a populated record needs no extra evaluation.
 * Only an exact empty result is blank. Never suppress errors, zero or false. */
export function emptyRecord(cells: string[], read: (offset: number) => Result) {
  if (cells.some((raw) => raw && !raw.startsWith('='))) return false
  return cells.every((raw, offset) => {
    if (!raw) return true
    const result = read(offset)
    return !result.error && result.value === ''
  })
}
