import { splitTableRow } from '../sheets/delimited'
import type { Slide } from '../model'
import { chartType } from './arrange'
import type { Draft } from './author-input'
import { noteText } from './brief-structure'
import { gridText, isData, numeric, readGrid, toChart, type ChartData, type Grid } from './data'
import { plainLine } from './format'
import { em } from './typography'

type Plot = ChartData['kind']
type Intent = Plot | 'auto' | 'table' | 'unsupported'
const chartName =
  /横向柱(?:状|形)?图|水平柱(?:状|形)?图|横条图|条[形状]图|折线图?|趋势图|线形图|柱[形状]图|柱图|饼[状形]?图|环[形状]图|散点图|雷达图|瀑布图|双轴图|堆[积叠]图|数据可视化|统计图(?:表)?|绘制图表|图表|制图|(?:line|column|bar|pie|scatter)\s*charts?\b/gi
function kind(value: string): Intent {
  if (/横向|水平|条[形状]|横条图|bar/i.test(value)) return 'bars'
  if (/折线|趋势|线形|line/i.test(value)) return 'line'
  if (/柱|column/i.test(value)) return 'columns'
  if (/图表|统计图|可视化|制图/.test(value)) return 'auto'
  return 'unsupported'
}
const tableTitle = /明细表|清单|原始记录|核对表|对照表|对比表|数据表格|表格页/
function wanted(text: string): Intent[] {
  if (/(?:只(?:做|要|用|保留)|仅(?:做|用|要|保留))[^，。；\n]{0,5}表格|纯表格/.test(text)) return ['table']
  const options: Intent[] = []
  let denied = false
  for (const match of text.matchAll(chartName)) {
    const lead = text
      .slice(Math.max(0, match.index! - 18), match.index)
      .split(/[,;，。；\n]/)
      .at(-1)!
    if (
      /(?:不(?:要|用|必|需(?:要)?|想要|做|添加)|无需|禁止|避免|去掉|请勿|别)(?:把|将|表格?|数据|原始|自动|制作|使用|添加|插入|生成|做成|转换?成|转换?为|绘制|改成|配|用|做|放|画|加|任何|原生|可编辑|的|\s)*$/i.test(
        lead,
      )
    ) {
      denied = true
      continue
    }
    if (/(?:堆叠|堆积|双轴|组合|百分比堆积|堆栈)\s*$/.test(lead)) options.push('unsupported')
    else options.push(kind(match[0]))
  }
  if (options.some((v) => v !== 'auto')) return options.filter((v) => v !== 'auto')
  if (!options.length && (denied || /保留(?:原始|数据)?表格|以表格(?:为准|呈现)|不要转图/.test(text)))
    return ['table']
  return options
}
function pageNumber(token: string) {
  if (/^\d+$/.test(token)) return Number(token)
  const n = (s: string) => '〇一二三四五六七八九'.indexOf(s)
  const [a, b] = token.split('十')
  return b === undefined ? n(a) : (a ? n(a) : 1) * 10 + (b ? n(b) : 0)
}
function preferences(raw: string) {
  const text = raw.normalize('NFKC')
  const pages = new Map<number, Intent[]>()
  const points = [
    ...text.matchAll(/(?:第\s*([\d一二三四五六七八九十]{1,3})\s*[页张]|\b(?:slide|p)\s*(\d{1,3})\b)/gi),
  ]
  const global = wanted(text.slice(0, points[0]?.index))
  for (const [i, ref] of points.entries()) {
    const section = text.slice(ref.index! + ref[0].length, points[i + 1]?.index)
    const needs = wanted(section)
    if (needs.length || /表格|核对表|对照表|清单/.test(section))
      pages.set(pageNumber(ref[1] || ref[2]), needs.length ? needs : ['table'])
  }
  return {
    global,
    pages,
    once:
      global.length === 1 &&
      /(?:只|仅)?(?:要|画|做|配|含|加|插入|绘制|生成)?\s*(?:1|一)\s*[张幅个]\s*(?:可编辑的?|原生的?)?(?:折线图|条形图|柱[状形]图|图表)/.test(
        text,
      ),
  }
}

