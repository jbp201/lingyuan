import type { ChatEntry } from '../core/types'
import type { AuditEntry, Tool } from '../engine'

export const progressName = 'update_progress'
const statuses = ['pending', 'in_progress', 'completed', 'blocked'] as const
type State = (typeof statuses)[number]
export type Item = { title: string; status: State }

function readItems(raw: unknown): Item[] | undefined {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 12) return
  const result: Item[] = []
  let active = false
  const titles = new Set<string>()
  for (const step of raw) {
    if (!step || typeof step.title !== 'string' || !statuses.includes(step.status)) return
    const title = step.title.replace(/\s+/gu, ' ').trim()
    if (!title || title.length > 96 || titles.has(title)) return
    if (step.status === 'in_progress') {
      if (active) return
      active = true
    }
    result.push({ title, status: step.status })
    titles.add(title)
  }
  return result
}

export function itemCounts(items: Item[]) {
  return {
    done: items.filter((s) => s.status === 'completed').length,
    current: items.find((s) => s.status === 'in_progress'),
    blocked: items.filter((s) => s.status === 'blocked').length,
    total: items.length,
  }
}

// Shared device snapshots contain the step summary only. Never put local task text here.
function countsOnly(list: Item[]) {
  const { done, total, blocked } = itemCounts(list)
  return '任务进度 · ' + done + '/' + total + ' 已完成' + (blocked ? ' · ' + blocked + ' 项受阻' : '')
}

const progressTool: Tool = {
  name: progressName,
  risk: 'read',
  description:
    '仅用于需要多个实际动作的复杂任务。用 2 至 12 个简短可验收事项更新本轮可见进度。每次给出完整清单，最多 1 项 in_progress。完成和受阻都按实际结果更新，可与相关工具同轮调用。不要写思考过程、凭证、文件内容。简单任务不使用。更新本身不会执行任务。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        minItems: 2,
        maxItems: 12,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'status'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 96 },
            status: { type: 'string', enum: statuses },
          },
        },
      },
    },
  },
  async prepare(args) {
    const list = readItems(args.items)
    if (!list) throw Error('进度项需要互不重复的简短标题，并且最多一项进行中。请重发整份清单。')
    return { summary: countsOnly(list) }
  },
  async execute(_args, ctx) {
    ctx.signal.throwIfAborted()
    return '进度已更新。请按实际结果继续工作，结束前核对未完成的事项。'
  },
}

export function progressTools(turn: ChatEntry): Tool[] {
  if (
    turn.mode !== 'execute' ||
    turn.onlyReply ||
    turn.writing ||
    turn.planStep ||
    turn.attachments?.some((a) => a.analysis || a.work || a.sourceVersion)
  )
    return []
  if (
    turn.composerMode === 'auto' &&
    turn.text.length < 72 &&
    !/(?:多步|多项|分步|逐项|逐个|分阶段|批量|进度|清单|先.{1,32}(?:再|然后|接着)|(?:拆分|核对|验证|合并|检查|修改).{1,30}(?:并|再|后)|\b(?:todo|progress|steps|then)\b)/isu.test(
      turn.text,
    )
  )
    return []
  return [progressTool]
}

export function progressRecord(steps: readonly AuditEntry[] | undefined) {
  if (!steps) return
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i]
    if (step.name !== progressName || step.status !== 'success') continue
    const list = readItems(step.args?.items)
    if (list) return { list, summary: countsOnly(list) }
    if (/^任务进度 · \d+\/\d+ 已完成(?: · \d+ 项受阻)?$/u.test(step.summary))
      return { list: undefined, summary: step.summary }
  }
}

export function leftover(list: Item[]) {
  const pending = list.filter((s) => s.status !== 'completed')
  if (!pending.length) return ''
  return (
    '请先核对上次的实际结果，继续处理以下未完成项。已完成的操作不用重复。\n' +
    pending.map((s) => '• ' + s.title + (s.status === 'blocked' ? '（先核实受阻原因）' : '')).join('\n')
  )
}
