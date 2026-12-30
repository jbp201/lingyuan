import common from './common.py?raw'
import inference from './student.py?raw'
import paired from './paired.py?raw'
import welch from './welch.py?raw'
import regression from './regression.py?raw'
import clean from './clean.py?raw'
import survey from '../survey/survey.py?raw'
import likert from '../survey/likert.py?raw'
import crosstab from '../survey/crosstab.py?raw'
import { isSurvey, surveyMethods, type SurveyMethod } from '../survey/model'
import type { RunInput, RunSummary } from '../contracts'
import { dataset, exampleData, readRows, type Dataset } from '../data'

export const methods = {
  welch: { name: '独立两组', summary: '比较两群不同对象的均值，允许两组方差不同。' },
  paired: { name: '配对前后测', summary: '同一对象的两次测量放在同一行，每对只计算一个差值。' },
  regression: { name: '线性回归', summary: '量化两个连续变量的线性关系，检查残差与高影响点。' },
  clean: { name: '清洗记录', summary: '从文本副本开始，明确选择去空白、缺失标记和整行去重规则。' },
}
export type Method = keyof typeof methods
export type ReportKind = Method | SurveyMethod
export interface Fields {
  group: string
  x: string
  y: string
  first: string
  second: string
  id: string
  confidence: number
  trim: boolean
  markers: string
  dropBlank: boolean
  dropDuplicates: boolean
}

export function classroom(): Dataset {
  return dataset('课堂示例 · 模拟阅读训练', [
    ['学员编号', '班组', '练习小时', '前测', '后测'],
    ['A01', '甲', '1', '55', '59'],
    ['A02', '甲', '2', '64', '68'],
    ['A03', '甲', '3', '61', '64'],
    ['A04', '甲', '4', '72', '77'],
    ['A05', '甲', '5', '76', '78'],
    ['A06', '甲', '6', '69', '80'],
    ['A07', '甲', '7', '', '82'],
    ['B01', '乙', '1', '59', '57'],
    ['B02', '乙', '2', '66', '69'],
    ['B03', '乙', '3', '62', '61'],
    ['B04', '乙', '4', '65', '69'],
    ['B05', '乙', '5', '67', '70'],
    ['B06', '乙', '', '70', '76'],
    ['B07', '乙', '7', '74', ''],
  ])
}

// A user file can have the same name as one of the built-in exercises.
export function isMeasurementExample({ csv }: Pick<Dataset, 'csv'>) {
  return csv === classroom().csv || csv === exampleData().csv
}

const numericText = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
const numeric = (text: string) => numericText.test(text.trim()) && Number.isFinite(Number(text))
const identifier = (field: string) =>
  /^(?:学员|学生|对象|被试|受试者|参与者|样本|用户)?编号$|^(?:participant|student|person|subject|user)?[ _-]?id$/i.test(
    field,
  )
export function columns(data: Dataset) {
  const rows = readRows(data)
  const fields = data.columns
  const numericColumns = fields.filter((_, i) => {
    let count = 0
    for (const row of rows) if (numeric(row[i] ?? '') && ++count >= 2) return true
    return false
  })
  const choices = (name: string) => {
    const i = fields.indexOf(name)
    return [...new Set(rows.map((row) => row[i]?.trim() ?? '').filter(Boolean))].slice(0, 300)
  }
  const candidates = fields.filter((name) => !identifier(name))
  const grouping =
    candidates.find((name) => choices(name).length === 2) ??
    candidates.find((name) => !numericColumns.includes(name)) ??
    candidates[0] ??
    fields[0]
  function defaults(kind: Method): Fields {
    const levels = choices(grouping)
    const y =
      numericColumns.find((name) => /后测|后评分|post.?test|^y$/i.test(name)) ??
      numericColumns.findLast((name) => !identifier(name) && (kind !== 'welch' || name !== grouping)) ??
      ''
    const others = numericColumns.filter((name) => name !== y && !identifier(name))
    const x =
      (kind === 'paired'
        ? others.find((name) => /前测|前评分|pre.?test/i.test(name))
        : others.find((name) => /时长|小时|剂量|^x$/i.test(name))) ??
      others.find((name) => name !== grouping) ??
      others[0] ??
      ''
    const id =
      fields.find((name) => identifier(name) && ![kind === 'welch' ? grouping : x, y].includes(name)) ?? ''
    return {
      group: grouping,
      x,
      y,
      first: levels[0] ?? '',
      second: levels[1] ?? '',
      id,
      confidence: 95,
      trim: true,
      markers: '',
      dropBlank: true,
      dropDuplicates: false,
    }
  }
  return { fields, rows, numericColumns, choices, defaults }
}

