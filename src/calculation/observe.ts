import type { ChatEntry } from '../core/types'
import type { Line } from './math'
import { functionInput, wideDigits } from './input'

export const question =
  /核算|计算|合计|总计|共计|共需|人数|多少|总数|总价|均值|算出|复算|增长率|完成率|一共|总共|算一下|算上|验算|总量|算算/
export const mathText = /\d\s*[+*×÷^/]\s*[\d.(]|\d\s*-\s*\d+(?:\.\d+)?\s*[=＝]|\d+\s*%\s*[=＝]/
const maxRows = 12
const units: Record<string, string> = { 位: '人', 名: '人', 人: '人' }
const unitOf = (raw: string) => units[raw] || raw
const groupAliases: Record<string, string> = { 小组: '组', 班级: '班', 班车: '车', 教室: '间', 房间: '间' }
const countGroup =
  /(?:^|[^0-9.,+\-−/])(\d{1,6})\s*(?:个|辆|间|支|份)?\s*(小组|组|班级|班车|班|桌|房间|教室|车|队|批|箱|件|袋|包|张|场|天|小时|周|月|次|人)[，,、：:\s]{0,8}每(?:一)?(?:个|辆|支)?\s*(小组|组|班级|班车|班|桌|间|车|队|批|箱|件|袋|包|张|场|天|小时|周|月|次|人)(?:有|配|放置|安排|包含|需要|需|可容纳|装)?\s*(\d{1,7}(?:\.\d{1,4})?)\s*(人|名|位|把|个|件|张|台|份|元|瓶|套|本|克|米|箱|包|页|分钟|小时|公里|千克)(?:[\u4e00-\u9fff]{0,6})?(?:[，,、\s]+(另有|另加|另需|另设|另外还有|加上|外加|再加|还有|扣除|减去)\s*(\d{1,7}(?:\.\d{1,4})?)\s*(人|名|位|把|个|件|张|台|份|元|瓶|套|本|克|米|箱|包|页|分钟|小时|公里|千克))?/g

export { wideDigits } from './input'
/** Extract a literal answer at the end, without treating an item ID or citation as a total. */
function lastClaim(answer: string) {
  const sentence = wideDigits(answer)
    .replace(/\[D\d+\]/gi, '')
    .replace(/[*_`]/g, '')
    .trim()
  if (sentence.length > 140 || sentence.includes('=') || sentence.includes('%')) return
  const match =
    /(?:^|[\s:=，。:：共计为需有])([+-]?\d+(?:\.\d+)?)\s*(?:位|名|人|把|个|件|张|台|份|元|瓶|套|本|克|米|箱|包|页|分钟|小时|公里|千克)?[。.!！]?$/.exec(
      sentence,
    )
  return match?.[1]
}
function batches(text: string, where: string, answer: string): Line[] {
  const found: Line[] = []
  for (const hit of wideDigits(text).matchAll(countGroup)) {
    const [, groups, one, each, amount, unit, op, extra, extraUnit] = hit
    if ((groupAliases[one] || one) !== (groupAliases[each] || each)) continue
    if (extra && unitOf(unit) !== unitOf(extraUnit)) continue
    const sign = op === '减去' || op === '扣除' ? '-' : '+'
    const expression = groups + ' × ' + amount + (extra ? ' ' + sign + ' ' + extra : '')
    const context = text.slice(hit.index! + hit[0].length, hit.index! + hit[0].length + 12)
    const start = hit.index! + (hit[0].match(/^\D/)?.[0].length || 0)
    const snippet = text
      .slice(start, hit.index! + hit[0].length + (context.match(/^[\u4e00-\u9fff]{1,6}/)?.[0].length || 0))
      .trim()
    const ambiguous =
      /^(?:[\u4e00-\u9fff]{0,4})?[,，\s]*(?:再加|另|还|扣除|减去|加上|外加|其中|包含|除去|另算|每)/.test(
        context,
      )
    found.push({
      label: extra ? '分组与增减项' : '分组小计',
      expression,
      unit: unitOf(unit),
      source: where + ' · ' + snippet,
      inferred: true,
      claim: !ambiguous ? lastClaim(answer) : undefined,
    })
    if (found.length === 4) break
  }
  return found
}

const equation =
  /(?:^|[^\d.,\w/+%×÷^*−\-－])([+−\-]?\({0,4}\d+(?:\.\d+)?%?\)*(?:[+−\-*×÷/^]\({0,4}[-+]?\d+(?:\.\d+)?%?\)*){1,22})=([+\-−]?\d+(?:\.\d+)?%?)(?![\d.,+−\-*×÷/^=])/g
export function equations(text: string, source: string): Line[] {
  const results: Line[] = []
  const raw = wideDigits(text.slice(0, 15000))
    .replace(/\\(?:times|cdot)\b/g, '×')
    .replace(/\\div\b/g, '÷')
  for (const sentence of raw.split(/[\n;。；]/)) {
    const compact = sentence.replace(/(?<=[0-9])[ \t]+(?=[0-9])/g, '；').replace(/[ \t]/g, '')
    const mark = compact.lastIndexOf('=')
    if (mark > 0 && mark <= 500 && functionInput(compact.slice(0, mark))) {
      const claim = compact.slice(mark + 1)
      if (/^[+\-−]?(?:\d+\.?\d*|\.\d+)%?$/.test(claim)) {
        const expression = compact.slice(0, mark)
        results.push({ label: source, expression, claim, source: expression + ' = ' + claim })
        if (results.length >= maxRows) return results
      }
      continue
    }
    for (const hit of compact.matchAll(equation)) {
      const expression = hit[1].trim().replace(/\s+/g, ' ')
      if (expression.length > 180) continue
      results.push({ label: source, expression, claim: hit[2], source: expression + ' = ' + hit[2] })
      if (results.length >= maxRows) return results
    }
  }
  return results
}

export function typedExpression(value: string, answer = ''): Line[] {
  const input = wideDigits(value)
    .trim()
    .replace(/^(?:请|帮我|麻烦)?\s*(?:算一下|计算|验算|核算|算算|求值|请计算)?[:：\s=]*/, '')
    .replace(/(?:=?(?:多少|等于多少|是几|是多少)?[?？。!]?)$/, '')
    .trim()
  if (functionInput(input)) return [{ expression: input, label: '输入的算式', claim: lastClaim(answer) }]
  if (
    !input ||
    input.length > 180 ||
    !/[0-9)%]\s*[+*/^×÷−-]/.test(input) ||
    !/^[\d+*/^×÷%−－.()\s-]+$/.test(input)
  )
    return []
  if (/^\d{2,4}[-/]\d{1,2}[-/]\d{1,2}$/.test(input)) return []
  return [{ expression: input, label: '输入的算式', claim: lastClaim(answer) }]
}
export function evidence(prompt?: ChatEntry, reply?: ChatEntry) {
  const list: Line[] = []
  const answer = reply?.text || ''
  const text = prompt?.text || ''
  for (const step of reply?.steps || []) {
    if (step.name !== 'calculate' || step.status !== 'success' || !Array.isArray(step.args?.items)) continue
    for (const it of step.args.items) {
      if (typeof it?.expression === 'string' && typeof it?.label === 'string')
        list.push({ expression: it.expression, label: it.label, source: '来自这次任务的本机工具调用' })
      if (list.length >= maxRows) return list
    }
  }
  const samples = [
    { raw: text, where: '问题' },
    ...(prompt?.attachments || [])
      .filter((v) => v.text && !v.analysis)
      .map((v, i) => ({ raw: v.text!, where: '材料 ' + (i + 1) })),
  ]
  if (question.test(text)) {
    const groups = samples.flatMap((m) => batches(m.raw.slice(0, 10000), m.where, answer))
    if (groups.length > 1)
      groups.forEach((g) => {
        g.claim = undefined
      })
    list.push(...groups.slice(0, 4))
  }
  list.push(...equations(answer, '回答中的算式'))
  list.push(...typedExpression(text, answer))
  if (text) list.push(...equations(text, '提问中的算式'))
  const seen = new Set<string>()
  return list
    .filter((row) => {
      const key = row.expression.replace(/\s/g, '') + '=' + row.claim
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, maxRows)
}
