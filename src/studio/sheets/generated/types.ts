import type { Worksheet } from '../../model'
import type { Atom } from '../syntax'
import { formattedPercent } from '../percent'

const kinds = [
  'plain',
  'text',
  'count',
  'number',
  'amount',
  'cny',
  'usd',
  'eur',
  'percent',
  'date',
  'datetime',
] as const
export type ColumnKind = (typeof kinds)[number]
export interface ColumnStyle {
  kind: ColumnKind
  places: number
}
export interface GeneratedSheet {
  version: 1
  columns: ColumnStyle[]
}

/** Only these typed settings may enter through a portable work. Never
 * evaluate a custom format, condition or expression supplied as metadata. */
export function validGenerated(value: unknown): value is GeneratedSheet {
  const v = value as GeneratedSheet | undefined
  return (
    v?.version === 1 &&
    Array.isArray(v.columns) &&
    v.columns.length > 0 &&
    v.columns.length <= 200 &&
    v.columns.every(
      (c) => c && kinds.includes(c.kind) && Number.isInteger(c.places) && c.places >= 0 && c.places <= 12,
    )
  )
}

const day = 86400000
const epoch = Date.UTC(1899, 11, 31)
const afterLeap = Date.UTC(1900, 2, 1)
const datePattern = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
export function dateNumber(input: string) {
  const normalized = input.trim().replace(/^(\d{4})年(\d{1,2})月(\d{1,2})日?/, '$1-$2-$3')
  const match = datePattern.exec(normalized)
  if (!match) return
  const [year, month, date, hours, minutes, seconds] = [match[1], ...match.slice(3)].map((v) =>
    Number(v || 0),
  )
  if (year < 1900 || year > 9999 || hours > 23 || minutes > 59 || seconds > 59) return
  const stamp = Date.UTC(year, month - 1, date, hours, minutes, seconds)
  const test = new Date(stamp)
  if (test.getUTCFullYear() !== year || test.getUTCMonth() !== month - 1 || test.getUTCDate() !== date)
    return
  return (stamp - epoch) / day + (stamp >= afterLeap ? 1 : 0)
}
export function calendar(serial: number, time: boolean) {
  if (serial < 1 || serial >= 2958466 || !Number.isFinite(serial)) return
  if (Math.floor(serial) === 60) return
  const stamp = epoch + Math.round((serial - (serial >= 61 ? 1 : 0)) * 86400) * 1000
  return new Date(stamp)
    .toISOString()
    .replace('T', ' ')
    .slice(0, time ? 19 : 10)
}

/** Scalar DATE calculations use UTC and Excel's 1900 workbook epoch.
 * Reject the compatibility-only 60th serial instead of inventing a date. */
export function dateSerial(year: number, month: number, date: number) {
  const y = Math.trunc(year)
  if (y < 0 || y > 9999) return
  const first = Date.UTC(y < 1900 ? y + 1900 : y, Math.trunc(month) - 1, 1)
  const serial = (first - epoch) / day + (first >= afterLeap ? 1 : 0) + Math.trunc(date) - 1
  if (serial >= 1 && serial < 2958466 && serial !== 60) return serial
}
export function datePart(fn: string, serial: number) {
  const date = calendar(Math.floor(serial), false)
  if (!date) return
  return Number(date.split('-')[fn === 'YEAR' ? 0 : fn === 'MONTH' ? 1 : 2])
}

export const totalLine = (row: string[]) => {
  const first = row.find((x) => x?.trim())?.replace(/[\s：:]/g, '')
  return (
    !!first &&
    /^(?:总计|合计|小计|汇总|总额|累计|总和|本月合计|本期合计|全年合计|本周合计|总人数|合计金额|预算合计|total|subtotal|grandtotal)$/i.test(
      first,
    )
  )
}
const identifier =
  /(?:编号|编码|单号|号码|姓名|名字|学号|工号|考号|条形码|条码|车牌|学籍|账号|帐号|账户|证号|身份证|证件|电话|手机|邮编|邮政编码|卡号|批号|代号|订单号|型号|班级|组别|班号|组号|货号|证书号|联系方式|联系人|收件人|姓名册|花名册|产品代码|员工号|学生号|序列号|(?:^|[^\da-z])(?:name|code|id|sku|isbn|ean|upc|barcode|phone|postal|zip|postcode|serial|ref)(?:$|[^\da-z]))/iu
