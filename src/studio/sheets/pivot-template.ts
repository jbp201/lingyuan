import type { Workbook } from '../model'
import { address } from './delimited'
import { recommended } from './pivot-fields'
import { buildPivot } from './pivot'
import { applyPivot } from './pivot-workbook'

/** A synthetic three-month example with two indicators and a year boundary. */
export function monthlyReport(): Workbook {
  const rows = [['业务日期', '单位', '指标', '目标量', '实绩量', '渠道', '完成率']]
  const percentFormats: Record<string, string> = {}
  const periods = ['2025-12', '2026-01', '2026-02']
  const units = ['东区服务站', '西区服务站', '南区服务站']
  const results = [
    [
      [120, 114],
      [140, 147],
      [160, 152],
    ],
    [
      [80, 78],
      [100, 96],
      [110, 117],
    ],
    [
      [150, 165],
      [160, 161],
      [180, 174],
    ],
    [
      [95, 84],
      [110, 108],
      [120, 121],
    ],
    [
      [200, 192],
      [220, 211],
      [240, 243],
    ],
    [
      [140, 138],
      [130, 134],
      [145, 140],
    ],
  ]
  periods.forEach((period, month) => {
    results.forEach((series, index) => {
      const [goal, actual] = series[month]
      const n = rows.length + 1
      rows.push([
        period + '-' + String(3 + index * 4).padStart(2, '0'),
        units[Math.floor(index / 2)],
        index % 2 ? '回访' : '受理',
        String(goal),
        String(actual),
        (month + index) % 3 === 0 ? '线上' : '窗口',
        '=IFERROR(E' + n + '/D' + n + ',0)',
      ])
      percentFormats[address(n - 1, 6)] = '0.00%'
    })
  })
  const n = rows.length
  rows.push([
    '总计',
    '',
    '',
    '=SUM(D2:D' + n + ')',
    '=SUM(E2:E' + n + ')',
    '',
    '=IFERROR(E' + (n + 1) + '/D' + (n + 1) + ',0)',
  ])
  percentFormats[address(n, 6)] = '0.00%'
  const book: Workbook = { kind: 'sheet', active: 0, sheets: [{ name: '业务明细', rows, percentFormats }] }
  return applyPivot(book, buildPivot(book, 0, recommended(book, 0)), { name: '单位月报', overwrite: false })
}
