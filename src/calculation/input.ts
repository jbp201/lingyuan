import { scientific } from '../studio/sheets/scientific'

export const counts = new Map<string, [number, number]>([
  ...['SUM', 'MIN', 'MAX', 'AVERAGE', 'MEDIAN', 'COUNT'].map(
    (n) => [n, [1, 100]] as [string, [number, number]],
  ),
  ...['STDEV.S', 'STDEV.P', 'VAR.S'].map((n) => [n, [2, 100]] as [string, [number, number]]),
  ...['INT', 'ABS'].map((n) => [n, [1, 1]] as [string, [number, number]]),
  ...['ROUND', 'ROUNDUP', 'ROUNDDOWN', 'MOD'].map((n) => [n, [2, 2]] as [string, [number, number]]),
])
export function wideDigits(text: string) {
  return text.replace(/[０-９Ａ-Ｚａ-ｚ（）＋－＊／．＾，；％＝]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  )
}

/** These two input conveniences are normalized before parsing. Never
 * change workbook formulas, cell addresses or angle units implicitly. */
export function normalized(text: string) {
  return wideDigits(text.trim())
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^[=]/, '')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/[×✕]/g, '*')
    .replace(/[÷∕]/g, '/')
    .replace(/−/g, '-')
    .replace(/;/g, ',')
    .toUpperCase()
    .replace(/(?<![A-Z0-9_.$])Π(?![A-Z0-9_.$])/gu, 'PI')
    .replace(/(?<![A-Z0-9_.$])PI(?![A-Z0-9_.$]|\s*\()/g, 'PI()')
    .replace(
      /(?<![A-Z0-9_.$])(SIN|COS|TAN)\s*\(\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?)\s*(?:°|度)\s*\)/g,
      '$1(RADIANS($2))',
    )
    .trim()
}

// Draft discovery accepts only an isolated numerical expression. It
// does not attempt to interpret programming language calls or cell names.
export function functionInput(text: string) {
  if (!text || text.length > 500) return false
  const value = normalized(text)
  const rest = value.replace(/\b[A-Z][A-Z0-9.]*(?=\s*\()/g, (name) =>
    counts.has(name) || scientific(name) ? '' : name,
  )
  return rest !== value && /^[\d+*/^%,.()\s-]+$/.test(rest.replace(/(\d|\.)E[+-]?\d+/g, '$1'))
}
