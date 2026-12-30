import type { PythonFile } from './contracts'
import { checkDimensions, delimited, readDelimited, widthOf } from '../studio/sheets/delimited'
import { checkZip, decodeText } from '../studio/ingest'

export interface Dataset {
  name: string
  csv: string
  columns: string[]
  numeric: string[]
  rows: number
  missing: number
  preview: string[][]
}
export const maxBytes = 8 * 1024 * 1024
export const accept = '.xlsx,.csv,.tsv,.txt'
export const readRows = (data: Dataset) => readDelimited(data.csv, ',').slice(1)
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function baseName(raw: string) {
  return (
    raw
      .trim()
      .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
      .replace(/^[ .]+|[ .]+$/g, '')
      .slice(0, 78) || '数据'
  )
}

function unique(name: string, names: Set<string>) {
  let next = name
  for (let n = 2; names.has(next); n++) next = name + '_' + n
  names.add(next)
  return next
}

export function dataset(name: string, rows: string[][]): Dataset {
  const width = widthOf(rows)
  if (!width || !rows.length) throw new Error('文件中没有可分析的表格。')
  checkDimensions(rows.length, width, rows.length * width)
  const used = new Set<string>()
  const columns = Array.from({ length: width }, (_, i) =>
    unique(rows[0][i]?.trim() || '列' + (i + 1), used),
  )
  const numbers = columns.map(() => 0)
  const count = columns.map(() => 0)
  let missing = 0
  const values = rows.slice(1).map((line) =>
    columns.map((_, i) => {
      const field = line[i] ?? ''
      if (!field.trim()) missing++
      else {
        count[i]++
        if (Number.isFinite(Number(field))) numbers[i]++
      }
      return field
    }),
  )
  const numeric = columns.filter((_, i) => count[i] > 0 && numbers[i] === count[i])
  return {
    name: baseName(name.replace(/\.csv$/i, '')) + '.csv',
    columns,
    numeric,
    rows: values.length,
    missing,
    csv: delimited([columns, ...values]),
    preview: values.slice(0, 8),
  }
}

export function combine(before: Dataset[], adding: Dataset[]) {
  const result = [...before]
  for (const data of adding) {
    let name = data.name
    for (let n = 2; result.some((row) => row.name.toLowerCase() === name.toLowerCase()); n++) {
      name = data.name.replace(/\.csv$/i, '') + '_' + n + '.csv'
    }
    result.push({ ...data, name })
  }
  const total = result.reduce((n, file) => n + new TextEncoder().encode(file.csv).length, 0)
  if (result.length > 12 || total > maxBytes) throw new Error('一次分析最多可使用 12 张表和 8 MiB 数据。')
  return result
}

function textValue(value: unknown): string {
  if (value == null) return ''
  if (value instanceof Date) return value.toISOString().replace(/T00:00:00\.000Z$/, '')
  if (typeof value === 'object') {
    if ('result' in value) return textValue(value.result)
    if ('richText' in value && Array.isArray(value.richText))
      return value.richText.map((item) => item.text).join('')
    if ('text' in value) return String(value.text)
    if ('error' in value) return String(value.error)
    return ''
  }
  return String(value)
}

export async function filesFrom(picked: File[]) {
  if (picked.reduce((size, file) => size + file.size, 0) > 20 * 1024 * 1024)
    throw new Error('一次导入的文件不能超过 20 MiB。')
  return Promise.all(
    picked.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
  )
}

export async function readTables(files: PythonFile[]): Promise<Dataset[]> {
  const result: Dataset[] = []
  if (files.length > 12 || files.reduce((sum, item) => sum + item.bytes.byteLength, 0) > 12 * 1024 * 1024)
    throw new Error('请选择不超过 12 个、总共 12 MiB 以内的本机文件。')
  for (const { name, bytes } of files) {
    const base = baseName(name.replace(/\.[^.]+$/, ''))
    if (/\.xlsx$/i.test(name)) {
      checkZip(bytes)
      const { default: Excel } = await import('exceljs')
      const workbook = new Excel.Workbook()
      await workbook.xlsx.load(Uint8Array.from(bytes).buffer)
      let cells = 0
      const sheets = workbook.worksheets.filter(
        (tab) => tab.state === 'visible' && tab.rowCount && tab.columnCount,
      )
      if (!sheets.length) throw new Error('工作簿中没有可读取的可见工作表。')
      for (const sheet of sheets) {
        cells += sheet.rowCount * sheet.columnCount
        checkDimensions(sheet.rowCount, sheet.columnCount, cells)
        const rows: string[][] = []
        sheet.eachRow((row, index) => {
          while (rows.length < index) rows.push([])
          row.eachCell((cell, number) => {
            if (cell.isMerged && cell.master.address !== cell.address) return
            const value = cell.value
            if (cell.formula && cell.result === undefined)
              throw new Error(
                '工作表 ' +
                  sheet.name +
                  ' 的 ' +
                  cell.address +
                  ' 缺少公式缓存结果，请先重新计算并保存，或导出 CSV。',
              )
            rows[index - 1][number - 1] = textValue(value)
          })
        })
        result.push(dataset(sheets.length === 1 ? base : base + '_' + sheet.name, rows))
      }
    } else if (/\.(?:csv|tsv|txt)$/i.test(name)) {
      result.push(dataset(base, readDelimited(decodeText(bytes), /\.tsv$/i.test(name) ? '\t' : undefined)))
    } else throw new Error('请选择 CSV、TSV 或 XLSX 工作簿。')
  }
  return combine([], result)
}

export function tableFile(name: string, rows: string[][]): PythonFile {
  const csv = delimited(rows, ',', true)
  return {
    name: baseName(name.replace(/\.csv$/i, '')) + '.csv',
    bytes: new TextEncoder().encode('\uFEFF' + csv),
  }
}

export function checkedCsv(file: PythonFile) {
  return tableFile(file.name, readDelimited(decodeText(file.bytes)))
}

export async function workbookFile(file: PythonFile) {
  const { writeWorkbook } = await import('../studio/sheets/excel')
  const rows = readDelimited(decodeText(checkedCsv(file).bytes))
  const bytes = await writeWorkbook({ kind: 'sheet', sheets: [{ name: '分析结果', rows }], active: 0 })
  return { name: baseName(file.name.replace(/\.csv$/i, '')) + '.xlsx', bytes }
}

export function exampleData() {
  const rows = [['周次', '组别', '剂量', '观测值', '用时']]
  const a = [16.8, 18.4, 20.7, 19.8, 22.9, 25.5, 24.3, 28.6, 27.9, 30.8, 32.2, 31.9]
  const b = [17.4, 17.9, 18.1, 20.9, 21.2, 19.6, 22.3, 21.4, 24.6, 23.8, 24.9, 25.2]
  for (let i = 0; i < a.length; i++) {
    rows.push([i + 1, 'A 组', (i + 1) * 5, a[i], 21 - i * 0.4].map(String))
    rows.push([i + 1, 'B 组', (i + 1) * 5, b[i], 23 - i * 0.2].map(String))
  }
  return dataset('示例 · 观测记录', rows)
}
