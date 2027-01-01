import type { Workbook, Worksheet } from '../model'
import { address, maxCols, maxRows } from './delimited'
import { formattedPercent, percentLiteral, percentNumber } from './percent'
import { fail, FormulaError, parseFormula, type Atom, type Formula } from './syntax'
import { argumentIssue, power, scientific } from './scientific'
import { association, describe } from './stats'
import { calendar, datePart, dateSerial, generatedAtom, generatedDisplay } from './generated/types'
import { patternTest } from './generated/criteria'

type Table = { cells: Atom[]; width: number }
type Value = Atom | Table
export type Result = { value: Atom; error?: string }

export function rawAtom(raw: string): Atom {
  if (!raw) return null
  if (raw.startsWith("'")) return raw.slice(1)
  const text = raw.trim()
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === 'true'
  if (
    /^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(text) &&
    (text.endsWith('%') || text.replace(/\D/g, '').length <= 15)
  ) {
    const n = text.endsWith('%') ? percentNumber(text) : Number(text)
    if (Number.isFinite(n)) return n
  }
  return raw
}
const isTable = (v: Value): v is Table => v !== null && typeof v === 'object'
const values = (v: Value) => (isTable(v) ? v.cells : [v])
const scalar = (v: Value): Atom => (isTable(v) ? fail('#VALUE!', '此处需要单个值') : v)
const number = (v: Value) => {
  const n = Number(scalar(v))
  if (!Number.isFinite(n)) fail('#VALUE!', '需要数值')
  return n
}
const finite = (n: number) => (Number.isFinite(n) ? n : fail('#NUM!', '结果超出范围'))
export function display(v: Atom): string {
  if (typeof v === 'number') return String(Number(v.toPrecision(13)))
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return v ?? ''
}

/** Formatting belongs to a cell. Arithmetic, comparisons and formula references use raw values. */
export function displayCell(sheet: Worksheet, row: number, col: number, value: Atom): string {
  if (typeof value !== 'number') return display(value)
  if (sheet.generated) {
    const view = generatedDisplay(sheet, row, col, value)
    if (view !== undefined) return view
  }
  const format = sheet.percentFormats?.[address(row, col)]
  if (format) return formattedPercent(value, format) ?? display(value)
  const text = sheet.rows[row]?.[col]?.trim()
  if (text?.endsWith('%') && !text.startsWith('=')) return text
  return display(value)
}

/** Values used to build new tables and charts must not inherit display rounding. */
export function snapshotCell(sheet: Worksheet, row: number, col: number, value: Atom): string {
  if (typeof value === 'number') {
    const kind = sheet.generated?.columns[col]?.kind
    if (kind === 'date' || kind === 'datetime')
      return calendar(value, kind === 'datetime') ?? display(value)
    const raw = sheet.rows[row]?.[col]?.trim()
    if (sheet.percentFormats?.[address(row, col)] || (raw?.endsWith('%') && !raw.startsWith('=')))
      return percentLiteral(value)
  }
  return display(value)
}
const test = (v: Value) => {
  if (typeof v === 'string' && /^false$/i.test(v)) return false
  return Boolean(scalar(v))
}

function compare(a: Atom, b: Atom, generated = false): number {
  if (generated) {
    // Excel treats an empty reference as zero in a numeric comparison and
    // as "" in a text comparison. An entered zero is not an empty string.
    const emptyLike = (v: Atom) => (typeof v === 'number' ? 0 : typeof v === 'boolean' ? false : '')
    if (a === null) a = emptyLike(b)
    if (b === null) b = emptyLike(a)
    if (typeof a !== typeof b) {
      const rank = (v: Atom) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)
      return rank(a) - rank(b)
    }
  }
  if (typeof a === 'number' || typeof b === 'number') {
    const pair = Number(a) - Number(b)
    if (Number.isFinite(pair)) return pair
  }
  return display(a).toLowerCase().localeCompare(display(b).toLowerCase())
}

