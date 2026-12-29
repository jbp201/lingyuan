import type { RunInput } from '../contracts'
import { dataset, readRows, type Dataset } from '../data'

export const surveyMethods = {
  likert: { name: '问卷量表', label: '量表与信度' },
  crosstab: { name: '问卷交叉表', label: '分类交叉表' },
}
export type SurveyMethod = keyof typeof surveyMethods
export const isSurvey = (kind: string): kind is SurveyMethod => Object.hasOwn(surveyMethods, kind)
export type Survey = {
  kind: SurveyMethod
  items: string[]
  reverse: string[]
  low: string
  high: string
  x: string
  y: string
  id: string
  markers: string
}
export type Sheet = Pick<Dataset, 'name' | 'csv'>
export const itemLimit = 80
export const categoryLimit = 12

const labels = [
  '问卷编号',
  '来访时段',
  '常用区域',
  '标识清晰',
  '环境嘈杂',
  '座位舒适',
  '灯光充足',
  '桌面拥挤',
]
/** Original teaching data. Every digit is a raw item response, including
 * two negatively worded items. A few missing and invalid values are intentional. */
export function schoolSurvey() {
  const rows = [labels]
  const add = (period: string, zone: string, answers: string) => {
    for (const code of answers.split(' ')) {
      rows.push([
        'R' + String(rows.length).padStart(3, '0'),
        period,
        zone,
        ...Array.from(code, (c) => (c === '_' ? '' : c === '?' ? '偏低' : c === 'X' ? '未填' : c)),
      ])
    }
  }
  add('午间', '静读区', '42451 31542 52342 33443 41442 22433 53451 42552 41453 4_442')
  add('午间', '靠窗区', '52541 34333 33452 42442 43541 51442 42334 32X32')
  add('午间', '开放区', '23324 33433 43441 24?32')
  add('傍晚', '静读区', '31541 52542 21432 44542')
  add('傍晚', '靠窗区', '33434 32432 51452 42432 34343 42942')
  add('傍晚', '开放区', '24233 24234 35324 14325 34433 53343 43442 34234 25225 43343 34423 29_23')
  add('', '开放区', '42452')
  add('傍晚', '未填', '32442')
  return dataset('校园阅读空间满意度 · 合成问卷', rows)
}

export function selectColumns(table: Dataset, rows: string[][], names: string[]) {
  const indices = names.map((name) => table.columns.indexOf(name))
  if (indices.includes(-1)) throw new Error('原表字段发生了变化，请重新核对题项。')
  return dataset(table.name, [names, ...rows.map((row) => indices.map((i) => row[i] ?? ''))])
}

export function schoolExample(input: Sheet) {
  const example = schoolSurvey()
  if (input.csv === example.csv) return true
  // A survey project only keeps its selected columns. A name alone does
  // not establish that a table is the bundled example.
  if (input.name !== example.name) return false
  const first = input.csv.split(/\r?\n/, 1)[0].split(',')
  if (first.length < 2 || first.some((field) => !labels.includes(field))) return false
  return selectColumns(example, readRows(example), first).csv === input.csv
}

export function defaults(table: Dataset, kind: SurveyMethod = 'likert'): Survey {
  const demo = schoolExample(table)
  const available = (name: string) => demo && table.columns.includes(name)
  const items = labels.slice(3).filter(available)
  return {
    kind,
    items,
    reverse: [labels[4], labels[7]].filter(available),
    low: '1',
    high: '5',
    x: available(labels[1]) ? labels[1] : '',
    y: available(labels[2]) ? labels[2] : '',
    id: available(labels[0]) ? labels[0] : '',
    markers: demo ? '未填' : '',
  }
}

export function surveyFields(v: Survey) {
  const variables = v.kind === 'likert' ? v.items : [v.x, v.y]
  return v.id ? [v.id, ...variables] : variables
}
export function surveyOptions(v: Survey): RunInput['params'] {
  const common = { id: v.id, markers: v.markers.replace(/[，、；;]/g, ',') }
  if (v.kind === 'crosstab') return { ...common, x: v.x, y: v.y }
  // The studio contract accepts flat scalar parameters. JSON arrays keep
  // punctuation, quotes and separators in item names round-trippable.
  return {
    ...common,
    low: Number(v.low),
    high: Number(v.high),
    items: JSON.stringify(v.items),
    reverse: JSON.stringify(v.reverse),
  }
}
export function describeOptions(kind: SurveyMethod, config: RunInput['params']) {
  try {
    if (kind === 'likert') {
      const items = JSON.parse(String(config.items)),
        reverse = JSON.parse(String(config.reverse))
      return JSON.stringify({ ...config, items, reverse })
    }
  } catch {
    /* A custom script may use its own parameter types. */
  }
  return JSON.stringify(config)
}
export function restoreSurvey(table: Dataset, kind: SurveyMethod, params: RunInput['params']) {
  const result = defaults(table, kind)
  try {
    const fields = new Set(table.columns)
    const text = (value: unknown) => (typeof value === 'string' && fields.has(value) ? value : '')
    if (kind === 'likert') {
      const items = JSON.parse(String(params.items)),
        reverse = JSON.parse(String(params.reverse))
      if (
        !Array.isArray(items) ||
        !Array.isArray(reverse) ||
        items.length < 2 ||
        items.length > itemLimit ||
        new Set(items).size !== items.length ||
        new Set(reverse).size !== reverse.length ||
        ![...items, ...reverse].every(text) ||
        reverse.some((name) => !items.includes(name))
      )
        return
      result.items = items
      result.reverse = reverse
      result.low = String(params.low)
      result.high = String(params.high)
    } else {
      result.x = text(params.x)
      result.y = text(params.y)
      if (!result.x || !result.y || result.x === result.y) return
    }
    result.id = text(params.id)
    if (params.id && !result.id) return
    result.markers = String(params.markers ?? '')
  } catch {
    return
  }
  return result
}
