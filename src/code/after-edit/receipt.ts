import type { Checkpoint } from '../contracts'
import type { Position } from './visibility'
import { languageName } from '../syntax'

export function categoryFor(path: string) {
  const language = languageName(path)
  if (language === 'JSON') return 'JSON 结构'
  if (language === 'HTML') return 'HTML 标记'
  if (language === 'JavaScript' || language === 'TypeScript' || language === 'Python' || language === 'CSS')
    return language + ' 语法'
}

export const reasons = {
  off: '已关闭自动检查',
  unavailable: '本机检查暂不可用',
  timeout: '本机检查超时',
  version: '保存版本已变化或无法核实',
  format: '部分文件类型不适用',
  limit: '超过快速检查上限',
  omitted: '部分提示不适合展示',
  stopped: '检查未完成',
  budget: '回执空间有限',
} as const
export type Reason = keyof typeof reasons
export type Checked = { path: string; category: string; positions: Position[] }
export type Summary = {
  status: 'checked' | 'issues' | 'partial' | 'skipped' | 'off' | 'unfinished'
  checked: number
  issues: number
  skipped: number
  files?: Checked[]
  reasons?: Reason[]
}

export function skipped(count: number, reason: Reason): Summary {
  return {
    status: reason === 'off' ? 'off' : reason === 'stopped' ? 'unfinished' : 'skipped',
    checked: 0,
    issues: 0,
    skipped: count,
    reasons: [reason],
  }
}

/** Small contexts must keep a complete JSON success receipt. The original
 * checkpoint id is also the unchanged local undo reference. */
export function receipt(checkpoint: Pick<Checkpoint, 'paths' | 'id'>, syntax: Summary, budget?: number) {
  const { paths, id } = checkpoint
  const limit = Number.isFinite(budget) ? Math.max(2, Math.min(3800, Math.floor(budget!))) : 3800
  const savedCount = paths.length
  const pack = (saved: string[], summary: object) =>
    JSON.stringify({
      saved,
      checkpoint: id,
      savedCount: saved.length < savedCount ? savedCount : undefined,
      syntax: summary,
    })
  let text = pack(paths, syntax)
  if (text.length > limit) {
    const compact: Summary = {
      ...syntax,
      files: undefined,
      reasons: [...new Set<Reason>(['budget', ...(syntax.reasons ?? [])])],
    }
    const names = paths.slice()
    while (names.length && pack(names, compact).length > limit) names.pop()
    // Keep complete diagnostic rows before quiet files; each is optional.
    if (syntax.files) {
      const files: Checked[] = []
      for (const item of [...syntax.files].sort((a, b) => b.positions.length - a.positions.length)) {
        const first = { ...item, positions: item.positions.slice(0, 1) }
        if (pack(names, { ...compact, files: [...files, first] }).length <= limit) files.push(first)
      }
      if (files.length) compact.files = files
    }
    text = pack(names, compact)
  }
  if (text.length > limit)
    text = JSON.stringify({
      savedCount,
      checkpoint: id,
      syntax: { status: syntax.status, issues: syntax.issues },
    })
  if (text.length > limit) text = JSON.stringify({ savedCount, syntax: syntax.status })
  if (text.length > limit) text = JSON.stringify({ savedCount })
  if (text.length > limit) text = '{}'
  return { text, reference: id }
}