function operate(op: string, a: Atom, b: Atom, generated = false): Atom {
  switch (op) {
    case '=':
      return compare(a, b, generated) === 0
    case '<>':
      return compare(a, b, generated) !== 0
    case '>':
      return compare(a, b, generated) > 0
    case '<':
      return compare(a, b, generated) < 0
    case '>=':
      return compare(a, b, generated) >= 0
    case '<=':
      return compare(a, b, generated) <= 0
    case '+':
      return finite(number(a) + number(b))
    case '-':
      return finite(number(a) - number(b))
    case '*':
      return finite(number(a) * number(b))
    case '/':
      return number(b) === 0 ? fail('#DIV/0!', '分母为零') : finite(number(a) / number(b))
    case '^':
      return finite(power(number(a), number(b)))
    case '&':
      return display(a) + display(b)
    default:
      return fail('#NAME?', '未知运算符')
  }
}

function condition(value: Atom, rule: Atom, generated = false) {
  const parts = typeof rule === 'string' ? rule.match(/^(<>|>=|<=|=|<|>)(.*)$/) : null
  if (generated) {
    const op = parts?.[1] || '='
    const criterion = parts?.[2] ?? rule
    if (criterion === '' && (op === '=' || op === '<>'))
      return (value === null || value === '') === (op === '=')
    const target =
      typeof criterion === 'string' && typeof value !== 'string' ? rawAtom(criterion) : criterion
    return Boolean(operate(op, value, target, true))
  }
  return parts ? Boolean(operate(parts[1], value, rawAtom(parts[2]))) : compare(value, rule) === 0
}

