import { calculator, display } from '../studio/sheets/formula'
import { parseFormula, type Formula } from '../studio/sheets/syntax'
import type { Workbook } from '../studio/model'
import { wideDigits } from './observe'

const counts = new Map<string, [number, number]>([
  ...['SUM', 'MIN', 'MAX', 'AVERAGE', 'MEDIAN', 'COUNT'].map(
    (n) => [n, [1, 100]] as [string, [number, number]],
  ),
  ...['STDEV.S', 'STDEV.P', 'VAR.S'].map((n) => [n, [2, 100]] as [string, [number, number]]),
  ...['INT', 'ABS', 'SQRT'].map((n) => [n, [1, 1]] as [string, [number, number]]),
  ...['ROUND', 'ROUNDUP', 'ROUNDDOWN', 'POWER', 'MOD'].map(
    (n) => [n, [2, 2]] as [string, [number, number]],
  ),
])
export function normalized(text: string) {
  return wideDigits(text.trim())
    .replace(/^[=]/, '')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/[×✕]/g, '*')
    .replace(/[÷∕]/g, '/')
    .replace(/−/g, '-')
    .replace(/;/g, ',')
    .toUpperCase()
    .trim()
}
function confirmTerm(term: Formula): void {
  switch (term.kind) {
    case 'literal':
      if (typeof term.value !== 'number' || !Number.isFinite(term.value)) throw Error('只接受有限数值。')
      if (Math.abs(term.value) > Number.MAX_SAFE_INTEGER) throw Error('数字过大，可能损失精度。')
      return
    case 'binary':
      if (!['+', '-', '*', '/', '^'].includes(term.op)) throw Error('只支持四则运算、百分数和乘方。')
      confirmTerm(term.left)
      confirmTerm(term.right)
      return
    case 'unary':
      confirmTerm(term.arg)
      return
    case 'call': {
      const rule = counts.get(term.fn)
      if (!rule) throw Error('当前不支持函数 ' + term.fn + '。')
      if (term.args.length < rule[0] || term.args.length > rule[1])
        throw Error(
          term.fn + ' 需要 ' + rule[0] + (rule[0] === rule[1] ? '' : ' 到 ' + rule[1]) + ' 个参数。',
        )
      term.args.forEach(confirmTerm)
      return
    }
    default:
      throw Error('请直接输入数字，引用单元格时可转到工作簿。')
  }
}

export type Result = { expression: string; value: number; text: string }
export function evaluate(input: string): Result {
  const expression = normalized(input)
  if (!expression) throw Error('请先输入算式。')
  if (expression.length > 500) throw Error('每个算式最多 500 个字符。')
  if (!/^[0-9A-Z.+*/%^(),\s-]+$/.test(expression)) throw Error('请去掉单位或文字，用括号标明运算顺序。')
  confirmTerm(parseFormula(expression))
  const result = calculator({
    kind: 'sheet',
    active: 0,
    sheets: [{ name: '核算', rows: [['=' + expression]] }],
  })(0, 0)
  if (result.error) throw Error(result.error)
  if (typeof result.value !== 'number' || !Number.isFinite(result.value)) throw Error('没有得到有限数值。')
  if (Math.abs(result.value) > Number.MAX_SAFE_INTEGER) throw Error('结果过大，可能损失精度。')
  const value = result.value
  return { expression, value, text: Number.isSafeInteger(value) ? String(value) : display(value) }
}
export function outputText(result: Result, unit = '') {
  const decimals = unit === '%' ? 2 : 6
  if (!Number.isInteger(result.value) && Math.abs(result.value) >= 10 ** -decimals) {
    const rounded = Number(result.value.toFixed(decimals))
    if (rounded !== Number(result.text)) return '≈ ' + rounded + (unit ? ' ' + unit : '')
  }
  return '= ' + result.text + (unit ? ' ' + unit : '')
}
export function readable(expression: string) {
  return expression.replace(/\*/g, '×').replace(/\//g, '÷')
}
export type Line = {
  label: string
  expression: string
  unit?: string
  claim?: string
  source?: string
  inferred?: boolean
}
export function compareClaim(value: number, claim: string, unit = '') {
  const raw = wideDigits(claim.trim()).replace('−', '-')
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)%?$/.test(raw)) return
  const percent = raw.endsWith('%'),
    number = Number(raw.replace('%', ''))
  if (!Number.isFinite(number)) return
  const shown = value * (percent && !/^[%％]$/.test(unit.trim()) ? 100 : 1)
  if (Math.abs(shown - number) <= Number.EPSILON * Math.max(1, Math.abs(shown), Math.abs(number)) * 8)
    return 'same'
  const digits = raw.replace('%', '').split('.')[1]?.length ?? 0
  if (digits > 0 && Math.abs(shown - number) < 0.5 * 10 ** -digits) return 'rounded'
  return 'different'
}
export function inspectLine(line: Line) {
  try {
    const result = evaluate(line.expression)
    return { result, agreement: line.claim ? compareClaim(result.value, line.claim, line.unit) : undefined }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '请检查算式。' }
  }
}
export type Reviewed = ReturnType<typeof inspectLine>
export function lineText(line: Line) {
  const result = evaluate(line.expression)
  return (
    line.label +
    '　' +
    readable(result.expression) +
    ' = ' +
    result.text +
    (line.unit ? ' ' + line.unit : '')
  )
}
function literal(v: string) {
  return /^[\s]*[=+@\-]/.test(v) ? "'" + v : v
}
export function calculationBook(lines: Line[]): Workbook {
  const rows = [['项目', '输入算式', '本机计算', '单位', '对照值', '核对结果']]
  for (const line of lines) {
    const result = evaluate(line.expression)
    const status = line.claim ? compareClaim(result.value, line.claim, line.unit) : undefined
    rows.push([
      literal(line.label),
      '算式 ' + readable(result.expression),
      '=' + result.expression,
      literal(line.unit || ''),
      line.claim ? '对照 ' + line.claim : '',
      status === 'different'
        ? '请复核'
        : status === 'rounded'
          ? '按小数位近似一致'
          : status === 'same'
            ? '数值一致'
            : line.inferred
              ? '请核对推定口径'
              : '',
    ])
  }
  return { kind: 'sheet', active: 0, sheets: [{ name: '计算明细', rows }] }
}