const clean = (t: string) => t.trim().replace(/\*\*([^*]+)\*\*|`([^`]+)`/g, (_m, a, b) => a ?? b)
const separator = (line: string) =>
  line.includes('|') && splitTableRow(line).every((v) => /^:?-+:?$/.test(v))
type Exhibit = { grid: Grid; context: string[]; original: string }
function exhibit(d: Draft): Exhibit | undefined {
  if (d.grid) return { grid: d.grid, context: [], original: d.body }
  const lines = d.body
    .split('\n')
    .map((t) => (t.includes('\t') ? t : t.trim()))
    .filter((s) => s.trim())
  if (lines.length < 2) return
  const rule = lines.findIndex((s, i) => i > 0 && separator(s))
  const delimiter = rule >= 1 ? '|' : '\t'
  const start = rule >= 1 ? rule - 1 : lines.findIndex((t) => t.includes('\t'))
  if (start >= 0) {
    let end = start
    while (end < lines.length && lines[end].includes(delimiter)) end++
    // A final empty TSV cell may lose its trailing tab when the enclosing
    // outline is trimmed. Never turn that category into a caption.
    if (delimiter === '\t') end = lines.length
    if (end - start < 2 || (rule >= 1 && (end - start < 3 || lines.slice(rule + 1, end).some(separator))))
      return
    const context = [...lines.slice(0, start), ...lines.slice(end)]
    if (context.some((s) => /[|\t]/.test(s))) return
    const original = lines.slice(start, end).join('\n')
    const body = lines
      .slice(start, end)
      .filter((_, i) => rule < 1 || i !== 1)
      .join('\n')
    return { grid: readGrid(body), context: context.map(plainLine), original }
  }
  // A complete, explicitly labelled series can also be supplied as bullets.
  // Never read numbers from free-form claims, slide notes or the request.
  const pairs = lines.map((line) =>
    plainLine(line).match(/^([^:：|]{1,36})\s*[:：]\s*([+\-−\d.．￥¥][^\s:：|]*(?:\s*[^\s:：|]+)?)$/u),
  )
  const first = pairs.findIndex(Boolean)
  const last = pairs.map(Boolean).lastIndexOf(true)
  if (first >= 0 && last > first && pairs.slice(first, last + 1).every(Boolean)) {
    const rows = pairs.slice(first, last + 1).map((m) => [m![1].trim(), m![2].trim()])
    if (
      rows.some(
        (row) =>
          !numeric(
            row[1]
              .normalize('NFKC')
              .replace(/^[¥$€]/, '')
              .replace(suffix, ''),
          ),
      )
    )
      return
    const category = rows.every((r) => /^\d+\s*月$/.test(r[0])) ? '月份' : '类别'
    const series = d.title.replace(/[（(]?(?:折线图|柱[形状]图|条形图|走势图|趋势图)[)）]?$/, '').trim()
    return {
      grid: { header: [category, series && em(series) <= 14 ? series : '数值'], rows },
      context: lines
        .slice(0, first)
        .concat(lines.slice(last + 1))
        .map(plainLine),
      original: lines.slice(first, last + 1).join('\n'),
    }
  }
  if (lines.length >= 3 && lines.every((l) => l.includes(',')) && !lines.some((l) => l.includes('|'))) {
    const grid = readGrid(lines.join('\n'))
    if (
      grid.header.length >= 2 &&
      grid.header.length <= 5 &&
      grid.rows.every((row) => row.slice(1).every((s) => !!numeric(s)))
    )
      return { grid, context: [], original: d.body }
  }
}

const suffix =
  /(个百分点|人次|次数|万元|亿元|千元|元|人|名|件|单|台|册|份|场|门|项|个|次|组|小时|分钟|毫秒|周|天|秒|分|公里|千米|吨|公斤|千克|克|千瓦时|平方[千]?米|km|kg|ms|MB|GB|%)$/i
const invalidHeader = /(?:学号|工号|编号|条码|邮编|身份证|电话|手机号|代码|序号|^id$|^code$)/i
const totals = /^(?:合计|总计|小计|累计|总和|平均(?:值)?|汇总|total|subtotal|average)[:：]?$/i
const norm = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
function headerUnit(label: string) {
  const name = label.normalize('NFKC').trim()
  const explicit = name.match(/(?:\(|\/|单位\s*[:：]?)\s*([^()\s/]{1,8})\)?$/)?.[1]
  if (explicit && !/^(?:n|样本量|样本数)\s*[:=]/i.test(explicit)) return explicit
  if (/%$/.test(name)) return '%'
  if (/人次$/.test(name)) return '人次'
  if (/人数$/.test(name)) return '人'
  if (/件数$/.test(name)) return '件'
  if (/次数$/.test(name)) return '次'
  return ''
}
function seriesGrid(input: Grid): Grid | undefined {
  if (input.header.length < 2 || input.header.length > 5 || !input.rows.length) return
  const header = input.header.map(clean),
    rows = input.rows.map((row) => row.map(clean))
  if (
    new Set(header.map(norm)).size !== header.length ||
    header.slice(1).some((s) => !s || invalidHeader.test(s))
  )
    return
  const keys = rows.map((r) => norm(r[0] || ''))
  if (keys.some((key) => !key || totals.test(key)) || new Set(keys).size !== keys.length) return
  const units = new Set<string>()
  for (let i = 1; i < header.length; i++) {
    const declared = headerUnit(header[i])
    const measures = new Set<string>()
    for (const row of rows) {
      let number = row[i]?.normalize('NFKC').trim() || ''
      const currency =
        number[0] === '¥' ? '元' : number[0] === '$' ? '美元' : number[0] === '€' ? '欧元' : ''
      if (currency) number = number.slice(1).trim()
      const tail = number.match(suffix)?.[1] || ''
      if (tail) number = number.slice(0, -tail.length).trim()
      if (currency && tail && currency !== tail && !(currency === '元' && /^[千万元亿]*元$/.test(tail)))
        return
      const unit = tail || currency
      if (!number || /^[+−-]?0\d/.test(number) || !numeric(number) || /[%％]/.test(number)) return
      if (number.split(/e/i)[0].replace(/\D/g, '').replace(/^0+/, '').length > 15) return
      if (declared && unit && norm(declared) !== norm(unit)) return
      const measure = unit || declared
      measures.add(measure)
      row[i] = number + (measure === '%' ? '%' : '')
    }
    if (measures.size !== 1) return
    const [measure] = measures
    if (measure && !declared && measure !== '%') header[i] += '（' + measure + '）'
    units.add(norm(measure))
  }
  if (units.size !== 1) return
  return { header, rows }
}

/** Created once for the current create_work request. The request only
 * selects a layout; every category, measure and citation comes from a
 * particular slide's own visible input. No extra model call is made. */
export function chartPlan(request: string) {
  const { global, pages, once } = preferences(request)
  const remaining = global.slice()
  const preserveTable =
    /(?:另(?:附|列|加|做)|提供|保留|附上|以及|并|和|与|及|、)\s*(?:一张|一个|原始|可编辑|数据|对照|汇总|明细|核对|的|\s)*表(?:格)?/.test(
      request,
    )
  let drawn = 0
  const asks = [...global, ...Array.from(pages.values()).flat()].some((v) => v !== 'table')
  return {
    notice(slides: Slide[]) {
      if (!asks) return
      const matches = (slide: Slide | undefined, kind: Intent) =>
        !!slide &&
        isData(slide.layout) &&
        slide.layout !== 'table' &&
        (kind === 'auto' || slide.layout === kind)
      if (!slides.some((s) => matches(s, 'auto')))
        return '本次未生成图表。请在同一页提供明确的类别与同一单位的数值。'
      const missed = [...pages]
        .filter(([n, needs]) => needs.some((k) => k !== 'table' && !matches(slides[n - 1], k)))
        .map(([n]) => n)
      if (missed.length) return '请核对第 ' + missed.join('、') + ' 页。指定图表未能按原页码排入。'
      if (global.some((k) => k !== 'table' && !slides.some((s) => matches(s, k))))
        return '部分指定图表未生成。每页可从一组同单位数据制作折线图、柱状图或条形图。'
    },
    apply(d: Draft, page: number) {
      const explicit = d.layout && isData(d.layout) && d.layout !== 'table' ? d.layout : undefined
      const local = pages.get(page)
      const choices = local ?? global
      const table = choices[0] === 'table'
      if (
        !local &&
        !explicit &&
        !table &&
        (preserveTable || choices[0] === 'auto') &&
        (tableTitle.test(d.title) || d.layout === 'table')
      )
        return false
      if (d.image || d.layout === 'equation' || (!choices.length && !explicit)) return false
      if (!local && once && drawn && !explicit) return false
      let source: Exhibit | undefined
      try {
        source = exhibit(d)
      } catch {
        return false
      }
      if (!source) return false
      const { grid, context, original } = source
      // A headerless TSV/CSV can look like a titled table with the first
      // measurement as a series name. Keep all rows visible in that case.
      const unclearHeader =
        !d.grid &&
        !original.includes('|') &&
        /[\t,]/.test(original.split('\n')[0]) &&
        grid.header.slice(1).every((v) => !!numeric(v)) &&
        !/^(?:月份?|年度?|季度|周期|阶段|日期|时间|项目|类别|分组|时段|部门|区域|产品|地区)$/u.test(
          grid.header[0],
        )
      const chartable = unclearHeader ? undefined : seriesGrid(grid)
      const advice = context.filter((v) =>
        /^(?:(?:图表|图形|配图|可视化)(?:类型|建议|形式|设计)?\s*[:：]\s*)?(?:用|采用|建议使用)?(?:[横纵]向)?(?:折线图|柱状图|柱形图|条形图|趋势图)[。.]?$/.test(
          v,
        ),
      )
      const hints: Intent[] = wanted([d.title, ...advice].join('\n')).filter((k) => k !== 'auto')
      const preference: Intent = chartable
        ? chartable.rows.length > 2 &&
          chartable.rows.every((r) => /^[一二三四五六七八九十]{1,3}月$/.test(r[0]))
          ? 'line'
          : chartType(chartable)
        : 'auto'
      const specific: Intent[] = (!local && remaining.length ? remaining : choices).filter(
        (k) => k !== 'auto',
      )
      const candidates: (Intent | undefined)[] = [explicit, ...hints]
      const matching = candidates.find((k) => k && specific.includes(k))
      const wantedKind = matching ?? specific[0] ?? explicit ?? hints[0] ?? preference
      if (
        !explicit &&
        !local &&
        !chartable &&
        !grid.rows.some((row) => row.slice(1).some((value) => /^[+\-−\d.]/.test(value)))
      )
        return false
      const valid =
        !table &&
        chartable &&
        (grid.rows.length > 1 || (wantedKind !== 'line' && (explicit || specific.length > 0))) &&
        wantedKind !== 'table' &&
        wantedKind !== 'unsupported' &&
        wantedKind !== 'auto'
      let result = grid
      d.layout = 'table'
      if (valid) {
        try {
          toChart(chartable, wantedKind)
          d.layout = wantedKind
          result = chartable
          drawn++
          const next = remaining.indexOf(wantedKind)
          if (next >= 0) remaining.splice(next, 1)
        } catch {
          /* Keep every original cell in the table. */
        }
      }
      d.grid = result
      d.body = gridText(result)
      const caption = context.filter((v) => {
        if (advice.includes(v)) return false
        const credit = v.match(/^(?:(?:数据|资料)?来源|source)\s*[:：]\s*(.+)$/i)
        if (!credit) return true
        if (!d.source) d.source = credit[1].trim()
        return d.source !== credit[1].trim()
      })
      if (caption.length) d.subtitle = [d.subtitle, ...caption].filter(Boolean).join('\n')
      if (advice.length) d.notes = noteText(d.notes, ...advice)
      if (gridText(result) !== gridText(grid) || (!original.includes('|') && !original.includes('\t')))
        d.notes = noteText(d.notes, '原始数据\n' + original)
      return !table
    },
  }
}
