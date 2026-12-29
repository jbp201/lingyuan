import type { Workbook, Worksheet } from '../../model'
import { address } from '../delimited'
import { rawAtom } from '../formula'
import { readSheetSource } from './input'
import {
  checkWorkbook,
  columnMap,
  position,
  recordCounts,
  reminders,
  requireChecked,
  type CheckResult,
} from './check'
import { cellFormat, describeColumn, generatedAtom, totalLine } from './types'

export interface PreparedWorkbook {
  book: Workbook
  notices: string[]
  inspection: CheckResult
}

export function formatGenerated(sheet: Worksheet, previous?: Worksheet) {
  const { rows } = sheet
  const touched: number[] = []
  const columns = (rows[0] || []).map((header, x) => {
    const old = previous?.generated?.columns[x]
    if (old && previous?.rows[0]?.[x] === header) return old
    touched.push(x)
    return describeColumn(
      header,
      rows.slice(1).map((r) => r[x]),
    )
  })
  if (!columns.length) return
  sheet.generated = { version: 1, columns }
  if (previous && sheet.percentFormats) sheet.percentFormats = { ...sheet.percentFormats }
  for (let y = 1; y < rows.length; y++)
    for (const x of touched) {
      if (previous && sheet.percentFormats) delete sheet.percentFormats[address(y, x)]
      const raw = rows[y][x]
      if (!raw) continue
      if (columns[x].kind === 'percent' || /[%％]$/.test(raw.trim())) {
        const value = generatedAtom(sheet, y, x, raw, rawAtom)
        const fmt = cellFormat(sheet, y, x, typeof value === 'number' ? value : 0)
        if (fmt.endsWith('%')) {
          sheet.percentFormats ??= {}
          sheet.percentFormats[address(y, x)] = fmt
        }
      }
    }
}

/** Reclassify only an edited header. Do not alter raw values in existing
 * rows, and never modify the sheet retained by the undo history. */
export function refreshHeader(previous: Worksheet, next: Worksheet) {
  if (!next.generated || previous.rows[0] === next.rows[0]) return next
  const copy = { ...next }
  formatGenerated(copy, previous)
  return copy
}

function ensureRequestedFormulas(book: Workbook, summary: CheckResult, request: string) {
  const avoid =
    /(?:不需要|不用|不要|不写|去掉|禁止|无须|无需|不含|不能|没有)(?:含有|包含|使用|有|自动|生成|计算|任何|的){0,4}公式/g
  const need = request.replace(avoid, '')
  if (need !== request && summary.formulas && /(?:不含|去掉|禁止|不要|不能).{0,6}公式/.test(request))
    throw Error('用户明确要求不带公式，请按要求提供静态结果。如需展示公式原文，请在等号前加英文单引号。')
  if (
    !/(?:有|含|包含|保留|写入|带|计算|内置|使用|用|提供|需要|添加|原生|写好|加上)\s*(?:可编辑的?|自动计算的?|Excel\s*)?公式|(?:可|能|支持)[^，。；！？\n]{0,12}(?:复算|重算|联动)(?:的?公式)?|原生公式|公式(?:必须|需要|应当|要)(?:可|能|自动|联动)|自动(?:求和|计算|汇总)|修改.+(?:跟随|联动|重算)|live formulas?/i.test(
      need,
    )
  )
    return
  if (!summary.formulas)
    throw Error(
      '用户要求可复算的公式，当前只有静态值，尚未交付。请在结果列使用等号开头的原生公式，并按首行列名核对引用。' +
        columnMap(book.sheets[0]),
    )
  for (const [index, s] of book.sheets.entries()) {
    const x = s.rows[0].findIndex((name) => /小计|行金额/.test(name))
    if (x < 0) continue
    for (const [row, line] of s.rows.entries()) {
      if (!row || !line.some((v) => v.trim()) || line[x]?.startsWith('=')) continue
      const total = totalLine(line)
      const expected = total
        ? /(?:合计|总计)/.test(need)
        : /(?:每行|逐行|各行|每项|每笔).{0,9}(?:小计|行金额)/.test(need)
      if (expected)
        throw Error(
          position(book, { sheet: index, row, column: x }) +
            ' 需要可复算的' +
            (total ? '合计' : '小计') +
            '，请按实际输入列提供公式。' +
            columnMap(s, x),
        )
    }
  }
}

/** prepare() may show the input verbatim to the user. No formula is run in
 * this phase, including the formulas we must refuse before asking to save. */
export function prepareWorkbook(
  text: string,
  request = '',
  signal?: AbortSignal,
  title = '',
): PreparedWorkbook {
  signal?.throwIfAborted()
  const { sheets, notices } = readSheetSource(text, false, title)
  // Explicitly requested formula examples remain escaped text, even when
  // their notation would otherwise be a supported local expression.
  const literal =
    /公式(?:原文)?(?:全部|均|都)?(?:按|作为|当作|仅作)(?:普通|纯)?(?:文[本字]|字符串)|(?:不要|禁止|无需|不得|不)(?:运行|执行|计算|求值)(?:任何)?公式|只(?:看|展示|显示|列出)公式原文/.test(
      request,
    )
  if (literal) {
    let protectedCells = 0
    for (const sheet of sheets)
      for (const row of sheet.rows)
        for (const [x, cell] of row.entries())
          if (cell.startsWith('=')) {
            row[x] = "'" + cell
            protectedCells++
          }
    if (protectedCells) notices.push('按要求将 ' + protectedCells + ' 个公式保留为普通文字，未执行。')
  }
  for (const sheet of sheets) formatGenerated(sheet)
  const book: Workbook = { kind: 'sheet', sheets, active: 0 }
  const inspection = checkWorkbook(book, false, signal)
  requireChecked(book, inspection)
  if (!literal) ensureRequestedFormulas(book, inspection, request)
  return { book, inspection, notices }
}

/** Calculate only after authorization. Office export checks the actual
 * edited data again, so an old successful receipt never approves new code. */
export function confirmWorkbook(prepared: PreparedWorkbook, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const { book } = prepared
  const inspection = checkWorkbook(book, true, signal)
  requireChecked(book, inspection)
  return { book, inspection, notices: [...prepared.notices, ...reminders(book, inspection)] }
}
export function describeWorkbook(p: PreparedWorkbook) {
  return p.book.sheets.length + ' 张工作表，' + p.inspection.formulas + ' 个公式'
}
export function workbookReview(p: PreparedWorkbook, text: string) {
  const rows = p.book.sheets
    .slice(0, 6)
    .map(
      (s, i) =>
        s.name +
        '　' +
        recordCounts(s) +
        '，' +
        s.rows[0].length +
        ' 列，' +
        p.inspection.counts[i] +
        ' 个公式',
    )
  return [...rows, ...p.notices, ...reminders(p.book, p.inspection), '输入原文', text].join('\n\n')
}
