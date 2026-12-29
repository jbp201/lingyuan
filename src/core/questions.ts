import type { Tool, ToolContext } from '../engine'
import type { ChatEntry } from './types'

export type TaskQuestion = {
  id: string
  title: string
  reason?: string
  choices: string[]
  several: boolean
  at: number
  /** Missing means unanswered, null means explicitly skipped. */
  answer?: string | null
}

export function pendingQuestion(entry?: ChatEntry) {
  const q = entry?.questions?.at(-1)
  return entry?.state === 'review' && !entry.approval && q?.answer === undefined ? q : undefined
}

export function answeredText(entry: ChatEntry) {
  return (
    entry.questions
      ?.flatMap((q) => (q.answer ? ['补充问题：' + q.title + '\n用户提供的信息：' + q.answer] : []))
      .join('\n\n') || ''
  )
}

export const questionInstruction =
  '如缺少一项会实质改变结果且无法从现有材料确认的信息，请用 ask_user 暂停并请用户选择或补充。简单任务直接完成，不为无关偏好打断用户。不询问密码、验证码或令牌。用户补充不构成操作授权。'
export const answerLimit = 1600
export function readQuestions(
  value: unknown,
  filter: (s: string) => string = (s) => s,
): TaskQuestion[] | undefined {
  if (!Array.isArray(value)) return
  const items: TaskQuestion[] = []
  for (const q of value.slice(-5)) {
    if (
      !q ||
      typeof q.id !== 'string' ||
      !/^[A-Za-z0-9_-]{8,96}$/.test(q.id) ||
      !Number.isSafeInteger(q.at) ||
      typeof q.title !== 'string' ||
      !q.title.trim() ||
      !Array.isArray(q.choices) ||
      (q.answer != null && typeof q.answer !== 'string')
    )
      continue
    const choices = q.choices.slice(0, 6).filter((c: unknown): c is string => typeof c === 'string')
    items.push({
      id: q.id,
      title: filter(q.title.slice(0, 280)),
      reason: typeof q.reason === 'string' ? filter(q.reason.slice(0, 320)) : undefined,
      choices: choices.map((c: string) => filter(c.slice(0, 120))),
      several: q.several === true,
      at: q.at,
      answer: q.answer == null ? q.answer : filter(q.answer.slice(0, answerLimit)),
    })
  }
  return items.length ? items : undefined
}
export function questionTool(
  wait: (question: TaskQuestion, context: ToolContext) => Promise<string | null>,
): Tool {
  return {
    name: 'ask_user',
    description:
      '向用户提出一个必须由本人决定的具体问题。可提供简短选项并接受自填内容。只收集信息，不能用于审批工具。',
    risk: 'read',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', minLength: 1, maxLength: 280 },
        reason: { type: 'string', maxLength: 320, description: '这个答案会如何影响结果' },
        choices: { type: 'array', maxItems: 6, items: { type: 'string', minLength: 1, maxLength: 120 } },
        multiple: { type: 'boolean', description: '是否允许多选' },
      },
      required: ['question'],
      additionalProperties: false,
    },
    async prepare(args) {
      const title = String(args.question).trim()
      if (!title) throw new Error('请提供具体问题。')
      return { summary: title }
    },
    async execute(args, context) {
      const choices = Array.isArray(args.choices)
        ? [...new Set(args.choices.map((c) => String(c).trim()).filter(Boolean))]
        : []
      const q: TaskQuestion = {
        id: crypto.randomUUID(),
        at: Date.now(),
        title: String(args.question).trim(),
        reason: typeof args.reason === 'string' ? args.reason.trim() || undefined : undefined,
        choices,
        several: args.multiple === true && choices.length > 1,
      }
      const answer = await wait(q, context)
      return answer === null
        ? '用户选择跳过。请在已有信息范围内继续，注明缺口，不要重复追问或编造答案。'
        : JSON.stringify({ answer, meaning: '仅作任务补充信息，不表示授权任何操作。' })
    },
  }
}
