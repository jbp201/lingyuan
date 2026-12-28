import type { HttpReply, LogRow } from './contracts'
import { check, EngineError, num, object, redact, str } from './common'
import { logRow } from './station-data'

export async function readLogExport(
  reply: HttpReply,
  signal: AbortSignal,
  progress?: (count: number) => void,
) {
  if (reply.status !== 200) {
    if (reply.status === 401) throw new EngineError('站点会话已过期，请重新登录后导出。', 'login', 401)
    throw new EngineError('站点没有完成导出（HTTP ' + reply.status + '）', 'export')
  }
  const records: LogRow[] = []
  let rest = ''
  let expected: number | undefined
  function oneLine(s: string) {
    let entry
    try {
      entry = object(JSON.parse(s))
    } catch {
      throw new EngineError('导出内容不完整，请缩短时间后重试。', 'partial')
    }
    if (expected !== undefined) throw new EngineError('服务返回了重复的结果行。', 'partial')
    if (entry.success === false)
      throw new EngineError(redact(str(entry.message)) || '站点目前未开启记录导出。', 'export')
    if (entry.success === true) {
      expected = num(object(entry.data).count, -1)
      return
    }
    if (records.length >= 20000)
      throw new EngineError('单次支持 20,000 条记录。请缩短时间范围或选择模型。', 'export')
    const row = logRow(entry)
    if (!row.id || !row.at) throw new EngineError('无法识别站点返回的一条使用记录。', 'partial')
    records.push(row)
    if (records.length % 200 === 0) progress?.(records.length)
  }
  const chunks = typeof reply.body === 'string' ? [reply.body] : reply.body
  for await (const chunk of chunks) {
    check(signal)
    const lines = (rest + chunk).split('\n')
    rest = lines.pop() || ''
    if (rest.length > 1800000) throw new EngineError('单条日志过大，无法导出。', 'export')
    for (const value of lines) if (value.trim()) oneLine(value.trim())
  }
  if (rest.trim()) oneLine(rest.trim())
  if (expected === undefined || expected !== records.length)
    throw new EngineError('站点没有确认全部记录已传回，未生成不完整报表。', 'partial')
  progress?.(records.length)
  return records
}
