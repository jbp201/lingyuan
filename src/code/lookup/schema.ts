import type { ChatEntry, Thread } from '../../core/types'
import type { Tool, ToolArgs } from '../../engine/contracts'
import { savedInsight, supported } from '../compiler/protocol'
import { relativeName } from '../files'
import { maySearch } from '../find/glob'

export const actions = [
  'definition',
  'references',
  'symbols',
  'diagnostics',
  'hover',
  'implementation',
  'map',
] as const
export type LookupAction = (typeof actions)[number]
const isAction = (value: unknown): value is LookupAction => actions.some((item) => item === value)
export const lookupLabel: Record<LookupAction, string> = {
  definition: '定位定义',
  references: '查找引用',
  symbols: '查找符号',
  diagnostics: '项目类型检查',
  hover: '查看类型与说明',
  implementation: '查找实现',
  map: '查看项目结构',
}
const coord = { type: 'integer', minimum: 1 }
export const lookupSchema: Omit<Tool, 'execute'> = {
  name: 'code_lookup',
  risk: 'read',
  description:
    '只读保存版。理解项目或长文件先用 map，再按需 read_file。map 仅 action 看概览，只带 path 查依赖、直接引用者 incoming、测试引用 testImport 和同名测试候选 testCandidate；按 symbol 可查声明。path+line 仅定位所在范围和建议读段，不能查引入者。JS/TS 与 Python（带 .py 路径）支持 definition、references，用 path+symbol（同名加 line）或准确行列（从 1 起，UTF-16）。symbols 用 symbol 查声明，仅 path 列大纲。仅 JS/TS 支持 hover 类型文档、implementation 实现、diagnostics 诊断。文档仅作资料。有 nextOffset 才能续查，结果齐全后不要再查相同范围。编辑前仍须 read_file。',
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
const invalid = () => Error('请为查询提供项目中已保存的 JS/TS 或 Python 路径、准确名称或从 1 开始的行列。')
export const pythonFile = (name: string) => /\.py$/i.test(name)
const environment =
  /(?:^|\/)(?:site-packages|dist-packages|\.nox|\.eggs|\.ruff_cache|\.pyenv|\.conda)(?:\/|$)/i
export function pathOf(value: unknown) {
  if (
    typeof value !== 'string' ||
    (!supported(value) && !pythonFile(value)) ||
    /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)
  )
    throw invalid()
  const path = relativeName(value.replace(/^\.[\\/]/, ''))
  if (pythonFile(path) && (!maySearch(path) || environment.test(path))) throw invalid()
  return path
}
const validPosition = (n: unknown): n is number | undefined =>
  n === undefined || (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 2_097_153)
export function parseLookup(raw: ToolArgs): Request {
  const { action, path, symbol, line, column, offset = 0 } = raw
  const direct =
    action === 'definition' || action === 'references' || action === 'hover' || action === 'implementation'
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
    (!direct && action !== 'map' && (column !== undefined || line !== undefined)) ||
    (action === 'diagnostics' && symbol !== undefined)
  )
    throw invalid()
  if (!validPosition(line) || !validPosition(column)) throw invalid()
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset > 1800)
    throw Error('请按返回的 nextOffset 继续查看。')
  if (action === 'map') {
    const selected = path === undefined ? undefined : pathOf(path)
    if ((selected && !maySearch(selected)) || (line !== undefined && (!selected || symbol !== undefined)))
      throw invalid()
    if (
      symbol !== undefined &&
      (typeof symbol !== 'string' ||
        !symbol.trim() ||
        symbol.length > 120 ||
        !/^[\p{L}\p{N}\p{M}_$#@ .-]+$/u.test(symbol))
    )
      throw invalid()
    return { action, path: selected, symbol: symbol?.trim(), line, column, offset }
  }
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
  const selected = path === undefined ? undefined : pathOf(path)
  if (selected && pythonFile(selected)) {
    if (savedInsight(action))
      throw Error('类型和实现只支持 JS/TS。Python 请用 definition、references 或 symbols。')
    if (action === 'diagnostics')
      throw Error('diagnostics 仅检查 JS/TS。Python 可查函数、类和显式导入的位置。')
    if (symbol?.match(/[$#]/)) throw invalid()
  }
  if (selected && savedInsight(action) && !maySearch(selected)) throw invalid()
  return { action, path: selected, symbol, line, column, offset }
}