export function inspect(kind: Method, info: ReturnType<typeof columns>, config: Fields) {
  const { x, y, id, group, first, second } = config
  const { fields, rows, numericColumns } = info
  const ids = new Set<string>()
  const selected = kind === 'welch' ? [group, y] : [x, y]
  let used = 0,
    a = 0,
    b = 0
  let error = ''
  if (kind === 'clean') return { used: rows.length, a, b, error: !rows.length ? '主表没有数据行。' : '' }
  if (!numericColumns.includes(y) || (kind !== 'welch' && !numericColumns.includes(x)))
    error = '请选择至少含两个数值的字段。'
  else if (selected[0] === selected[1]) error = '请为两个分析变量选择不同的字段。'
  else if (id && selected.includes(id)) error = '对象编号和分析变量需要分开。'
  else if (kind === 'welch' && (!first || !second || first === second)) error = '请选择两个不同的组别。'
  const xAt = fields.indexOf(x),
    yAt = fields.indexOf(y),
    gAt = fields.indexOf(group),
    idAt = fields.indexOf(id)
  for (const row of rows) {
    if (!numeric(row[yAt] ?? '')) continue
    if (kind === 'welch') {
      const key = row[gAt]?.trim()
      if (key === first) a++
      else if (key === second) b++
      else continue
    } else if (!numeric(row[xAt] ?? '')) continue
    if (id) {
      const token = row[idAt]?.trim()
      if (!token || ids.has(token)) error ||= '有效记录中有空白或重复编号。请核对是否存在同一对象多行记录。'
      ids.add(token)
    }
    used++
  }
  if (kind === 'welch' && Math.min(a, b) < 2) error ||= '每组至少需要两条有效记录。'
  if (kind !== 'welch' && used < (kind === 'paired' ? 2 : 3)) error ||= '有效记录不足，请重新选择字段。'
  return { used, a, b, error }
}

const header = '# 灵元科研分析 · 1 · '
const methodsPy = { paired, welch, regression, clean, likert, crosstab }
export function settings(method: Method, fields: Fields): RunInput['params'] {
  const { x, y, group, id, first, second, confidence, trim, markers, dropBlank, dropDuplicates } = fields
  if (method === 'clean')
    return { trim, markers: markers.replace(/[，、；;]/g, ','), dropBlank, dropDuplicates }
  return method === 'welch' ? { group, y, first, second, id, confidence } : { x, y, id, confidence }
}
export function codeFor(method: ReportKind, filename: string, params: RunInput['params']) {
  const value = (item: unknown) =>
    typeof item === 'boolean' ? (item ? 'True' : 'False') : JSON.stringify(item)
  return [
    header + (isSurvey(method) ? surveyMethods[method].name : methods[method].name),
    '# 变量、方向与处理选项可在下方调整。工作室中的同名运行参数覆盖默认设置。',
    '# 独立运行需 Python、pandas 和 NumPy。输入放入 data 目录，分析副本写入 output。',
    'from pathlib import Path',
    'import json, math, platform',
    'import numpy as np',
    'import pandas as pd',
    '',
    '_filename = ' + value(filename),
    '_options = {',
    ...Object.entries(params).map(([key, item]) => '    ' + value(key) + ': ' + value(item) + ','),
    '}',
    '',
    methodsPy[method].trim(),
    '',
    ...(isSurvey(method) ? [survey.trim(), ''] : method === 'clean' ? [] : [inference.trim(), '']),
    common.trim(),
    '',
  ].join('\n')
}

/** Reopen the field picker only for our own unmodified template. The
 * settings block contains flat JSON scalars and is never evaluated. */
export function surveyDefaults(source: string, filename: string) {
  const code = source.replace(/\r\n?/g, '\n')
  const kind = (Object.keys(surveyMethods) as SurveyMethod[]).find((key) =>
    code.startsWith(header + surveyMethods[key].name + '\n'),
  )
  if (!kind) return
  const block = /\n_options = \{\n([\s\S]*?)\n\}/.exec(code)
  if (!block) return
  try {
    const params = JSON.parse('{' + block[1].trim().replace(/,$/, '') + '}') as RunInput['params']
    if (code === codeFor(kind, filename, params)) return { kind, params }
  } catch {
    /* Regular custom scripts are not survey presets. */
  }
}

export interface ResearchReport {
  version: 1
  kind: ReportKind
  method: string
  variable: string
  direction: string
  total: number
  used: number
  excluded: string[]
  findings: string[]
  assumptions: string[]
  limitations: string[]
  chartNote: string
  interval?: {
    estimate: number
    lower: number
    upper: number
    confidence: number
    t: number
    p: number
    se: number
    df: number
  }
  measures: Record<string, number | null>
  versions: Record<string, string>
  settings: RunInput['params']
  defaults: RunInput['params']
}
export function reportFor(input: RunInput, result: RunSummary) {
  if (result.error || !input.source.startsWith(header)) return
  const file = result.files.find((row) => row.name === '分析记录.json')
  if (!file || file.bytes.length > 64000) return
  try {
    const data = JSON.parse(new TextDecoder().decode(file.bytes)) as ResearchReport
    if (
      (!Object.hasOwn(methods, data.kind) && !isSurvey(data.kind)) ||
      data.version !== 1 ||
      !input.datasets.length ||
      ![data.method, data.variable, data.direction, data.chartNote].every(
        (value) => typeof value === 'string',
      ) ||
      ![data.total, data.used].every(Number.isSafeInteger) ||
      data.used > data.total ||
      data.used < 0
    )
      return
    for (const items of [data.findings, data.assumptions, data.limitations, data.excluded]) {
      if (!Array.isArray(items) || !items.every((item) => typeof item === 'string')) return
    }
    if (data.interval) {
      const { lower, upper, estimate, confidence, p, t, se, df } = data.interval
      if (
        ![lower, upper, estimate, confidence, p, t, se, df].every(Number.isFinite) ||
        lower > estimate ||
        upper < estimate
      )
        return
    }
    if (!data.settings || !data.versions || !data.measures) return
    return data
  } catch {
    return
  }
}
