// Excel quotes, escapes, padding, color and locale tags can contain a literal
// percent sign without scaling a number. Keep the original format for export.
const literals = /"(?:""|[^"])*"|\\.|[_*].|\[[^\]]*\]/g

export function isPercentFormat(format: unknown): format is string {
  if (typeof format !== 'string' || !format.includes('%') || format.length > 255) return false
  return format
    .replace(literals, '')
    .split(';', 3)
    .some((part) => part.includes('%') && /[0#?]/.test(part))
}

// Shift the decimal point as text. A multiply/divide pair can introduce
// extra significant digits into the formula bar or a saved measurement.
export function percentLiteral(value: number): string {
  const [number, exp] = Math.abs(value).toString().split('e')
  const sign = value < 0 ? '-' : ''
  if (exp) return sign + number + 'e' + (Number(exp) + 2) + '%'
  const [whole, fraction = ''] = number.split('.')
  const head = (whole + fraction.padEnd(2, '0').slice(0, 2)).replace(/^0+(?=\d)/, '')
  return sign + head + (fraction.length > 2 ? '.' + fraction.slice(2) : '') + '%'
}

export function percentNumber(literal: string) {
  const [number, exp = '0'] = literal.slice(0, -1).split(/e/i)
  return Number(number + 'e' + (Number(exp) - 2))
}

const cache = new Map<string, Intl.NumberFormat>()
export function formattedPercent(value: number, format: string): string | undefined {
  const parts = format.replace(literals, '').split(';', 3)
  const part = (value < 0 ? parts[1] : value === 0 ? parts[2] : undefined) ?? parts[0]
  if (!part.includes('%')) return
  const fraction = part.match(/\.([0#?]+)/)?.[1] ?? ''
  const min = Math.min(15, fraction.lastIndexOf('0') + 1)
  const max = Math.min(15, fraction.length)
  const group = /[0#?],[0#?]/.test(part)
  const key = [min, max, group].join('/')
  let formatter = cache.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat('zh-CN', {
      style: 'percent',
      useGrouping: group,
      minimumFractionDigits: min,
      maximumFractionDigits: max,
    })
    cache.set(key, formatter)
  }
  if (value < 0 && part.includes('(') && part.includes(')')) return '(' + formatter.format(-value) + ')'
  return formatter.format(value)
}