function call(fn: string, inputs: Value[], generated = false): Atom {
  if (!inputs.length) fail('#VALUE!', '缺少函数参数')
  const list = inputs.flatMap(values)
  const arg = (idx: number) => (idx < inputs.length ? inputs[idx] : fail('#VALUE!', '缺少函数参数'))
  const num = (idx: number) => number(arg(idx))
  const numbers = list.filter((v): v is number => typeof v === 'number')
  const sum = (cells: Atom[]) => cells.reduce<number>((n, v) => n + (typeof v === 'number' ? v : 0), 0)
  if (generated) {
    if (fn === 'DATE') return dateSerial(num(0), num(1), num(2)) ?? fail('#NUM!', '日期超出可验证范围')
    if (fn === 'YEAR' || fn === 'MONTH' || fn === 'DAY')
      return datePart(fn, num(0)) ?? fail('#VALUE!', '需要有效的日期数值')
    if (fn === 'SUMPRODUCT') {
      const ranges = inputs.filter(isTable)
      const first = ranges[0]
      if (
        !first ||
        ranges.length !== inputs.length ||
        ranges.some((t) => t.cells.length !== first.cells.length || t.width !== first.width)
      )
        return fail('#VALUE!', 'SUMPRODUCT 需要行列数相同的数值区域')
      let total = 0
      for (let i = 0; i < first.cells.length; i++) {
        let result = 1
        for (const range of ranges) {
          const v = range.cells[i]
          result *= typeof v === 'number' ? v : 0
        }
        total += result
      }
      return finite(total)
    }
  }
  switch (fn) {
    case 'SUM':
      return finite(sum(numbers))
    case 'AVERAGE':
      return numbers.length ? finite(sum(numbers) / numbers.length) : fail('#DIV/0!', '没有可计算的数值')
    case 'MIN':
      return numbers.length ? numbers.reduce((a, b) => Math.min(a, b)) : 0
    case 'MAX':
      return numbers.length ? numbers.reduce((a, b) => Math.max(a, b)) : 0
    case 'COUNT':
      return numbers.length
    case 'COUNTA':
      return list.filter((v) => v !== null).length
    case 'COUNTBLANK':
      return list.filter((v) => v === null || v === '').length
    case 'MEDIAN':
      return describe(numbers)?.median ?? fail('#NUM!', '需要至少一条数值')
    case 'STDEV':
    case 'STDEV.S':
      return describe(numbers)?.sd ?? fail('#DIV/0!', '样本标准差需要至少两条数值')
    case 'STDEV.P':
      return describe(numbers)?.populationSd ?? fail('#DIV/0!', '没有可计算的数值')
    case 'VAR':
    case 'VAR.S':
      return describe(numbers)?.variance ?? fail('#DIV/0!', '样本方差需要至少两条数值')
    case 'ABS':
      return Math.abs(num(0))
    case 'INT':
      return Math.floor(num(0))
    case 'MOD': {
      const base = num(1)
      return base ? ((num(0) % base) + base) % base : fail('#DIV/0!', '除数为零')
    }
    case 'ROUND':
    case 'ROUNDUP':
    case 'ROUNDDOWN': {
      const n = num(0),
        m = 10 ** Math.trunc(num(1))
      const abs = Math.abs(n) * m
      const rounded =
        fn === 'ROUNDUP'
          ? Math.ceil(abs)
          : fn === 'ROUNDDOWN'
            ? Math.floor(abs)
            : Math.round(abs + Number.EPSILON * abs)
      return finite((Math.sign(n) * rounded) / m)
    }
    case 'AND':
      return list.every(test)
    case 'OR':
      return list.some(test)
    case 'NOT':
      return !test(arg(0))
    case 'LEN':
      return Array.from(display(scalar(arg(0)))).length
    case 'CONCAT':
    case 'CONCATENATE':
      return list.map(display).join('')
    case 'UPPER':
      return display(scalar(arg(0))).toUpperCase()
    case 'LOWER':
      return display(scalar(arg(0))).toLowerCase()
    case 'TRIM':
      return display(scalar(arg(0)))
        .trim()
        .replace(/ +/g, ' ')
    case 'COUNTIF':
    case 'SUMIF':
    case 'AVERAGEIF': {
      const source = values(arg(0)),
        criteria = scalar(arg(1))
      const target = inputs.length > 2 ? values(arg(2)) : source
      if (target.length !== source.length) fail('#VALUE!', '条件区域与计算区域的大小应一致')
      const wildcard = generated ? patternTest(criteria) : undefined
      const matched = target.filter((_, i) =>
        wildcard ? wildcard(source[i]) : condition(source[i], criteria, generated),
      )
      if (fn === 'COUNTIF') return matched.length
      return call(fn === 'SUMIF' ? 'SUM' : 'AVERAGE', [{ cells: matched, width: 1 }])
    }
    case 'COUNTIFS':
    case 'SUMIFS':
    case 'AVERAGEIFS': {
      if (!generated) return fail('#NAME?', '暂不支持函数 ' + fn)
      const offset = fn === 'COUNTIFS' ? 0 : 1
      if (inputs.length < offset + 2 || (inputs.length - offset) % 2 !== 0)
        fail('#VALUE!', '请成对填写条件区域和条件')
      const target = arg(0)
      if (!isTable(target)) return fail('#VALUE!', '需要单元格区域')
      const tests: { range: Table; accept: (v: Atom) => boolean }[] = []
      for (let j = offset; j < inputs.length; j += 2) {
        const range = arg(j)
        if (!isTable(range) || range.width !== target.width || range.cells.length !== target.cells.length)
          return fail('#VALUE!', '各条件区域的行列数必须一致')
        const rule = scalar(arg(j + 1))
        tests.push({ range, accept: patternTest(rule) ?? ((v) => condition(v, rule, true)) })
      }
      const matches = target.cells.filter((_, i) => tests.every((t) => t.accept(t.range.cells[i])))
      if (fn === 'COUNTIFS') return matches.length
      return call(fn === 'SUMIFS' ? 'SUM' : 'AVERAGE', [{ cells: matches, width: 1 }], true)
    }
    case 'VLOOKUP': {
      const key = scalar(arg(0)),
        table = arg(1),
        col = num(2)
      if (!isTable(table) || col > table.width || col < 1 || !Number.isInteger(col))
        fail('#REF!', '列号超出查找范围')
      const approx = inputs.length < 4 || test(arg(3))
      let selected = -1
      for (let i = 0; i < table.cells.length; i += table.width) {
        const order = compare(table.cells[i], key, generated)
        if (!order) {
          selected = i
          break
        }
        if (approx && order < 0) selected = i
      }
      return selected < 0 ? fail('#N/A', '没有匹配值') : table.cells[selected + col - 1]
    }
    case 'CORREL': {
      const x = values(arg(0)),
        y = values(arg(1))
      if (x.length !== y.length) fail('#N/A', '两个区域长度不同')
      const pairs: [number, number][] = []
      x.forEach((a, i) => {
        const b = y[i]
        if (typeof a === 'number' && typeof b === 'number') pairs.push([a, b])
      })
      return association(pairs)?.correlation ?? fail('#DIV/0!', '至少需要两组有变化的配对数值')
    }
    default:
      return fail('#NAME?', '暂不支持函数 ' + fn)
  }
}