const pctHeader =
  /(?:比例|占比|百分比|完成率|到课率|出勤率|利润率|毛利率|增长率|使用率|达成率|折扣率|折扣比例|[率%](?:$|[)）])|\b(?:percent(?:age)?|rate|margin)\b)/i
const dateHeader =
  /(?:日期|年月日|填报时间|截止时间|开始时间|结束时间|报名时间|登记时间|签收时间|交付时间|时间戳|(?:收货|到期|起始|截止|出生|还款|入账|签收|次|生)日$|^时间$|\b(?:date|datetime|timestamp)\b)/i
const moneyHeader =
  /(?:价格|总价|单价|均价|预算|费用|余额|金额|支出|收入|收款|付款|花费|成本|薪资|工资|本金|税额|价款|差额|结余|实付|开销|小计|元[)）]?$|\b(?:amount|price|cost|balance|budget)\b)/i
const countHeader =
  /(?:数量|件数|人数|个数|人次|次数|天数|课时|份数|册数|工时|时长|天数|库存|应到|实到|出勤|缺勤|分数|得分|\b(?:count|qty|quantity|units)\b)/i
function currency(s: string): ColumnKind | undefined {
  if (/[$]|美元|\bUSD\b/i.test(s)) return 'usd'
  if (/€|欧元|\bEUR\b/i.test(s)) return 'eur'
  if (/¥|￥|人民币|\b(?:CNY|RMB)\b/i.test(s)) return 'cny'
}
const moneyKinds = new Set<ColumnKind>(['amount', 'cny', 'usd', 'eur'])
const numeric = /^[+-]?(?:(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i

/** A grouped number or a currency literal is converted only when the entire
 * token is recognised. Leave identifiers, approximate dates and units alone. */
export function numericText(raw: string, money = false) {
  let s = raw.trim().replace(/^−/, '-').replace(/％$/, '%')
  if (money) {
    const neg = /^[（(].+[）)]$/.test(s)
    if (neg) s = s.slice(1, -1).trim()
    s = s
      .replace(/^([+-]?)\s*(?:￥|¥|\$|€|人民币|CNY|RMB|USD|EUR)\s*/i, '$1')
      .replace(/\s*(?:元|人民币|美元|欧元|CNY|RMB|USD|EUR)$/i, '')
    if (neg && /^[+-]/.test(s)) return
    if (neg) s = '-' + s
  }
  if (!numeric.test(s)) return
  const clean = s.replaceAll(',', '')
  const significant = clean.split(/[eE]/)[0].replace(/\D/g, '').replace(/^0+/, '')
  if (significant.length > 15) return
  return clean
}

export function describeColumn(header: string, raw: string[]): ColumnStyle {
  const key = header.normalize('NFKC').trim()
  if (identifier.test(key)) return { kind: 'text', places: 0 }
  const values = raw.filter((t) => t && !t.startsWith('=') && !t.startsWith("'") && !totalLine([t]))
  const hasDate =
    dateHeader.test(key) || (values.length > 0 && values.every((t) => dateNumber(t) !== undefined))
  if (hasDate)
    return {
      kind:
        values.some((v) => v.includes(':')) || /时间|datetime|timestamp/i.test(key) ? 'datetime' : 'date',
      places: 0,
    }
  const measured = values.filter((v) => !!numericText(v, true))
  const symbols = new Set(measured.map(currency).filter((item): item is ColumnKind => !!item))
  const explicit = currency(key)
  const money = !!explicit || moneyHeader.test(key) || symbols.size > 0
  let digits = 0,
    normal = 0,
    percent = 0,
    ratioDigits = 0
  for (const v of values) {
    const n = numericText(v, money)
    if (!n) continue
    if (n.includes('%')) percent++
    else normal++
    const precision = n.match(/\.(\d+)/)?.[1].length || 0
    digits = Math.max(digits, precision)
    ratioDigits = Math.max(ratioDigits, precision - (n.includes('%') ? 0 : 2))
  }
  const pct =
    (pctHeader.test(key) &&
      (!/(?:功率|速率|汇率|帧率|心率|频率|分辨率|脉率)/.test(key) || key.includes('%'))) ||
    (percent > 0 && normal === 0)
  const kind: ColumnKind = pct
    ? 'percent'
    : (explicit ??
      (symbols.size === 1
        ? [...symbols][0]
        : money
          ? /(?:^|[（(\/])元[)）]?$/.test(key)
            ? 'cny'
            : 'amount'
          : countHeader.test(key)
            ? 'count'
            : normal
              ? 'number'
              : 'plain'))
  const floor = kind === 'percent' ? 1 : moneyKinds.has(kind) ? 2 : 0
  // A fractional input such as 0.425 should display as 42.5%.
  if (pct) digits = ratioDigits
  return { kind, places: Math.min(12, Math.max(floor, digits)) }
}

export function generatedAtom(
  sheet: Worksheet,
  y: number,
  x: number,
  raw: string,
  ordinary: (s: string) => Atom,
): Atom {
  if (!raw) return null
  if (raw.startsWith("'")) return raw.slice(1)
  const kind = sheet.generated?.columns[x]?.kind
  if (!y || kind === 'text') return raw
  if (kind === 'date' || kind === 'datetime') return dateNumber(raw) ?? raw
  const n = numericText(raw, !!kind && moneyKinds.has(kind))
  if (n !== undefined) return ordinary(n)
  if (/^(?:true|false)$/i.test(raw.trim())) return ordinary(raw)
  return raw
}

function styleFor(sheet: Worksheet, row: number, col: number, value: number) {
  const raw = sheet.rows[row]?.[col]?.trim() || ''
  let { kind = 'plain', places = 0 } = sheet.generated?.columns[col] ?? {}
  if (raw.startsWith('=')) {
    if (kind === 'text') kind = 'plain'
  } else if (/[%％]$/.test(raw)) kind = 'percent'
  else if (kind === 'percent' && Math.abs(value) > 1) kind = 'number'
  else if (moneyKinds.has(kind)) kind = currency(raw) ?? kind
  return { kind, places, raw }
}
const currencySymbol = (kind: ColumnKind) =>
  kind === 'cny' ? '¥' : kind === 'usd' ? '$' : kind === 'eur' ? '€' : ''
const fixed = (places: number) => (places ? '.' + '0'.repeat(places) : '')
export function defaultFormat({ kind, places }: ColumnStyle): string | undefined {
  if (kind === 'text') return '@'
  if (kind === 'date' || kind === 'datetime') return kind === 'date' ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm:ss'
  if (kind === 'percent') return '0' + fixed(Math.max(1, places)) + '%'
  if (moneyKinds.has(kind)) {
    const symbol = currencySymbol(kind)
    return (symbol ? '"' + symbol + '"' : '') + '#,##0' + fixed(Math.max(2, places))
  }
}
export function cellFormat(sheet: Worksheet, row: number, col: number, value: number): string {
  const style = styleFor(sheet, row, col, value)
  const selected = defaultFormat(style)
  if (selected) return selected
  const { kind, places, raw } = style
  if (['number', 'count'].includes(kind) || raw.startsWith('=')) {
    if (!places && !Number.isInteger(value)) return 'General'
    return '#,##0' + fixed(places)
  }
  return 'General'
}
const decimal = new Map<number, Intl.NumberFormat>()
export function generatedDisplay(sheet: Worksheet, row: number, col: number, value: number) {
  const { kind, places } = styleFor(sheet, row, col, value)
  if (kind === 'date' || kind === 'datetime') return calendar(value, kind === 'datetime')
  if (kind === 'percent') return formattedPercent(value, cellFormat(sheet, row, col, value))
  if (moneyKinds.has(kind) || (['number', 'count'].includes(kind) && places)) {
    const p = moneyKinds.has(kind) ? Math.max(2, places) : places
    let nf = decimal.get(p)
    if (!nf) {
      nf = new Intl.NumberFormat('zh-CN', {
        minimumFractionDigits: p,
        maximumFractionDigits: p,
        useGrouping: true,
      })
      decimal.set(p, nf)
    }
    return currencySymbol(kind) + nf.format(value)
  }
}
