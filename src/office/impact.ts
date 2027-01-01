import type { Workbook } from '../studio/model'
import { address } from '../studio/sheets/delimited'
import { calculator, portableFormula } from '../studio/sheets/formula'

export type FormulaImpact = {
  errors: number
  rows: { sheet: number; cell: string; code: string }[]
  incomplete: boolean
}

// A selected-range edit still produces a complete local copy. Limit this
// extra pass, and keep positions and error codes inside the local preview.
// The model does not receive any original or recalculated cell contents.
export function formulaImpact(before: Workbook, after: Workbook): FormulaImpact {
  const impact: FormulaImpact = { errors: 0, rows: [], incomplete: false }
  let reads = 0,
    expressions = 0,
    nonempty = 0
  const bounded = () => {
    if (++reads > 240000) {
      impact.incomplete = true
      throw Error('自动核对达到本机预算。')
    }
  }
  const prior = calculator(before, bounded)
  const next = calculator(after, bounded)
  for (const [s, sheet] of after.sheets.entries()) {
    const old = before.sheets[s]
    for (const [r, row] of sheet.rows.entries()) {
      for (const [c, raw] of row.entries()) {
        if (!raw) continue
        if (++nonempty > 50000) return { ...impact, incomplete: true }
        if (!raw.startsWith('=') || raw !== old?.rows[r]?.[c]) continue
        if (++expressions > 8000) return { ...impact, incomplete: true }
        const now = next(r, c, s)
        if (impact.incomplete) return impact
        if (now.error && now.value === '#LIMIT!') return { ...impact, incomplete: true }
        if (!now.error) continue
        const code = String(now.value)
        if (!['#DIV/0!', '#VALUE!', '#NUM!', '#REF!', '#CYCLE!', '#N/A'].includes(code)) continue
        if (!portableFormula(raw, after, !!sheet.generated)) continue
        const previous = prior(r, c, s)
        if (impact.incomplete) return impact
        if (previous.error) continue
        impact.errors++
        if (impact.rows.length < 12) impact.rows.push({ sheet: s + 1, cell: address(r, c), code })
      }
    }
  }
  return impact
}
