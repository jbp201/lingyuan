import { withoutFence, type Workbook, type Worksheet } from '../model'

export const maxRows = 10000
export const maxCols = 200
export const maxCells = 250000

export function checkDimensions(rows: number, cols: number, cells: number): void {
  if (rows > maxRows || cols > maxCols || cells > maxCells) {
    throw new Error('工作簿过大。请分成每表不超过 1 万行、200 列、整本不超过 25 万格的文件。')
  }
}

export function columnName(index: number): string {
  let result = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    result = String.fromCharCode(65 + ((n - 1) % 26)) + result
  }
  return result
}

export function columnIndex(name: string): number {
  let index = 0
  for (const ch of name.toUpperCase()) index = index * 26 + ch.charCodeAt(0) - 64
  return index - 1
}

export function address(row: number, col: number): string {
  return columnName(col) + (row + 1)
}

export function parseAddress(text: string): [number, number] | null {
  const found = /^\$?([a-z]{1,3})\$?([1-9]\d{0,5})$/i.exec(text.trim())
  if (!found) return null
  return [Number(found[2]) - 1, columnIndex(found[1])]
}

export function widthOf(rows: string[][]): number {
  return rows.reduce((max, row) => Math.max(max, row.length), 0)
}

export function readDelimited(raw: string, delimiter?: string): string[][] {
  const input = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!input) return []
  const first = input.split('\n', 1)[0].replace(/"(?:[^"]|"")*"/g, '')
  const separator =
    delimiter ?? (first.includes('\t') ? '\t' : !first.includes(',') && first.includes(';') ? ';' : ',')
  const rows: string[][] = []
  let row: string[] = []
  let quoted = false
  let field = ''
  let cells = 0
  function finishCell() {
    row.push(field)
    field = ''
    checkDimensions(rows.length + 1, row.length, ++cells)
  }
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (char === '"') {
      if (quoted && input[i + 1] === '"') {
        field += '"'
        i++
      } else if (quoted || !field) quoted = !quoted
      else field += char
    } else if (!quoted && char === separator) finishCell()
    else if (!quoted && char === '\n') {
      finishCell()
      rows.push(row)
      row = []
    } else field += char
  }
  if (quoted) throw new Error('文件中有未闭合的双引号，请检查分隔符和换行。')
  if (field || row.length || !input.endsWith('\n')) {
    finishCell()
    rows.push(row)
  }
  return rows
}

export function splitTableRow(raw: string): string[] {
  return raw
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/g)
    .map((cell) =>
      cell
        .trim()
        .replace(/\\\|/g, '|')
        .replace(/<br\s*\/?>/gi, '\n'),
    )
}

export function parseTable(text: string): string[][] {
  const input = withoutFence(text)
  const lines = input.split(/\r?\n/)
  const headerAt = lines.findIndex(
    (line, index) =>
      index > 0 && line.includes('|') && splitTableRow(line).every((cell) => /^:?-{3,}:?$/.test(cell)),
  )
  if (headerAt > 0) {
    const rows = [splitTableRow(lines[headerAt - 1])]
    for (let i = headerAt + 1; i < lines.length && lines[i].includes('|'); i++) {
      rows.push(splitTableRow(lines[i]))
    }
    checkDimensions(
      rows.length,
      widthOf(rows),
      rows.reduce((n, row) => n + row.length, 0),
    )
    return rows
  }
  return readDelimited(input.trimEnd())
}

export function delimited(rows: string[][], sep = ',', spreadsheetSafe = false): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value =
            spreadsheetSafe &&
            /^\s*[=+\-@]/.test(cell) &&
            !Number.isFinite(Number(cell)) &&
            !/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%$/.test(cell)
              ? "'" + cell
              : cell
          return (row.length === 1 && value === '') || value.includes(sep) || /["\r\n]/.test(value)
            ? '"' + value.replace(/"/g, '""') + '"'
            : value
        })
        .join(sep),
    )
    .join('\r\n')
}

export function sheetName(name: string, used: readonly Worksheet[] = []): string {
  const clean =
    name
      .replace(/[\\/?*:[\]]/g, ' ')
      .replace(/^'+|'+$/g, '')
      .trim()
      .slice(0, 31) || '工作表'
  let candidate = clean
  for (let n = 2; used.some((sheet) => sheet.name.toLowerCase() === candidate.toLowerCase()); n++) {
    const suffix = ' ' + n
    candidate = clean.slice(0, 31 - suffix.length) + suffix
  }
  return candidate
}

export function workbookFromText(text: string): Workbook {
  return { kind: 'sheet', active: 0, sheets: [{ name: '工作表 1', rows: parseTable(text) }] }
}

export function writeCells(
  sheet: Worksheet,
  startRow: number,
  startCol: number,
  cells: string[][],
): Worksheet {
  checkDimensions(startRow + cells.length, startCol + widthOf(cells), 0)
  const rows = sheet.rows.slice()
  let formats = sheet.percentFormats
  for (let y = 0; y < cells.length; y++) {
    const target = startRow + y
    while (rows.length <= target) rows.push([])
    const line = [...rows[target]]
    while (line.length < startCol) line.push('')
    for (let x = 0; x < cells[y].length; x++) {
      const value = cells[y][x]
      line[startCol + x] = value
      if (!value && formats) {
        const key = address(target, startCol + x)
        if (formats[key]) {
          if (formats === sheet.percentFormats) formats = { ...formats }
          delete formats[key]
        }
      }
    }
    rows[target] = line
  }
  checkDimensions(
    rows.length,
    widthOf(rows),
    rows.reduce((sum, line) => sum + line.length, 0),
  )
  return { ...sheet, rows, percentFormats: formats }
}