const portableFunctions = new Set(
  'SUM AVERAGE MIN MAX COUNT COUNTA COUNTBLANK MEDIAN STDEV STDEV.S STDEV.P VAR VAR.S ABS INT MOD ROUND ROUNDUP ROUNDDOWN AND OR NOT LEN CONCAT CONCATENATE UPPER LOWER TRIM COUNTIF SUMIF AVERAGEIF VLOOKUP CORREL IF IFERROR'.split(
    ' ',
  ),
)

export function supportedFunction(fn: string, generated = false) {
  return (
    portableFunctions.has(fn) ||
    !!scientific(fn) ||
    (generated &&
      ['COUNTIFS', 'SUMIFS', 'AVERAGEIFS', 'SUMPRODUCT', 'DATE', 'YEAR', 'MONTH', 'DAY'].includes(fn))
  )
}

/** Check even lazy branches before copying a formula into another application's evaluator. */
export function portableFormula(raw: string, book: Workbook, generated = false): string | null {
  const local = (name?: string) =>
    !name || book.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase())
  const safe = (node: Formula): boolean => {
    switch (node.kind) {
      case 'literal':
        return true
      case 'ref':
        return local(node.sheet)
      case 'range':
        return local(node.from.sheet) && local(node.to.sheet)
      case 'call':
        if (
          scientific(node.fn) &&
          (argumentIssue(node.fn, node.args.length) || node.args.some((a) => a.kind === 'range'))
        )
          return false
        return supportedFunction(node.fn, generated) && node.args.every(safe)
      case 'unary':
        return safe(node.arg)
      case 'binary':
        return safe(node.left) && safe(node.right)
    }
  }
  try {
    return safe(parseFormula(raw))
      ? raw.slice(1).replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|;/g, (part) => (part === ';' ? ',' : part))
      : null
  } catch {
    return null
  }
}

