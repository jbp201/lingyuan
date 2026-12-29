import { address, checkDimensions, readDelimited, sheetName, splitTableRow, widthOf } from '../delimited'
import type { Worksheet } from '../../model'

export type SheetSource = { sheets: Worksheet[]; notices: string[] }
const heading = /^(?:#{1,4}\s+(.+)|(?:工作表|sheet)\s*[\d一二三四五六七八九十]*\s*[：:-]\s*(.+)|【(.+)】)$/i
const fence = /^(`{3,}|~{3,})\s*([a-z0-9_-]*)(?:\s+(.+))?$/i
const trimTitle = (s: string) =>
  s
    .trim()
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .replace(/^#{1,4}\s+/, '')
    .replace(/^(?:工作表|sheet)\s*[\d一二三四五六七八九十]*\s*[：:-]\s*/i, '')
    .trim()
const cleanCell = (s: string) =>
  s.trim().replace(/^(?:`([^`]+)`|\*\*([^*]+)\*\*)$/u, (_m, code, strong) => code ?? strong)
const divider = (line: string | undefined) =>
  !!line?.includes('|') && splitTableRow(line).every((t) => /^:?-+:?$/.test(t))

function delimiter(header: string, format = '') {
  if (format === 'tsv' && header.includes('\t')) return '\t'
  const raw = header.replace(/"(?:[^"]|"")*"/g, '')
  if (raw.includes('\t')) return '\t'
  if (raw.includes(';') && !raw.includes(',')) return ';'
  if (raw.includes(',')) return ','
  return ''
}

/** Only quote complete *unquoted* formula fields that contain a comma
 * inside parentheses. Normal CSV, including quoted newlines and escaped
 * double quotes, is still decoded by the workbench's own reader. */
function quoteFormulas(input: string, separator: string) {
  if (separator === '\t' || !input.includes('=')) return input
  let output = '',
    position = 0
  while (position < input.length) {
    const start = position
    let quoted = '',
      level = 0
    const formula = input[start] === '='
    if (input[start] === '"') {
      quoted = '"'
      position++
    }
    for (; position < input.length; position++) {
      const c = input[position]
      if (quoted) {
        if (c === quoted) {
          if (input[position + 1] === quoted) position++
          else quoted = ''
        }
      } else if (c === '\n' || (c === separator && !level)) break
      else if (formula) {
        if (c === '"' || c === "'") quoted = c
        else if (c === '(') level++
        else if (c === ')') level = Math.max(0, level - 1)
      }
    }
    const field = input.slice(start, position)
    output += formula ? '"' + field.replaceAll('"', '""') + '"' : field
    if (position < input.length) output += input[position++]
  }
  return output
}

function multiline(line: string, separator: string, open: boolean) {
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== '"') continue
    if (open && line[i + 1] === '"') {
      i++
      continue
    }
    if (open || i === 0 || line[i - 1] === separator) open = !open
  }
  return open
}

function value(input: unknown): string {
  if (input === null || input === undefined) return ''
  if (typeof input === 'string' || typeof input === 'boolean') return String(input)
  if (typeof input === 'number' && Number.isFinite(input)) {
    if (Number.isInteger(input) && !Number.isSafeInteger(input))
      throw Error('较长编号请用带引号的文本填写，避免丢失精度。')
    return String(input)
  }
  throw Error('单元格需为文字、数值、布尔值或留空。公式以等号开头，按文字提供。')
}

