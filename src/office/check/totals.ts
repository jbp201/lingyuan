import type { Worksheet } from '../../studio/model'
import { address } from '../../studio/sheets/delimited'
import { totalLine } from '../../studio/sheets/generated/types'
import { parseFormula, type Formula } from '../../studio/sheets/syntax'
import { offsetFormula } from '../../studio/sheets/ranges'
import type { ExportCell } from './cells'
import { cellAt, type Findings } from './report'

const finalLabel = /^(?:总?合计|总计|总额|累计|总和|合计金额|总人数|汇总|grandtotal|total)[:：]?$/i
const resultHeader =
  /(?:金额|总价|总额|小计|合计|总分|得分|利润|费用|成本|完成率|占比|税额|售价|余额|amount|total|score|cost)/i

/** Only warn about a single missing boundary record in a final,
 * uninterrupted group of numeric detail cells. Nested subtotals, formula
 * combinations, separate groups and intentionally reserved rows are out. */
function edge(tree: Formula, x: number, last: number) {
  if (tree.kind !== 'call' || tree.fn !== 'SUM' || tree.args.length !== 1) return false
  const area = tree.args[0]
  if (
    area.kind !== 'range' ||
    area.from.sheet ||
    area.to.sheet ||
    area.from.at[1] !== x ||
    area.to.at[1] !== x
  )
    return false
  const [a, b] = [area.from.at[0], area.to.at[0]].sort((m, n) => m - n)
  return (a === 1 && b === last - 2) || (a === 2 && b === last - 1)
}

/** A narrowly scoped same-row arithmetic pattern, not a formula evaluator.
 * Do not infer formulas for conditional, grouped, or incompletely filled rows. */
function inputs(node: Formula, row: number, columns: Set<number>): boolean {
  if (node.kind === 'ref' && !node.sheet && node.at[0] === row) {
    columns.add(node.at[1])
    return true
  }
  if (node.kind === 'literal') return typeof node.value === 'number'
  if (node.kind === 'binary' && ['+', '-', '*', '/'].includes(node.op))
    return inputs(node.left, row, columns) && inputs(node.right, row, columns)
  return false
}
export function reviewTotals(
  sheet: Worksheet,
  index: number,
  cells: Map<string, ExportCell>,
  out: Findings,
) {
  const rows = sheet.rows
  if (rows.length < 4) return
  const detail = rows.map(
    (line, i) =>
      i > 0 &&
      !totalLine(line) &&
      !/(?:小计|合计|总计|汇总|subtotal|grand\s*total)[:：]?\s*$/i.test(
        line.find((v) => v?.trim()) ?? '',
      ) &&
      line.filter((v) => v?.trim()).length >= 2,
  )
  const last = rows.length - 1
  const label = rows[last].find((x) => x.trim())?.replace(/\s/g, '') ?? ''
  const plain = finalLabel.test(label) && last >= 4 && detail.slice(1, last).every(Boolean)
  const get = (y: number, x: number) => cells.get(address(y, x))
  for (const [x, heading] of rows[0].entries()) {
    const sum = plain && get(last, x)?.formula
    if (sum) {
      try {
        if (
          edge(parseFormula('=' + sum), x, last) &&
          rows.slice(1, last).every((_, i) => {
            const item = get(i + 1, x)
            return (
              typeof item?.value === 'number' &&
              !/\b(?:SUM|SUBTOTAL|AVERAGE|AGGREGATE)\s*\(/i.test(item.formula ?? '')
            )
          })
        )
          out.flag('sumEdge', cellAt(index, last, x))
      } catch {
        /* Unsupported references are covered by the main formula check. */
      }
    }
    if (!x || !resultHeader.test(heading)) continue
    for (let y = 2; y < last; y++) {
      if (!detail[y - 1] || !detail[y] || !detail[y + 1]) continue
      if ([y - 1, y, y + 1].some((n) => !String(get(n, 0)?.value ?? '').trim())) continue
      const here = get(y, x)
      if (
        here?.formula !== undefined ||
        here?.error ||
        (here?.value !== undefined && typeof here.value !== 'number')
      )
        continue
      const before = get(y - 1, x)?.formula,
        after = get(y + 1, x)?.formula
      if (!before || !after || before === after) continue
      try {
        const pattern = offsetFormula('=' + before, 1, 0)
        if (pattern !== offsetFormula('=' + after, -1, 0)) continue
        const used = new Set<number>()
        if (!inputs(parseFormula(pattern), y, used) || used.size < 2 || used.has(x)) continue
        if ([...used].some((col) => [y - 1, y, y + 1].some((n) => typeof get(n, col)?.value !== 'number')))
          continue
        out.flag(here?.value === undefined ? 'missingFormula' : 'fixedResult', cellAt(index, y, x))
      } catch {
        /* A non-comparable formula says nothing about its neighbours. */
      }
    }
  }
}