/** Spreadsheet expressions are data. The grammar has no object access, external links or executable source. */
export function calculator(book: Workbook, onRead?: (sheet: number) => void) {
  const cache = new Map<string, Atom | FormulaError>()
  const evaluating = new Set<string>()
  const parsed = new Map<string, Formula>()
  const indexByName = new Map(book.sheets.map((sheet, i) => [sheet.name.toLowerCase(), i]))
  const sheetIndex = (sheet: string | undefined, fallback: number) =>
    !sheet ? fallback : (indexByName.get(sheet.toLowerCase()) ?? fail('#REF!', '找不到工作表 ' + sheet))

  function run(node: Formula, index: number): Value {
    if (node.kind === 'literal') return node.value
    if (node.kind === 'ref') return cell(sheetIndex(node.sheet, index), ...node.at)
    if (node.kind === 'range') {
      const sheet = sheetIndex(node.from.sheet, index)
      if (sheetIndex(node.to.sheet, sheet) !== sheet) fail('#REF!', '一个区域必须位于同一工作表')
      const [y1, x1] = node.from.at,
        [y2, x2] = node.to.at
      if (Math.max(y1, y2) >= maxRows || Math.max(x1, x2) >= maxCols) fail('#REF!', '区域超过工作表范围')
      if ((Math.abs(y1 - y2) + 1) * (Math.abs(x1 - x2) + 1) > 100000)
        fail('#LIMIT!', '一次最多计算 10 万个单元格')
      const cells: Atom[] = []
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
        for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) cells.push(cell(sheet, y, x))
      }
      return { cells, width: Math.abs(x1 - x2) + 1 }
    }
    if (node.kind === 'unary') {
      const n = number(run(node.arg, index))
      return node.op === '-' ? -n : node.op === '%' ? n / 100 : n
    }
    if (node.kind === 'binary')
      return operate(
        node.op,
        scalar(run(node.left, index)),
        scalar(run(node.right, index)),
        !!book.sheets[index].generated,
      )
    const { fn, args } = node
    const operation = scientific(fn)
    if (operation) {
      const issue = argumentIssue(fn, args.length)
      if (issue) fail('#VALUE!', issue)
      const input = args.map((arg) => {
        if (arg.kind === 'range') fail('#VALUE!', fn + ' 每项只接受单个数值或单元格')
        const v = scalar(run(arg, index))
        if (typeof v === 'string' && !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim()))
          fail('#VALUE!', fn + ' 需要数值')
        return number(v)
      })
      return finite(operation.compute(...input))
    }
    const compute = (at: number) => (args[at] ? run(args[at], index) : fail('#VALUE!', '缺少参数'))
    if (fn === 'IF') return test(compute(0)) ? compute(1) : args[2] ? compute(2) : false
    if (fn === 'IFERROR') {
      try {
        return compute(0)
      } catch (error) {
        if (error instanceof FormulaError && error.code !== '#CYCLE!' && error.code !== '#LIMIT!')
          return compute(1)
        throw error
      }
    }
    return call(
      fn,
      args.map((arg) => run(arg, index)),
      !!book.sheets[index].generated,
    )
  }

  function cell(index: number, row: number, col: number): Atom {
    if (row >= maxRows || col >= maxCols || row < 0 || col < 0 || !book.sheets[index])
      fail('#REF!', '已超出工作表范围')
    onRead?.(index)
    const raw = book.sheets[index].rows[row]?.[col] ?? ''
    if (!raw.startsWith('='))
      return book.sheets[index].generated
        ? generatedAtom(book.sheets[index], row, col, raw, rawAtom)
        : rawAtom(raw)
    const key = index + ':' + address(row, col)
    if (cache.has(key)) {
      const cached = cache.get(key)
      if (cached instanceof FormulaError) throw cached
      return cached ?? null
    }
    if (evaluating.has(key)) fail('#CYCLE!', '循环引用 ' + address(row, col))
    if (evaluating.size > 120) fail('#LIMIT!', '引用层数过多')
    evaluating.add(key)
    try {
      let tree = parsed.get(raw)
      if (!tree) {
        tree = parseFormula(raw)
        parsed.set(raw, tree)
      }
      const result = scalar(run(tree, index)) ?? 0
      if (typeof result === 'number') finite(result)
      if (typeof result === 'string' && result.length > 32767) fail('#LIMIT!', '计算结果过长')
      cache.set(key, result)
      return result
    } catch (error) {
      const reason = error instanceof FormulaError ? error : new FormulaError('#VALUE!', '公式无法计算')
      cache.set(key, reason)
      throw reason
    } finally {
      evaluating.delete(key)
    }
  }
  return (row: number, col: number, index = book.active): Result => {
    try {
      return { value: cell(index, row, col) }
    } catch (error) {
      return error instanceof FormulaError
        ? { value: error.code, error: error.message }
        : { value: '#VALUE!', error: '请检查公式' }
    }
  }
}
