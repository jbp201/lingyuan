import type { Display } from '../contracts'
import type { ResearchReport } from '../research/analysis'
import type { AnalysisMethod } from './contracts'

const allowed = {
  paired: ['dz', 'sd_difference'],
  regression: ['slope', 'intercept', 'R²', 'adjusted R²', 'residual SD', 'HC3 SE'],
  welch: ['n1', 'n2', 'd'],
  clean: ['trimmed', 'replaced', 'blank rows', 'duplicates'],
}
function n(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Number(value.toPrecision(8)) : null
}
/** Never relay stdout, data cells, group names, variable values, diagnostics or Python errors.
 * The two approved projections are built from numeric allowlists on fixed template output. */
function figures(method: AnalysisMethod, output: Display[], report?: ResearchReport) {
  if (method === 'summary') {
    const table = output.find((item) => item.type === 'table' && item.title === '逐列描述统计')
    if (table?.type !== 'table') return
    return table.rows.map((row, i) => {
      const numeric = n(row[2])
      return {
        列: i + 1,
        空白: n(row[1]),
        有效数值: numeric,
        ...(numeric !== null && numeric >= 5
          ? { 均值: n(row[4]), 中位数: n(row[5]), 样本标准差: n(row[6]) }
          : {}),
      }
    })
  }
  if (!report || report.kind !== method) return
  const counts = { 输入行数: n(report.total), 纳入行数: n(report.used) }
  const { interval, measures } = report
  if (method === 'welch') {
    const a = n(measures.n1),
      b = n(measures.n2)
    if (!a || !b || Math.min(a, b) < 5) return { ...counts, n1: a, n2: b }
  } else if (method !== 'clean' && report.used < 5) return counts
  const metrics = Object.fromEntries(allowed[method].map((key) => [key, n(measures[key])]))
  return {
    ...counts,
    ...metrics,
    ...(interval
      ? {
          估计值: n(interval.estimate),
          标准误: n(interval.se),
          置信水平: n(interval.confidence),
          下限: n(interval.lower),
          上限: n(interval.upper),
          双侧p: n(interval.p),
        }
      : {}),
  }
}

export function feedback(
  method: AnalysisMethod,
  shared: boolean,
  example: boolean,
  outputs: Display[],
  report?: ResearchReport,
) {
  const done =
    (example ? '合成课堂示例，仅用于演练。' : '') + '本机分析已完成，可在本条消息中查看图表和复跑项目。'
  if (!shared) return done + '未授权返回统计结果，请勿猜测数值。'
  const stats = figures(method, outputs, report)
  if (!stats) return done + '未取得可回传的汇总。'
  return (
    done +
    '已授权的汇总如下。单组或有效样本少于 5 时省略推断指标。不可据此断言因果。' +
    JSON.stringify(stats)
  )
}
