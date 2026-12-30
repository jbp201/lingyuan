import type { ChatEntry, Thread } from '../../core/types'
import type { Tool, ToolArgs } from '../../engine/contracts'
import { supported } from '../compiler/protocol'
import { relativeName } from '../files'

export const actions = ['definition', 'references', 'symbols', 'diagnostics'] as const
export type LookupAction = (typeof actions)[number]
const isAction = (value: unknown): value is LookupAction => actions.some((item) => item === value)
export const lookupLabel: Record<LookupAction, string> = {
  definition: '定位定义',
  references: '查找引用',
  symbols: '查找符号',
  diagnostics: '项目类型检查',
}
const coord = { type: 'integer', minimum: 1 }
export const lookupSchema: Omit<Tool, 'execute'> = {
  name: 'code_lookup',
  risk: 'read',
  description:
    '只读已保存 JS/TS。definition、references 优先用 path 和 symbol（同名加 line），不猜 column。已知准确位置也可用 path、line、column（从1起，UTF-16）。symbols 用 symbol 查项目声明，仅 path 列大纲。diagnostics 检查项目。续查用 offset=nextOffset。编辑前仍须 read_file。',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...actions] },
      path: { type: 'string' },
      symbol: { type: 'string' },
      line: coord,
      column: coord,
      offset: { type: 'integer', minimum: 0 },
    },
    required: ['action'],
    additionalProperties: false,
  },
}
export function canLookup(thread: Thread, user: ChatEntry, windowTask = false) {
  return (
    typeof Worker !== 'undefined' &&
    !!thread.workspace &&
    !thread.origin &&
    !windowTask &&
    user.role === 'user' &&
    (user.mode === 'plan' || user.mode === 'execute') &&
    !user.sentBy &&
    !user.origin &&
    !user.windowTask &&
    !user.writing &&
    !user.planStep &&
    !user.onlyReply &&
    !user.attachments?.some((file) => file.analysis || file.work || file.sourceVersion)
  )
}
export type Request = {
  action: LookupAction
  path?: string
  symbol?: string
  line?: number
  column?: number
  offset: number
}
const invalid = () => Error('请为查询提供项目中已保存的 JS/TS 路径、准确名称或从 1 开始的行列。')
export function pathOf(value: unknown) {
  if (typeof value !== 'string' || !supported(value) || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) throw invalid()
  return relativeName(value.replace(/^\.[\\/]/, ''))
}
const validPosition = (n: unknown): n is number | undefined =>
  n === undefined || (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 2_097_153)
export function parseLookup(raw: ToolArgs): Request {
  const { action, path, symbol, line, column, offset = 0 } = raw
  const direct = action === 'definition' || action === 'references'
  if (
    !isAction(action) ||
    Object.keys(raw).some((key) => !['action', 'path', 'symbol', 'line', 'column', 'offset'].includes(key))
  )
    throw invalid()
  if (
    (direct && (!path || (!symbol && (!line || !column)))) ||
    (column !== undefined && line === undefined)
  )
    throw invalid()
  if (
    (!direct && (column !== undefined || line !== undefined)) ||
    (action === 'diagnostics' && symbol !== undefined)
  )
    throw invalid()
  if (!validPosition(line) || !validPosition(column)) throw invalid()
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset > 1800)
    throw Error('请按返回的 nextOffset 继续查看。')
  if (symbol !== undefined) {
    if (typeof symbol !== 'string' || !symbol || symbol.length > 160) throw invalid()
    const parts = symbol.split('.')
    if (
      parts.length > (action === 'symbols' ? 2 : 1) ||
      parts.some((part) => !/^#?[$_\p{ID_Start}][$_\p{ID_Continue}]*$/u.test(part))
    )
      throw Error('请使用单个标识符。项目声明查询也可使用“类型名.成员名”。')
  }
  if (action === 'symbols' && !symbol && !path)
    throw Error('查找项目声明需提供 symbol，查看单文件大纲需提供 path。')
  return { action, path: path === undefined ? undefined : pathOf(path), symbol, line, column, offset }
}
