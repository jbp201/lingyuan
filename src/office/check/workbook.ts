import type { Workbook } from '../../studio/model'
import { writeWorkbook } from '../../studio/sheets/excel'
import { calculator, portableFormula, rawAtom } from '../../studio/sheets/formula'
import { address, parseAddress } from '../../studio/sheets/delimited'
import { checkWorkbook } from '../../studio/sheets/generated/check'
import { excelNames } from '../../studio/sheets/generated/native'
import { cellFormat } from '../../studio/sheets/generated/types'
import { isPercentFormat } from '../../studio/sheets/percent'
import { BookCells, percentCell, sameValue } from './cells'
import { Package, type Checkpoint } from './parts'
import { Findings, cellAt } from './report'
import { reviewTotals } from './totals'

export async function inspectWorkbook(
  book: Workbook,
  out: Findings,
  step: Checkpoint,
  signal: AbortSignal,
) {
  const calculate = calculator(book)
  if (book.sheets.some((s) => s.generated)) {
    const audit = checkWorkbook(book, true, signal, calculate)
    for (const f of audit.findings) {
      const at = cellAt(f.sheet, f.row, f.column)
      if (f.severity === 'error') {
        if (/^循环引用/.test(f.detail)) out.flag('cycle', at)
        else if (/超出已有|找不到本工作簿|失效引用/.test(f.detail)) out.flag('ref', at)
        else out.flag('fault', at)
      } else if (/空白当成/.test(f.detail)) out.flag('blankRef', at)
      else if (/预留/.test(f.detail)) out.flag('spareRows', at)
      else if (/等号/.test(f.detail)) out.flag('notation', at)
      else if (/年月日/.test(f.detail)) out.flag('date', at)
      else if (/没有百分号/.test(f.detail)) out.flag('percentUnit', at)
      else if (/按文字保留/.test(f.detail)) out.flag('typedNumber', at)
      else out.flag('source', at)
    }
    out.omitted(
      audit.errors - audit.findings.filter((x) => x.severity === 'error').length,
      audit.warnings - audit.findings.filter((x) => x.severity === 'warning').length,
    )
  }
  await step()
  const bytes = await writeWorkbook(book)
  out.bytes = bytes.byteLength
  await step()
  await readSpreadsheet(book, bytes, out, step, calculate)
}

/** Formula addresses and source/cache correspondence are checked in the
 * actual XLSX. No workbook formulas from the package are evaluated. */
export async function readSpreadsheet(
  book: Workbook,
  bytes: Uint8Array,
  out: Findings,
  step: Checkpoint,
  calculate = calculator(book),
) {
  const file = new BookCells(new Package(bytes))
  // Mixed and generated workbooks already receive the full pre-export audit.
  const plain = !book.sheets.some((sheet) => sheet.generated)
  const count = file.names.length
  if (count !== book.sheets.length) out.flag('count')
  let cells = 0,
    formulas = 0,
    caches = 0,
    kept = 0,
    percent = 0,
    frozen = 0
  for (const [i, sheet] of book.sheets.entries()) {
    await step()
    if (i >= count) break
    const at = cellAt(i, 0, 0)
    if (file.names[i] !== sheet.name) out.flag('changed', at)
    const data = file.sheet(i)
    for (const cell of data.cells.values()) if (cell.formula !== undefined) formulas++
    if (data.frozen) frozen++
    else out.flag('freeze', at)
    for (const row of data.tall) {
      if (row >= 0 && row < sheet.rows.length) out.flag('highRow', cellAt(i, row, 0))
    }
    const generated = !!sheet.generated && !sheet.pivot
    if (generated) reviewTotals(sheet, i, data.cells, out)
    for (const [y, row] of sheet.rows.entries()) {
      if ((y & 63) === 0) await step()
      for (const [x, raw] of row.entries()) {
        if (!raw) continue
        const ref = address(y, x),
          cell = data.cells.get(ref),
          place = cellAt(i, y, x)
        if (!cell) {
          out.flag('missing', place)
          continue
        }
        data.cells.delete(ref)
        cells++
        const result = calculate(y, x, i)
        const isFormula = raw.startsWith('=')
        const expression = isFormula && !result.error ? portableFormula(raw, book, generated) : null
        if (cell.error) {
          out.flag('fault', place)
          continue
        }
        if (expression) {
          if (
            cell.formula === undefined ||
            cell.formula !== (generated ? excelNames(expression, true) : expression)
          ) {
            out.flag('formula', place)
            continue
          }
          if (!sameValue(cell.value, result.value ?? 0)) out.flag('cache', place)
          else caches++
        } else {
          if (cell.formula !== undefined) {
            out.flag('formula', place)
            continue
          }
          if (isFormula) {
            // Only upgrade a text fallback for a locally supported formula
            // and a definite calculator error. Quoted text never enters here.
            const code = plain && result.error && portableFormula(raw, book) ? result.value : undefined
            if (code === '#CYCLE!') out.flag('cycleText', place)
            else if (code === '#REF!') out.flag('refText', place)
            else if (code === '#DIV/0!') out.flag('divideText', place)
            else out.flag('notation', place)
          }
          const expected = isFormula ? raw : generated ? result.value : rawAtom(raw)
          if (!sameValue(cell.value, expected ?? undefined)) out.flag('scores', place)
          else if (typeof expected === 'string' && /^0\d+$/.test(expected)) kept++
        }
        if (typeof cell.value === 'number') {
          const format = generated ? cellFormat(sheet, y, x, cell.value) : sheet.percentFormats?.[ref]
          const wantPercent =
            isPercentFormat(format) || (!generated && !format && !isFormula && raw.trim().endsWith('%'))
          if (percentCell(cell)) percent++
          if (
            wantPercent !== percentCell(cell) ||
            (format?.startsWith('yyyy-') && !cell.format?.toLowerCase().includes('yy')) ||
            (generated && format !== 'General' && cell.format !== format)
          )
            out.flag('style', place)
        }
      }
    }
    for (const [ref, cell] of data.cells) {
      if (cell.formula === undefined && cell.value === undefined && !cell.error) continue
      const point = parseAddress(ref)
      const loc = point && point[0] < sheet.rows.length ? cellAt(i, ...point) : at
      out.flag(cell.formula === undefined ? 'changed' : 'formula', loc)
    }
  }
  out.count('工作表', count)
  out.count('比对单元格', cells)
  out.count('原生公式', formulas)
  out.count('缓存一致', caches)
  out.count('冻结表头', frozen)
  if (percent) out.count('百分比格式', percent, ' 格')
  if (kept) out.count('保留前导零', kept, ' 格')
  if (!cells) out.flag('empty')
}
