import type { Workbook, Worksheet } from '../../model'
import { address, columnName, maxRows, maxCols, widthOf } from '../delimited'
import { calculator, portableFormula, supportedFunction } from '../formula'
import { parseFormula, type Formula } from '../syntax'
import { argumentIssue, scientific } from '../scientific'
import { totalLine } from './types'

export type Location = { sheet: number; row: number; column: number }
export type Finding = Location & { severity: 'error' | 'warning'; detail: string }
export type CheckResult = {
  formulas: number
  counts: number[]
  errors: number
  warnings: number
  findings: Finding[]
}
const limit = 60
export function recordCounts(sheet: Worksheet) {
  let summary = 0,
    detail = 0
  for (let y = 1; y < sheet.rows.length; y++) {
    const row = sheet.rows[y]
    if (!row.some((v) => v.trim())) continue
    if (totalLine(row)) summary++
    else detail++
  }
  return detail + ' 行明细' + (summary ? '，' + summary + ' 行汇总' : '')
}
export const position = (book: Workbook, p: Location) =>
  book.sheets[p.sheet].name + '!' + address(p.row, p.column)
export function columnMap(sheet: Worksheet, focus = 0) {
  const headers = sheet.rows[0] || []
  const at = Math.min(Math.max(0, focus - 4), Math.max(0, headers.length - 9))
  return headers
    .slice(at, at + 9)
    .map((value, i) => columnName(at + i) + '=' + (value.trim().slice(0, 20) || '空列名'))
    .join('，')
}

function reject(message: string): never {
  throw new Error(message)
}
function checkFunction(fn: string, args: Formula[], generated: boolean) {
  if (!supportedFunction(fn, generated)) reject('不支持函数 ' + fn + '，请改用工作台能核算的公式。')
  const count = args.length
  if (scientific(fn)) {
    const issue = argumentIssue(fn, count)
    if (issue) reject(issue)
    return
  }
  const one = ['ABS', 'INT', 'NOT', 'LEN', 'UPPER', 'LOWER', 'TRIM', 'COUNTBLANK', 'YEAR', 'MONTH', 'DAY']
  const two = ['MOD', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'CORREL', 'COUNTIF', 'IFERROR']
  if (
    !count ||
    count > 255 ||
    (fn === 'DATE' && count !== 3) ||
    (one.includes(fn) && count !== 1) ||
    (two.includes(fn) && count !== 2) ||
    (['IF', 'SUMIF', 'AVERAGEIF'].includes(fn) && ![2, 3].includes(count)) ||
    (fn === 'VLOOKUP' && ![3, 4].includes(count)) ||
    (fn === 'COUNTIFS' && count % 2 !== 0) ||
    (['SUMIFS', 'AVERAGEIFS'].includes(fn) && (count < 3 || count % 2 === 0))
  )
    reject(fn + ' 的参数数量不正确，请检查英文逗号和括号。')
  if (fn === 'SUMPRODUCT') {
    let shape = ''
    for (const arg of args) {
      if (arg.kind !== 'range') reject('SUMPRODUCT 请逐项提供单元格区域。')
      const current =
        Math.abs(arg.to.at[0] - arg.from.at[0]) + ':' + Math.abs(arg.to.at[1] - arg.from.at[1])
      if (shape && shape !== current) reject('SUMPRODUCT 的各个区域应有相同的行列数。')
      shape = current
    }
  }
  if (fn === 'VLOOKUP') {
    const last = args[3]
    if (!last || last.kind !== 'literal' || ![false, 0].includes(last.value as false | 0))
      reject('VLOOKUP 只交付能精确核对的匹配，请把第 4 个参数设为 FALSE 或 0。')
    const region = args[1],
      column = args[2]
    if (region.kind !== 'range') reject('VLOOKUP 需要本工作簿中的查找区域。')
    if (column.kind === 'literal') {
      const index = Number(column.value)
      if (
        !Number.isInteger(index) ||
        index < 1 ||
        index > 1 + Math.abs(region.to.at[1] - region.from.at[1])
      )
        reject('VLOOKUP 的列序号超出查找区域。')
    }
  }
  if (['COUNTIF', 'SUMIF', 'AVERAGEIF', 'COUNTIFS', 'SUMIFS', 'AVERAGEIFS'].includes(fn)) {
    const many = fn.endsWith('IFS')
    const from = fn === 'SUMIFS' || fn === 'AVERAGEIFS' ? 1 : 0
    let size = ''
    for (let i = 0; i < count; i++) {
      const arg = args[i]
      const criterion = many ? (i - from) % 2 === 1 : i === 1
      if (criterion) {
        if (arg.kind === 'literal' && typeof arg.value === 'string' && arg.value.length > 255)
          reject('条件文本超过 Excel 的常用长度上限，请缩短到 255 字以内。')
        continue
      }
      if (arg.kind !== 'range' && arg.kind !== 'ref') reject(fn + ' 需要单元格区域作为条件或取值范围。')
      const shape =
        arg.kind === 'ref'
          ? '0:0'
          : Math.abs(arg.to.at[0] - arg.from.at[0]) + ':' + Math.abs(arg.to.at[1] - arg.from.at[1])
      if (size && size !== shape) reject(fn + ' 各区域的行列数不一致。')
      size = shape
    }
  }
}

