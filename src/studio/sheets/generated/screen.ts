import type { Worksheet } from '../../model'
import type { ColumnKind } from './types'

export const labels: Record<ColumnKind, string> = {
  plain: '常规',
  text: '文本',
  count: '数量',
  number: '数值',
  amount: '金额',
  cny: '人民币',
  usd: '美元',
  eur: '欧元',
  percent: '百分比',
  date: '日期',
  datetime: '日期和时间',
}

/** Measure only a bounded sample of raw fields. This must not evaluate a
 * formula just because someone scrolls a column name into view. */
export function screenColumns(sheet: Worksheet) {
  return (sheet.generated?.columns ?? []).map(({ kind }, x) => {
    const widthOf = (value: string) =>
      Array.from(value.slice(0, 46)).reduce((sum, c) => sum + (c.charCodeAt(0) > 127 ? 14 : 8.3), 25)
    const minimum =
      kind === 'datetime'
        ? 196
        : kind === 'date'
          ? 131
          : kind === 'count'
            ? 88
            : ['cny', 'usd', 'eur', 'amount'].includes(kind)
              ? 127
              : kind === 'text'
                ? 112
                : 105
    let target = Math.max(minimum, widthOf(sheet.rows[0]?.[x] || ''))
    for (let i = 1; i <= Math.min(50, sheet.rows.length - 1); i++) {
      const raw = sheet.rows[i]?.[x]
      if (!raw || raw.startsWith('=')) continue
      target = Math.max(target, widthOf(raw))
    }
    const width = Math.round(Math.min(264, target))
    return { minWidth: width, width, maxWidth: width }
  })
}
