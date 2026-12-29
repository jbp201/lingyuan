import { uid, type Workbook, type Worksheet } from '../model'
import { maxCells, sheetName } from './delimited'
import { validPivot, type PivotDefinition, type PivotRecipe, type PivotField } from './pivot-model'
import type { PivotResult } from './pivot'

export function sourceIndex(book: Workbook, pivot: PivotDefinition) {
  return book.sheets.findIndex((sheet) => sheet.sheetId === pivot.sourceId && !sheet.pivot)
}
export function reportStatus(book: Workbook, pivot: PivotDefinition) {
  if (sourceIndex(book, pivot) < 0) return '来源已移除'
  if (pivot.modified) return '报表有手动修改'
  if (pivot.stale) return '数据已变更，待刷新'
  return '已汇总 ' + pivot.records.toLocaleString('zh-CN') + ' 条'
}

/** A user edit of the output turns on overwrite protection. Changes to the
 * actual source or any referenced formula sheet invalidate only its reports. */
function invalidate(sheet: Worksheet, sourceId: string | undefined): Worksheet {
  const pivot = sheet.pivot
  if (!pivot || pivot.stale || !sourceId || !pivot.dependencies.includes(sourceId)) return sheet
  return { ...sheet, pivot: { ...pivot, stale: true } }
}
export function editWorksheet(book: Workbook, next: Worksheet): Workbook {
  const old = book.sheets[book.active]
  if (old.pivot) next = { ...next, pivot: { ...old.pivot, modified: true } }
  return {
    ...book,
    sheets: book.sheets.map((sheet, i) => (i === book.active ? next : invalidate(sheet, old.sheetId))),
  }
}
export function removeWorksheet(book: Workbook): Workbook {
  const gone = book.sheets[book.active]
  return {
    ...book,
    active: Math.max(0, book.active - 1),
    sheets: book.sheets.filter((_, i) => i !== book.active).map((sheet) => invalidate(sheet, gone.sheetId)),
  }
}
export function renamedSource(sheet: Worksheet, sourceId: string | undefined, name: string) {
  if (!sheet.pivot || sheet.pivot.sourceId !== sourceId) return sheet.pivot
  return { ...sheet.pivot, sourceName: name }
}
export function detachPivot(book: Workbook): Workbook {
  const sheet = book.sheets[book.active]
  if (!sheet.pivot) return book
  const next = { ...sheet }
  delete next.pivot
  return { ...book, sheets: book.sheets.map((s, i) => (i === book.active ? next : s)) }
}
export function copyPage(sheet: Worksheet, sheets: Worksheet[]): Worksheet {
  return {
    ...sheet,
    sheetId: sheet.sheetId ? uid() : undefined,
    name: sheetName(sheet.name.slice(0, 28) + ' 副本', sheets),
    rows: sheet.rows.map((line) => line.slice()),
    percentFormats: sheet.percentFormats && { ...sheet.percentFormats },
  }
}

function capacity(book: Workbook, result: PivotResult, replace: number | undefined) {
  if (replace === undefined && book.sheets.length >= 48)
    return '工作簿已达到 48 张表上限。可直接导出单独报表。'
  let remaining = maxCells
  book.sheets.forEach((sheet, i) => {
    if (i !== replace) for (const line of sheet.rows) remaining -= line.length
  })
  const required = result.rows.length * result.rows[0].length
  if (required > remaining)
    return (
      '报表需要 ' +
      required.toLocaleString('zh-CN') +
      ' 格，工作簿可用 ' +
      remaining.toLocaleString('zh-CN') +
      ' 格。可减少字段或只导出报表。'
    )
  return ''
}

export type Destination = { target?: number; name: string; overwrite: boolean }
export function destinationIssue(book: Workbook, result: PivotResult, destination: Destination) {
  const { target, name, overwrite } = destination
  if (result.book !== book) return '工作簿已变化，请重新预览。'
  const existing = target === undefined ? undefined : book.sheets[target]
  if (target !== undefined && (!existing?.pivot || target === result.sourceIndex))
    return '原报表已变化，请另存为新报表。'
  if (existing?.pivot?.modified && !overwrite) return '原报表含手动修改。默认保留原表，也可确认后覆盖。'
  if (existing && existing.name !== name) return '刷新时保留原报表名称。请使用工作表重命名功能改名。'
  if (
    !name ||
    sheetName(
      name,
      book.sheets.filter((_, i) => i !== target),
    ) !== name
  )
    return '请输入唯一的报表名称，最多 31 个字符，不含 \\ / ? * : [ ]。'
  return capacity(book, result, target)
}

/** The workbook and its links are replaced together in one undoable change.
 * No source rows, detail lists or temporary accumulator state are persisted. */
export function applyPivot(book: Workbook, result: PivotResult, destination: Destination): Workbook {
  const problem = destinationIssue(book, result, destination)
  if (problem) throw new Error(problem)
  const sheets = book.sheets.slice()
  const dependencies = result.dependencies.map((index) => {
    const sheet = sheets[index]
    if (!sheet || sheet.pivot) throw new Error('数据来源已变化，请重新预览。')
    const sheetId = sheet.sheetId ?? uid()
    if (!sheet.sheetId) sheets[index] = { ...sheet, sheetId }
    return sheetId
  })
  const source = sheets[result.sourceIndex]
  const target = destination.target ?? sheets.length
  const prior = sheets[target]
  const sheetId = prior?.sheetId ?? uid()
  const pivot: PivotDefinition = {
    version: 1,
    sourceId: source.sheetId!,
    sourceName: source.name,
    dependencies,
    recipe: {
      ...result.recipe,
      range: {
        ...result.recipe.range,
        bottom: result.recipe.extend ? result.end : result.recipe.range.bottom,
      },
    },
    builtAt: Date.now(),
    records: result.details.length,
    layout: result.layout,
  }
  if (!validPivot(pivot, sheetId)) throw new Error('无法保存报表设置，请检查数据来源和字段。')
  sheets[target] = {
    name: destination.name,
    sheetId,
    pivot,
    rows: result.rows,
    percentFormats: result.percentFormats,
    ...(prior?.message !== undefined ? { message: prior.message } : {}),
  }
  return { ...book, sheets, active: target }
}

/** A narrow export boundary. Do not pass the source workbook, recipe,
 * filter settings or unselected source columns to the Excel writer. */
export function publicReport(result: PivotResult, name: string) {
  return {
    name: sheetName(name || '透视报表'),
    rows: result.rows,
    percentFormats: result.percentFormats,
    layout: result.layout,
    dimensions: result.dimensions,
  }
}

/** Explicit allowlist when copying settings between works. Even additional
 * metadata on a restored work is never spread into the receiving workbook. */
export function layoutOnly(recipe: PivotRecipe, current: PivotRecipe): PivotRecipe {
  const field = ({ column, header }: PivotField) => ({ column, header })
  const axis = recipe.columns
  return {
    range: { ...current.range },
    extend: current.extend,
    rows: recipe.rows.map(field),
    columns: axis && {
      field: field(axis.field),
      period: axis.period,
      yearField: axis.yearField && field(axis.yearField),
    },
    metrics: recipe.metrics.map((item) => ({
      op: item.op,
      format: item.format,
      label: item.label,
      field: item.field && field(item.field),
      denominator: item.denominator && field(item.denominator),
    })),
    filters: [],
    order: recipe.order,
    groupTotals: recipe.groupTotals,
    rowTotals: recipe.rowTotals,
    columnTotals: recipe.columnTotals,
    carryLabels: recipe.carryLabels,
    excludeSummaries: recipe.excludeSummaries,
  }
}
