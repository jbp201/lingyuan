import { percentLiteral } from '../percent'
import { clean } from './source'
import type { Field, Findings, Rules, Series, SpreadRead, UnitInfo } from './model'

/** Every extent comes from a separate user-selected absolute error column.
 * Never infer a variance, a distribution or a confidence level. */
export function uncertainty(
  result: Findings,
  series: Series[],
  fields: Field[],
  axis: UnitInfo,
  rules: Rules,
) {
  const chosen = series.filter((s) => s.uncertainty)
  if (!chosen.length) return
  const measure = clean(rules.measure)
  if (!measure) result.issues.push('请填写误差度量名称，例如标准差或标准误。')
  const n = series.length
  const drawn = Array<number>(n).fill(0)
  let missing = 0,
    zero = 0,
    invalid = 0,
    first = ''
  function failed(value: SpreadRead, detail: string) {
    first ||= value.cell.address + ' · ' + detail
    invalid++
    value.reason = detail
  }
  for (const entry of result.audit) {
    const point = entry.point
    if (!point) continue
    entry.review = []
    for (let i = 0; i < n; i++) {
      const cell = entry.source.errors[i]
      const field = series[i].uncertainty
      if (!cell || !field) continue
      const reading: SpreadRead = { cell }
      entry.review[i] = reading
      const y = point.values[i]
      if (y === null) {
        reading.reason = '本行无观测值，不绘制误差线'
        continue
      }
      if (cell.issue === '空白') {
        missing++
        reading.reason = '误差为空，保留观测值，不画误差线'
        continue
      }
      if (cell.numeric === undefined || cell.numeric < 0) {
        failed(reading, '误差必须是非负数，空白表示未提供。')
        continue
      }
      const expected = axis.percent ? '百分点' : fields[i].unit || entry.source.cells[i].unit || axis.unit
      const unit = field.unit || cell.unit
      let amount = cell.numeric
      if (axis.percent) {
        if (unit && unit !== '%' && unit !== '百分点') {
          failed(reading, '百分比的绝对误差请用比例值或百分点。')
          continue
        }
        if (!cell.percent && rules.spreadScale === 'ask') {
          failed(reading, '请在数据栏选择误差列里普通数字的口径。')
          continue
        }
        if (unit === '百分点' && !cell.percent && rules.spreadScale === 'fraction') {
          failed(reading, '该列已注明百分点，请按百分点读取误差。')
          continue
        }
        if (cell.percent || rules.spreadScale === 'fraction')
          amount = Number(percentLiteral(amount).slice(0, -1))
      } else if (
        (cell.percent || unit === '%' || unit === '百分点') &&
        !(rules.y.interpretation === 'raw' && entry.source.cells[i].percent)
      ) {
        failed(reading, '需要同量纲的绝对误差。不会自动将相对百分误差换算为绝对误差。')
        continue
      } else if (unit && unit !== '%' && expected !== unit) {
        failed(reading, '误差列单位与观测列不一致，请核对单位。')
        continue
      }
      const low = y - amount,
        high = y + amount
      if (
        !Number.isFinite(amount) ||
        Math.max(Math.abs(low), Math.abs(high)) > 1e50 ||
        (amount !== 0 && (low === y || high === y))
      ) {
        failed(reading, '误差端点超出可表示的精度，请换算单位。')
        continue
      }
      if (amount === 0) zero++
      if (cell.converted) result.converted++
      reading.extent = { amount, low, high }
      point.spread[i] = reading.extent
      drawn[i]++
    }
  }
  if (invalid) result.issues.push(first + (invalid > 1 ? ' 共 ' + invalid + ' 处，请到「核对」查看。' : ''))
  else if (series.some((s, i) => s.uncertainty && !drawn[i]))
    result.issues.push('所指定的误差列中没有可用数据，请检查或取消误差线。')
  if (missing) result.notices.push('有 ' + missing + ' 个观测缺少误差值，仅保留原观测。')
  if (zero) result.notices.push('有 ' + zero + ' 个误差值为零，两端合为一条短划。')
  const prefix = chosen.length === series.length ? '' : chosen.map((s) => s.name).join('、') + '的'
  return (
    prefix +
    '误差线表示 ±' +
    measure +
    (axis.percent ? '（单位为百分点）' : '') +
    '。' +
    (missing ? missing + ' 个观测未提供误差。' : '')
  )
}
