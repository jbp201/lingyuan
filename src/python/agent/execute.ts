import { toast } from '../../core/app'
import type { ToolResult } from '../../engine'
import { delimited, readDelimited } from '../../studio/sheets/delimited'
import type { RunInput } from '../contracts'
import { runPython } from '../runner'
import { reportFor } from '../research/analysis'
import { current, saveAnalysis, type AnalysisRun } from './archive'
import { feedback } from './feedback'
import { tableName, type Plan } from './plan'

/** Only run after approval. Rebuild the actual frame from the signed-off column subset. */
export function approvedInput(plan: Plan): RunInput {
  const { table, fields, method } = plan
  const [header, ...data] = readDelimited(table.csv, ',')
  if (data.length !== table.rows || JSON.stringify(header) !== JSON.stringify(table.columns))
    throw new Error('所选表格与送审时不一致，请重新选择。')
  const indices = fields.map((field) => header.indexOf(field))
  if (indices.includes(-1)) throw new Error('请重新确认分析字段。')
  const rows = data.map((row) => indices.map((i) => row[i] ?? ''))
  const params = { ...plan.params }
  if (method === 'welch' && !params.first && !params.second) {
    const i = fields.indexOf(String(params.group))
    const groups = [...new Set(rows.map((row) => row[i].trim()).filter(Boolean))]
    if (groups.length !== 2 || groups.some((name) => name.length > 100 || /\p{Cc}/u.test(name)))
      throw new Error('自动分组要求恰好两个非空组名。请在问题中明确组 A 和组 B 的名称，或先整理分组列。')
    ;[params.first, params.second] = groups
  }
  const csv = delimited([fields, ...rows])
  return {
    filename: 'analysis.py',
    source: plan.source,
    datasets: [{ name: tableName, csv }],
    params,
    stdin: '',
  }
}

export async function perform(owner: string, plan: Plan, signal: AbortSignal): Promise<ToolResult> {
  current(owner, signal)
  try {
    const input = approvedInput(plan)
    const result = await runPython(input, signal, () => {}, 45)
    current(owner, signal)
    if (result.error)
      throw new Error(
        result.error.message.split('\n').filter(Boolean).at(-1)?.slice(0, 220) || '计算未完成。',
      )
    const report = reportFor(input, result)
    if (plan.method !== 'summary' && !report) throw new Error('未获得完整分析记录，请减少表格大小后重试。')
    const { method, table, title } = plan
    const example = !!table.example
    const reply = feedback(method, table.shareSummary, example, result.output, report)
    const record: AnalysisRun = {
      id: crypto.randomUUID(),
      title: plan.localName ? title + ' · ' + plan.localName.replace(/\.csv$/i, '') : title,
      at: Date.now(),
      method,
      example,
      rows: table.rows,
      input,
      output: result.output,
      report,
      shared: table.shareSummary,
      feedback: reply,
      elapsed: result.elapsed,
      csvFiles: result.files
        .filter((file) => file.name.endsWith('.csv'))
        .map((file) => ({
          name: file.name,
          csv: new TextDecoder().decode(file.bytes),
        })),
    }
    current(owner, signal)
    await saveAnalysis(owner, record, signal)
    current(owner, signal)
    return { text: reply, reference: 'python:' + record.id }
  } catch (error) {
    current(owner, signal)
    toast(
      '本机分析未完成。' +
        (error instanceof Error ? error.message.slice(0, 240) : '请检查所选变量和数据。'),
      'alert',
    )
    return {
      ok: false,
      text: '本机分析未完成。错误详情仅在原设备显示，未返回数据。请用户核对后再决定是否重试。',
    }
  }
}