/** Inspect every branch before evaluating any cell, including unused IF
 * arms and IFERROR fallbacks. Only local A1 addresses and the desk's own
 * portable formula grammar are eligible. This pass is safe for prepare(). */
export function checkWorkbook(
  book: Workbook,
  calculate = false,
  signal?: AbortSignal,
  reuse?: ReturnType<typeof calculator>,
): CheckResult {
  const issues: Finding[] = [],
    advice: Finding[] = []
  const widths = book.sheets.map((sheet) => widthOf(sheet.rows))
  const ids = new Map(book.sheets.map((s, i) => [s.name.toLowerCase(), i]))
  const counts = book.sheets.map(() => 0)
  const links = new Map<number, Set<number>>()
  const ordinal = (s: number, y: number, x: number) => (s * maxRows + y) * maxCols + x
  const locate = (n: number): Location => ({
    sheet: Math.floor(n / (maxRows * maxCols)),
    row: Math.floor(n / maxCols) % maxRows,
    column: n % maxCols,
  })
  let errors = 0,
    warnings = 0,
    visits = 0
  const problem = (at: Location, detail: string, severity: Finding['severity'] = 'error') => {
    const list = severity === 'error' ? issues : advice
    if (severity === 'error') errors++
    else warnings++
    if (list.length < limit) list.push({ ...at, severity, detail })
  }
  for (const [sheetNo, sheet] of book.sheets.entries()) {
    if (sheet.generated && sheet.name.includes("'"))
      problem(
        { sheet: sheetNo, row: 0, column: 0 },
        '表名含英文单引号，已保留首行冻结。打印时如需重复表头，请先更换表名。',
        'warning',
      )
    for (const [y, line] of sheet.rows.entries()) {
      if (!(y % 64)) signal?.throwIfAborted()
      for (const [x, raw] of line.entries()) {
        if (!raw) continue
        const here: Location = { sheet: sheetNo, row: y, column: x }
        if (!raw.startsWith('=')) {
          if (/^[\s\p{Cf}]+=/u.test(raw))
            problem(here, '等号前有空格或不可见字符，已按普通文字保留。', 'warning')
          else if (/^\s*＝/.test(raw)) problem(here, '全角等号按文字保留。公式请使用英文等号。', 'warning')
          continue
        }
        counts[sheetNo]++
        const current = ordinal(sheetNo, y, x)
        const edges = new Set<number>()
        const local = (name: string | undefined, fallback: number): number => {
          if (name === undefined) return fallback
          const found = ids.get(name.toLowerCase())
          if (found === undefined) reject('找不到本工作簿内的「' + name.slice(0, 40) + '」工作表。')
          return found
        }
        const link = (s: number, row: number, col: number) => {
          if (col >= widths[s] || row >= book.sheets[s].rows.length)
            reject(
              '引用的 ' +
                book.sheets[s].name +
                '!' +
                address(row, col) +
                ' 超出已有表格，请按实际列名和行号填写。',
            )
          const to = ordinal(s, row, col)
          if (to === current)
            reject('循环引用。' + address(y, x) + ' 的公式引用了自身，请仅引用所需输入或明细，排除本格。')
          if (book.sheets[s].rows[row]?.[col]?.startsWith('=')) edges.add(to)
        }
        const visit = (node: Formula, arithmetic = false, allowRange = false): void => {
          if (node.kind === 'literal') {
            if (typeof node.value === 'number' && !Number.isFinite(node.value))
              reject('数值超出可计算范围。')
            return
          }
          if (node.kind === 'ref') {
            const target = local(node.sheet, sheetNo)
            link(target, node.at[0], node.at[1])
            if (arithmetic && !book.sheets[target].rows[node.at[0]]?.[node.at[1]])
              problem(
                here,
                '引用的 ' +
                  book.sheets[target].name +
                  '!' +
                  address(...node.at) +
                  ' 为空，直接运算会把空白当成 0。',
                'warning',
              )
            return
          }
          if (node.kind === 'range') {
            if (!allowRange) reject('此处需要单个值，引用多格时请在支持的汇总函数中使用区域。')
            const tab = local(node.from.sheet, sheetNo)
            if (local(node.to.sheet, tab) !== tab) reject('同一公式区域不能跨两张表。')
            const top = Math.min(node.from.at[0], node.to.at[0]),
              bottom = Math.max(node.from.at[0], node.to.at[0])
            const left = Math.min(node.from.at[1], node.to.at[1]),
              right = Math.max(node.from.at[1], node.to.at[1])
            const amount = (bottom - top + 1) * (right - left + 1)
            if (amount > 100000 || bottom >= maxRows || right >= maxCols)
              reject('引用范围超过单次计算上限，请缩小到实际数据。')
            visits += amount
            if (visits > 3000000) reject('整本工作簿的公式区域过大，请缩小重复取数的范围。')
            const last = book.sheets[tab].rows.length - 1
            if (top > last || right >= widths[tab])
              reject(
                '引用范围 ' +
                  book.sheets[tab].name +
                  '!' +
                  address(top, left) +
                  ':' +
                  address(bottom, right) +
                  ' 超出已有行列。',
              )
            if (bottom > last)
              problem(
                here,
                '公式引用到第 ' +
                  (bottom + 1) +
                  ' 行，当前记录到第 ' +
                  (last + 1) +
                  ' 行，其余按空白预留。',
                'warning',
              )
            for (let row = top; row <= Math.min(last, bottom); row++)
              for (let col = left; col <= right; col++) link(tab, row, col)
            return
          }
          if (node.kind === 'unary') {
            visit(node.arg, arithmetic)
            return
          }
          if (node.kind === 'binary') {
            const numeric = arithmetic && ['+', '-', '*', '/', '^'].includes(node.op)
            visit(node.left, numeric)
            visit(node.right, numeric)
            return
          }
          checkFunction(node.fn, node.args, !!sheet.generated)
          const allows = [
            'SUM',
            'AVERAGE',
            'MIN',
            'MAX',
            'COUNT',
            'COUNTA',
            'COUNTBLANK',
            'MEDIAN',
            'STDEV',
            'STDEV.S',
            'STDEV.P',
            'VAR',
            'VAR.S',
            'AND',
            'OR',
            'CONCAT',
            'CORREL',
            'SUMPRODUCT',
          ].includes(node.fn)
          for (const [n, arg] of node.args.entries()) {
            const range =
              allows ||
              (node.fn === 'VLOOKUP' && n === 1) ||
              (['COUNTIF', 'SUMIF', 'AVERAGEIF', 'COUNTIFS'].includes(node.fn) && n % 2 === 0) ||
              (['SUMIFS', 'AVERAGEIFS'].includes(node.fn) && (n === 0 || n % 2 === 1))
            visit(arg, false, range)
          }
        }
        try {
          if (!y) reject('第一行是表头，列名请使用普通文字。')
          const grammar = raw.replace(/"(?:[^"]|"")*"/g, '""')
          if (/!\s*"/.test(grammar)) reject('工作表名后请使用单元格地址，例如 明细!B2。')
          if (/(?:^|[=!(,;])\s*\$?[A-Z]{1,3}\s*:\s*\$?[A-Z]{1,3}(?![A-Z\d])/i.test(grammar))
            reject('暂不支持整列引用，请按实际范围填写，例如 A2:A100。')
          if (/#(?:REF!|NAME\?|VALUE!|DIV\/0!|NULL!|NUM!|N\/A|SPILL!|CALC!)/i.test(grammar))
            reject('公式含失效引用或错误值。请按当前表名和行列范围核对。')
          if (/[\[\]]|[|]|(?:https?|file):|\\\\/i.test(grammar))
            reject('只允许本工作簿内的引用，不能使用外部工作簿、文件、网络或动态链接。')
          for (const token of grammar.matchAll(/'(?:[^']|'')*'/g)) {
            if (
              !grammar
                .slice(token.index! + token[0].length)
                .trimStart()
                .startsWith('!')
            )
              reject('单引号只用于工作表名称。公式中的文字请使用英文双引号。')
          }
          const ast = parseFormula(raw)
          visit(ast, true)
          if (edges.size) links.set(current, edges)
          if (!portableFormula(raw, book, !!sheet.generated)) reject('这条公式不能安全写入 Excel。')
        } catch (error) {
          problem(here, error instanceof Error ? error.message : '公式无法验证。')
        }
      }
    }
  }
  const state = new Map<number, 1 | 2>()
  const path: number[] = []
  const depth = (n: number): void => {
    if (state.get(n) === 2) return
    if (state.get(n) === 1) {
      const chain = [...path.slice(path.indexOf(n)), n].slice(0, 8).map((k) => position(book, locate(k)))
      problem(locate(n), '循环引用。请检查依赖关系 ' + chain.join(' → '))
      return
    }
    if (path.length > 120) {
      problem(locate(n), '公式引用层级超过 120 层，请分步计算。')
      return
    }
    path.push(n)
    state.set(n, 1)
    for (const next of links.get(n) ?? []) depth(next)
    path.pop()
    state.set(n, 2)
  }
  for (const id of links.keys()) depth(id)
  if (calculate && !errors) {
    const evaluate = reuse ?? calculator(book)
    for (const [i, sheet] of book.sheets.entries()) {
      for (const [y, row] of sheet.rows.entries()) {
        if (!y) continue
        if (!(y % 64)) signal?.throwIfAborted()
        const total = totalLine(row)
        for (const [x, raw] of row.entries()) {
          if (!raw) continue
          const here = { sheet: i, row: y, column: x }
          const result = evaluate(y, x, i)
          if (result.error) {
            problem(here, String(result.value) + ' ' + result.error)
            continue
          }
          const kind = sheet.generated?.columns[x]?.kind
          if (!kind || raw.startsWith("'")) continue
          if (kind === 'percent' && typeof result.value === 'number') {
            if (raw.startsWith('=') && Math.abs(result.value) > 1 && /\*\s*100(?:\D|$)/.test(raw))
              problem(here, '本列按百分比显示，公式又乘了 100。请检查单位，比例公式直接用分子除以分母。')
            else if (!raw.startsWith('=') && !/[%％]$/.test(raw.trim()) && Math.abs(result.value) > 1)
              problem(here, '百分比列中的数值没有百分号，按原数保留，请核对单位。', 'warning')
          }
          if (!total && !raw.startsWith('=') && typeof result.value === 'string') {
            if (kind === 'date' || kind === 'datetime')
              problem(here, '未识别为完整年月日，按文字保留。', 'warning')
            else if (
              ['cny', 'usd', 'eur', 'amount', 'percent', 'number', 'count'].includes(kind) &&
              /^\s*[+\-−￥¥$€]?\s*[\d.]/.test(raw)
            )
              problem(here, '数值含未识别的单位或精度过长，按文字保留，汇总时可能被忽略。', 'warning')
          }
        }
      }
    }
  }
  return {
    formulas: counts.reduce((a, b) => a + b, 0),
    counts,
    errors,
    warnings,
    findings: issues.concat(advice),
  }
}

export function requireChecked(book: Workbook, result: CheckResult) {
  if (!result.errors) return
  const first = result.findings[0]
  const examples = result.findings
    .filter((x) => x.severity === 'error')
    .slice(0, 3)
    .map((issue) => position(book, issue) + ' ' + issue.detail.slice(0, 105))
  throw Error(
    '工作簿有 ' +
      result.errors +
      ' 处公式问题，未交付。\n' +
      examples.join('\n') +
      '\n首行是表头，数据从第 2 行开始。' +
      columnMap(book.sheets[first.sheet], first.column) +
      '。请核对引用后重新提交。',
  )
}

export function reminders(book: Workbook, result: CheckResult) {
  const notes = result.findings
    .filter((x) => x.severity === 'warning')
    .slice(0, 4)
    .map((v) => position(book, v) + ' ' + v.detail)
  if (result.warnings > notes.length)
    notes.push('另有 ' + (result.warnings - notes.length) + ' 处提示，可在工作簿中打开「交付检查」。')
  return notes
}