/** Parsing and preview are data-only operations. They never evaluate formulas. */
export function readSheetSource(raw: string, recover = false, defaultName = ''): SheetSource {
  if (typeof raw !== 'string' || !raw.trim()) throw Error('工作簿正文为空，请提供带表头的数据。')
  if (raw.length > 128000) throw Error('一次最多生成 128000 字，请按表拆分。')
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF\uFFFE\uFFFF]/u.test(raw))
    throw Error('工作簿包含不可写入 Excel 的字符，请改用纯文本表格。')
  const sheets: Worksheet[] = [],
    notices: string[] = []
  let total = 0,
    ignored = 0,
    pending = '',
    inferred = false
  const add = (matrix: string[][], proposed = pending) => {
    if (sheets.length >= 48) throw Error('工作表不能超过 48 张。')
    const original = trimTitle(proposed) || '工作表 ' + (sheets.length + 1)
    if (!sheets.length && !trimTitle(proposed)) inferred = true
    const name = sheetName(original.replace(/[\p{Cc}\p{Cf}]/gu, ' '))
      .replace(/['\uD800-\uDBFF]+$/u, '')
      .trim()
    if (!name || /^history$/i.test(name)) throw Error('请更换工作表名称「' + original + '」。')
    if (sheets.some((s) => s.name.toLowerCase() === name.toLowerCase()))
      throw Error('工作表「' + name + '」重名，请为每个表指定独立名称。')
    if (name !== original) notices.push('工作表名称已按 Excel 限制调整为「' + name + '」。')
    if (!matrix.length || !matrix[0].some((v) => v.trim()))
      throw Error('「' + name + '」的第一行需要列名。')
    const width = matrix[0].length
    const wrong = matrix.findIndex((row) => row.length > width)
    if (wrong >= 0)
      throw Error(
        '「' +
          name +
          '」第 ' +
          (wrong + 1) +
          ' 行有 ' +
          matrix[wrong].length +
          ' 列，表头只有 ' +
          width +
          ' 列。请核对分隔符，CSV 中含逗号的字段需要双引号。',
      )
    if (!width || widthOf(matrix) !== width) throw Error('请检查「' + name + '」的表头列数。')
    total += matrix.length * width
    checkDimensions(matrix.length, width, total)
    const rows = matrix.map((row, r) =>
      Array.from({ length: width }, (_, c) => {
        const cell = row[c] ?? ''
        if (cell.length > 32767)
          throw Error(name + '!' + address(r, c) + ' 超过 Excel 每格 32767 字的上限。')
        return cell
      }),
    )
    sheets.push({ name, rows })
    pending = ''
  }
  const json = (source: string) => {
    let book: unknown
    try {
      book = JSON.parse(source.trim())
    } catch {
      throw Error('工作簿 JSON 不完整。请按 sheets 数组或带列名的表格重试。')
    }
    const tabs = Array.isArray(book) ? [{ rows: book }] : (book as { sheets?: unknown })?.sheets
    if (!Array.isArray(tabs) || !tabs.length) throw Error('工作簿 JSON 需要非空的 sheets 数组。')
    for (const tab of tabs) {
      if (!tab || typeof tab !== 'object' || !Array.isArray(tab.rows))
        throw Error('每张表需要 rows 二维数组。')
      const matrix = tab.rows.map((row: unknown) => {
        if (!Array.isArray(row)) throw Error('rows 中每一行都应为数组。')
        return row.map(value)
      })
      const headers = tab.headers ?? tab.columns ?? tab.header
      if (headers !== undefined) {
        if (!Array.isArray(headers)) throw Error('JSON 表头应为列名数组。')
        matrix.unshift(headers.map(value))
      }
      add(
        matrix,
        typeof tab.name === 'string' ? tab.name : typeof tab.title === 'string' ? tab.title : pending,
      )
    }
  }
  function scan(source: string, format = '', level = 0) {
    if (level > 3) throw Error('表格正文嵌套了太多代码围栏，请直接提供数据。')
    if (format === 'json' || /^\s*(?:\{|\[\s*\[)/.test(source)) {
      json(source)
      return
    }
    const lines = source.split('\n')
    // Keep real spacer rows inside a table. Dropping a blank line silently
    // moves every subsequent A1 address. A new heading or table is a boundary.
    const nextRow = (at: number, sep: string) => {
      let j = at
      while (j < lines.length && !lines[j].trim() && !lines[j].includes(sep)) j++
      const row = lines[j]
      if (row === undefined || !row.includes(sep) || fence.test(row.trim())) return -1
      if (/^#{1,4}\s/.test(row) && !row.includes('\t')) return -1
      if (sep === '|' && divider(lines[j + 1])) return -1
      return j
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i],
        visible = line.trim()
      if (!visible) continue
      const mark = visible.match(fence)
      if (mark) {
        const dialect = mark[2].toLowerCase()
        const end = new RegExp('^' + mark[1][0] + '{' + mark[1].length + ',}$')
        const rows: string[] = []
        while (++i < lines.length && !end.test(lines[i].trim())) rows.push(lines[i])
        if (i >= lines.length) throw Error('表格代码围栏未闭合，请补全后重试。')
        if (!['', 'text', 'txt', 'md', 'markdown', 'csv', 'tsv', 'json'].includes(dialect))
          throw Error('这里只接受表格数据，不能运行代码。请改用 TSV、CSV 或 Markdown 表格。')
        if (mark[3]) pending = mark[3]
        scan(rows.join('\n'), dialect, level + 1)
        continue
      }
      const title = visible.replace(/^\*\*(.+)\*\*$/, '$1').match(heading)
      if (title && !line.includes('\t')) {
        pending = title[1] || title[2] || title[3]
        continue
      }
      if (/^\*\*[^*|,\t]{1,31}\*\*$/.test(visible)) {
        pending = trimTitle(visible)
        continue
      }
      const split = divider(lines[i + 1])
      const plainPipes = /^\|.+\|\s*$/.test(visible) && /^\s*\|/.test(lines[i + 1] || '')
      if (line.includes('|') && !line.includes('\t') && (split || plainPipes)) {
        const rows = [splitTableRow(line).map(cleanCell)]
        if (split) i++
        while (i + 1 < lines.length) {
          const at = nextRow(i + 1, '|')
          if (at < 0) break
          while (++i < at) rows.push([])
          rows.push(splitTableRow(lines[i]).map(cleanCell))
        }
        add(rows)
        continue
      }
      const sep = delimiter(line, format)
      if (sep) {
        const records = [line]
        let open = multiline(line, sep, false)
        while (i + 1 < lines.length) {
          const at = open ? i + 1 : nextRow(i + 1, sep)
          if (at < 0) break
          while (i + 1 < at) {
            records.push('')
            i++
          }
          const next = lines[i + 1]
          open = multiline(next, sep, open)
          records.push(next)
          i++
        }
        if (
          records.length >= 2 ||
          format === 'csv' ||
          format === 'tsv' ||
          (!recover && (sep === '\t' || lines.length === 1))
        ) {
          add(readDelimited(quoteFormulas(records.join('\n'), sep), sep))
          continue
        }
      }
      if (
        !recover &&
        /^(?:姓名|学生姓名|学员姓名|学号|工号|员工编号|花名册|名单|条形码|设备编号|编号|序列号|联系电话|邮箱)$/i.test(
          visible,
        )
      ) {
        const rows = [[visible]]
        while (
          i + 1 < lines.length &&
          lines[i + 1].trim() &&
          !heading.test(lines[i + 1].trim()) &&
          !fence.test(lines[i + 1].trim()) &&
          !delimiter(lines[i + 1]) &&
          !lines[i + 1].includes('|')
        )
          rows.push([lines[++i]])
        add(rows)
        continue
      }
      if (/(?:^|[|,;\t])\s*=/.test(line))
        throw Error('第 ' + (i + 1) + ' 行有未归入表格的公式，请放在对应列中，核对分隔符后重试。')
      ignored++
    }
  }
  const source = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  scan(source)
  if (!sheets.length)
    throw Error('没有识别到工作表。请从首行列名开始，用 TSV、CSV 或 Markdown 表格提供正文。')
  if (
    inferred &&
    defaultName.trim() &&
    sheets.length === 1 &&
    !sheets[0].rows.some((row) => row.some((v) => v.startsWith('=') && v.includes('!')))
  ) {
    const title = sheetName(defaultName.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, ' '))
      .replace(/[\uD800-\uDBFF']+$/u, '')
      .trim()
    if (title && !/^history$/i.test(title)) sheets[0].name = title
  }
  if (ignored) notices.push('有 ' + ignored + ' 行表外文字未写入单元格，请核对表格正文。')
  return { sheets, notices }
}

export function recoverSheetSource(text: string): string | undefined {
  try {
    const { sheets } = readSheetSource(text, true)
    if (sheets.every((sheet) => sheet.rows.length < 2 || widthOf(sheet.rows) < 2)) return
    return text
  } catch {
    return
  }
}
