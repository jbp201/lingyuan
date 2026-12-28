import { delimited, readDelimited } from '../../studio/sheets/delimited'
import { maxBytes, dataset, readTables, type Dataset } from '../data'
import { current } from './archive'
import { maxFields, maxName } from './context'
import type { AnalysisAttachment } from './contracts'

export type SelectedSheet = Dataset & { formulaErrors?: number[] }

export async function fromFile(file: File) {
  if (!/\.(?:xlsx|csv|tsv)$/i.test(file.name)) throw new Error('请选择 CSV、TSV 或 XLSX 文件。')
  if (file.size > 12 * 1024 * 1024) throw new Error('请选择 12 MiB 以内的文件。')
  return readTables([{ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }])
}
export async function fromWorkbook(owner: string, id: string) {
  current(owner)
  const [{ flushStudioItem, loadWork }, { calculator, display }] = await Promise.all([
    import('../../studio/library'),
    import('../../studio/sheets/formula'),
  ])
  current(owner)
  await flushStudioItem(id, owner)
  current(owner)
  const { content } = await loadWork(id, owner)
  current(owner)
  if (content.kind !== 'sheet') throw new Error('请选择一份已保存的工作簿。')
  const calculate = calculator(content)
  const tables: SelectedSheet[] = []
  for (const [index, sheet] of content.sheets.entries()) {
    if (sheet.rows.length < 2) continue
    const formulaErrors: number[] = []
    const rows = sheet.rows.map((line, r) =>
      line.map((raw, c) => {
        if (raw.startsWith("'")) return raw.slice(1)
        if (!raw.startsWith('=') && !raw.trim().endsWith('%')) return raw
        const result = calculate(r, c, index)
        if (result.error) formulaErrors[c] = (formulaErrors[c] ?? 0) + 1
        return typeof result.value === 'number' ? String(result.value) : display(result.value)
      }),
    )
    if (!rows.some((row) => row.some((v) => v.trim()))) continue
    const table = { ...dataset(sheet.name, rows), formulaErrors }
    if (index === content.active) tables.unshift(table)
    else tables.push(table)
  }
  if (!tables.length) throw new Error('这份工作簿未找到表头和数据行。')
  return tables
}

export function checkNames(names: string[]) {
  if (!names.length || names.length > maxFields) return '请选择 1 到 ' + maxFields + ' 列。'
  if (names.some((name) => !name || name.length > maxName || /\p{Cc}/u.test(name)))
    return '每个列名请填写 1 到 ' + maxName + ' 个普通字符。'
  if (new Set(names).size !== names.length) return '所选列名需互不相同，请修改重名的列。'
  return ''
}
export function chosenFile(
  owner: string,
  table: Dataset,
  indices: number[],
  names: string[],
  shared: boolean,
  example: boolean,
): AnalysisAttachment {
  current(owner)
  const issue = checkNames(names)
  if (issue) throw new Error(issue)
  const rows = readDelimited(table.csv, ',').slice(1)
  if (!rows.length) throw new Error('该表只有标题，没有可分析的数据行。')
  if (rows.length !== table.rows)
    throw new Error('表尾存在无法区分的空白行，请保留对象编号列或先整理表尾。')
  const values = rows.map((row) => indices.map((i) => row[i] ?? ''))
  const csv = delimited([names, ...values])
  if (csv.includes('\0')) throw new Error('所选列含空字符，请另存为 UTF-8 CSV。')
  const size = new TextEncoder().encode(csv).byteLength
  if (size > maxBytes) throw new Error('所选数据超过 8 MiB，请减少行列。')
  return {
    id: crypto.randomUUID(),
    kind: 'file',
    name: table.name,
    size,
    analysis: {
      version: 1,
      scope: owner,
      rows: rows.length,
      columns: names,
      csv,
      shareSummary: shared,
      example,
    },
  }
}
