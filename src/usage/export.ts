import type { Workbook } from 'exceljs'
import type { StationSnapshot } from '../engine'
import {
  apply,
  allBuckets,
  breakdown,
  categories,
  charged,
  cost,
  keyOf,
  labelOf,
  total,
  type Analysis,
  type Breakdown,
  type Bucket,
  type Filter,
  type Row,
} from './analysis'

type Cell = string | number | null
type Sheet = {
  title: string
  headers: string[]
  rows: Cell[][]
  money?: number[]
  percent?: number[]
  width?: number[]
}
export type ReportChoices = { names: boolean; details: boolean; ids: boolean }
export function writeBookSheet(book: Workbook, spec: Sheet) {
  const s = book.addWorksheet(spec.title, {
    properties: { tabColor: { argb: spec.title === '范围与口径' ? 'FF4D45CB' : 'FF118074' } },
  })
  s.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }]
  s.pageSetup = {
    orientation: 'landscape',
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: '1:1',
  }
  s.addRow(spec.headers)
  s.addRows(spec.rows)
  const header = s.getRow(1)
  header.height = 29
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3B3585' } }
    cell.font = { name: 'Microsoft YaHei UI', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.alignment = { vertical: 'middle', horizontal: 'center' }
  })
  s.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: spec.headers.length } }
  spec.headers.forEach((_, i) => {
    const col = s.getColumn(i + 1)
    col.width = spec.width?.[i] ?? 17
    if (spec.money?.includes(i)) col.numFmt = '#,##0.00######'
    if (spec.percent?.includes(i)) col.numFmt = '0.00%'
  })
  for (let i = 1; i <= spec.rows.length; i++) {
    const row = s.getRow(i + 1)
    if (spec.title === '范围与口径') {
      row.height = 39
      row.alignment = { vertical: 'middle', wrapText: true }
      row.getCell(1).font = {
        name: 'Microsoft YaHei UI',
        bold: true,
        size: 10,
        color: { argb: 'FF383579' },
      }
    }
    if (i % 2 === 0 && i < 2000)
      row.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FD' } }))
  }
}
export async function buildAccountWorkbook(
  site: StationSnapshot,
  analysis: Analysis,
  chosen: Filter,
  options: ReportChoices,
) {
  const XLSX = await import('exceljs')
  const book = new XLSX.Workbook()
  book.creator = '灵元'
  book.lastModifiedBy = '灵元'
  book.title = '灵元 · 使用分析'
  const rows = apply(analysis.rows, chosen)
  if (!rows.length) throw Error('当前选择没有消费记录。')
  const sum = total(rows)
  const aliases = new Map<string, string>()
  const alias = (field: Bucket, key: string, label: string) => {
    if (options.names || !(field === 'token' || field === 'project')) return label
    if (field === 'token' && !key) return '站点未记录名称'
    if (field === 'project' && !key.startsWith('p:')) return label
    const ref = field + '/' + key
    const prior = aliases.get(ref)
    if (prior) return prior
    const name = categories[field] + ' ' + String(aliases.size + 1).padStart(2, '0')
    aliases.set(ref, name)
    return name
  }
  const text = (field: Bucket, r: Row) => alias(field, keyOf(r, field), labelOf(r, field))
  const conditions = allBuckets.flatMap((k) =>
    chosen[k] === undefined ? [] : [categories[k] + ' · ' + text(k, rows[0])],
  )
  const c = site.currency
  const toMoney = (n: number) => cost(site, n)
  const exact = (n: number) => (Number.isFinite(n) ? toMoney(n) : null)
  const timestamp = (seconds: number) => new Date(seconds * 1000).toLocaleString('zh-CN', { hour12: false })
  const report: Sheet = {
    title: '范围与口径',
    headers: ['统计项目', '当前结果与说明'],
    width: [29, 86],
    rows: [
      ['期间（设备本地时间）', timestamp(analysis.range.from) + ' 至 ' + timestamp(analysis.range.to)],
      ['站点返回记录', analysis.returned],
      [
        '期间其他类型',
        analysis.faults +
          ' 条错误，' +
          analysis.refunds +
          ' 条退款，' +
          analysis.other +
          ' 条其他。均不纳入消费合计。',
      ],
      ['汇总筛选', conditions.join('，') || '全部消费记录'],
      ['消费记录', sum.count],
      ['已报告的消费（' + c + '）', sum.known ? toMoney(sum.quota) : null],
      ['原始额度合计', sum.known ? sum.quota : null],
      ['金额可核对', sum.known + ' / ' + sum.count + ' 条。站点未返回额度时留空。消费合计没有抵扣退款。'],
      ['输入与输出 tokens', sum.input + ' 输入 + ' + sum.output + ' 输出 = ' + sum.tokens],
      ['站点返回缓存 tokens', sum.cached],
      [
        '本机任务归属',
        sum.linked + ' 条在本机与请求编号唯一对应，其中 ' + sum.assigned + ' 条归入当前项目。',
      ],
      [
        '计价口径',
        c === 'TOKENS'
          ? '按站点原始额度显示。'
          : '按当前站点设置换算。原始额度 ÷ ' + site.quotaPerUnit + ' × ' + site.exchangeRate + '。',
      ],
      ['令牌统计', '按站点返回的令牌名称合并。同名令牌会归到一起。'],
      ['项目统计', '按本机当前归属汇总。重复编号、缺少编号和无对应的记录不分摊给项目。'],
      [
        '名称显示',
        options.names ? '已包含令牌名称和项目名。' : '已用本工作簿内的代号替换令牌名称和项目名。',
      ],
      [
        '逐条明细',
        options.details ? (options.ids ? '含请求编号。' : '未包含请求编号。') : '本次仅导出汇总。',
      ],
    ],
  }
  writeBookSheet(book, report)
  const values = (field: Bucket, r: Breakdown): Cell[] => [
    alias(field, r.key, r.label),
    r.count,
    r.known,
    r.known ? toMoney(r.quota) : null,
    sum.quota > 0 && r.known ? r.quota / sum.quota : null,
    r.known ? exact(r.quota / r.known) : null,
    r.input,
    r.output,
    r.tokens,
    r.cached,
    r.known ? r.quota : null,
  ]
  for (const field of allBuckets) {
    writeBookSheet(book, {
      title: '按' + categories[field],
      headers: [
        categories[field],
        '消费记录',
        '含额度的记录',
        '消费（' + c + '）',
        '已知消费占比',
        '已知单次均额',
        '输入 tokens',
        '输出 tokens',
        '合计 tokens',
        '缓存 tokens',
        '原始额度',
      ],
      rows: breakdown(rows, field).map((group) => values(field, group)),
      money: [3, 5],
      percent: [4],
      width: [34, 14, 18, 22, 19, 21],
    })
  }
  if (options.details)
    writeBookSheet(book, {
      title: '消费明细',
      headers: [
        '时间（本机）',
        '项目归属',
        '分组',
        '令牌',
        '模型',
        '实际模型',
        '消费（' + c + '）',
        '原始额度',
        '输入 tokens',
        '输出 tokens',
        '缓存 tokens',
        '耗时（秒）',
        '流式',
        ...(options.ids ? ['请求 ID'] : []),
      ],
      rows: rows.map((r) => [
        timestamp(r.at),
        text('project', r),
        text('group', r),
        text('token', r),
        text('model', r),
        r.actualModel || '',
        charged(r) ? toMoney(r.quota) : null,
        charged(r) ? r.quota : null,
        r.input,
        r.output,
        r.cached,
        r.seconds,
        r.stream ? '是' : '否',
        ...(options.ids ? [r.requestId] : []),
      ]),
      money: [6],
      width: [26, 27, 21, 22, 32, 32, 18, 17, 17, 17, 17, 14, 11, 50],
    })
  return new Uint8Array(await book.xlsx.writeBuffer())
}
