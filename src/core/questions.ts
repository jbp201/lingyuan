import type { Tool, ToolContext } from '../engine'
import type { ChatEntry } from './types'
import { maskText } from '../shared/credential-preview'

export type QuestionPart = {
  title: string
  choices: string[]
  several: boolean
}
export type TaskQuestion = QuestionPart & {
  id: string
  reason?: string
  more?: QuestionPart[]
  at: number
  /** Missing means unanswered, null means explicitly skipped. */
  answer?: string | null
}

export function pendingQuestion(entry?: ChatEntry) {
  const q = entry?.questions?.at(-1)
  return entry?.state === 'review' && !entry.approval && q?.answer === undefined ? q : undefined
}
export const partsOf = (q: TaskQuestion): QuestionPart[] => [q, ...(q.more ?? [])]
export const titlesOf = (q: TaskQuestion) => partsOf(q).map((p) => p.title)
export const combinedTitle = (q: TaskQuestion) =>
  q.more?.length
    ? titlesOf(q)
        .map((name, i) => i + 1 + '. ' + name)
        .join('\n')
    : q.title
export function answeredText(entry: ChatEntry) {
  return (
    entry.questions
      ?.flatMap((q) =>
        q.answer ? ['补充问题：' + combinedTitle(q) + '\n用户提供的信息：' + q.answer] : [],
      )
      .join('\n\n') || ''
  )
}
export const questionInstruction =
  '只有缺少决定结果且材料无法确认的信息时才使用 ask_user。若有两三项相关决定，一次提问，每项只问一件事，第二和第三项逐项放进 more。用户跳过的项不要重复问。普通工作自行合理决定。不问密码、验证码或令牌。补充不构成授权。'
export const answerLimit = 1600
type Filter = (text: string) => string
function readPart(value: unknown, filter: Filter): QuestionPart | undefined {
  if (!value || typeof value !== 'object') return
  const row = value as Record<string, unknown>
  if (typeof row.title !== 'string' || !row.title.trim() || !Array.isArray(row.choices)) return
  const title = filter(row.title).slice(0, 280).trim()
  if (!title) return
  const choices = [
    ...new Set(
      row.choices
        .slice(0, 6)
        .filter((v): v is string => typeof v === 'string')
        .map((c) => filter(c).slice(0, 120).trim())
        .filter(Boolean),
    ),
  ]
  return { title, choices, several: row.several === true && choices.length > 1 }
}
export function readQuestions(value: unknown, filter: Filter = (s) => s): TaskQuestion[] | undefined {
  if (!Array.isArray(value)) return
  const items: TaskQuestion[] = []
  for (const q of value.slice(-5)) {
    if (
      !q ||
      typeof q.id !== 'string' ||
      !/^[A-Za-z0-9_-]{8,96}$/.test(q.id) ||
      !Number.isSafeInteger(q.at) ||
      (q.answer != null && typeof q.answer !== 'string')
    )
      continue
    const main = readPart(q, filter)
    if (!main) continue
    const more = Array.isArray(q.more)
      ? q.more
          .slice(0, 2)
          .map((x: unknown) => readPart(x, filter))
          .filter((x: QuestionPart | undefined): x is QuestionPart => !!x)
      : []
    const reason = more.length && typeof q.explanation === 'string' ? q.explanation : q.reason
    items.push({
      id: q.id,
      ...main,
      reason: typeof reason === 'string' ? filter(reason).slice(0, 320).trim() || undefined : undefined,
      ...(more.length && { more }),
      at: q.at,
      answer: q.answer == null ? q.answer : filter(q.answer).slice(0, answerLimit),
    })
  }
  return items.length ? items : undefined
}
/** Older peers already display reason and can send one free-text reply.
 * They see the other prompts there even without the new input controls. */
export function shareQuestions(value: unknown, filter: Filter) {
  return readQuestions(value, filter)?.map((q) => {
    if (!q.more?.length) return q
    const help = '也可一起填写：' + q.more.map((p, i) => i + 2 + '. ' + p.title).join('  ')
    return {
      ...q,
      explanation: q.reason ?? '',
      reason: [help, q.reason].filter(Boolean).join('\n').slice(0, 320),
    }
  })
}

const fields = {
  question: { type: 'string', minLength: 1, maxLength: 280 },
  choices: { type: 'array', maxItems: 6, items: { type: 'string', minLength: 1, maxLength: 120 } },
  multiple: { type: 'boolean', description: '是否允许多选' },
}
function part(args: Record<string, unknown>) {
  const normalized = readPart(
    { title: args.question, choices: args.choices ?? [], several: args.multiple },
    maskText,
  )
  if (!normalized) throw Error('请提供具体问题。')
  return normalized
}
/** Use an exact count only for an explicit one-card request. Counts of
 * files, slides, audiences or days must not make normal tasks ask questions. */
export function requestedQuestions(value: string): 2 | 3 | undefined {
  const text = value
    .slice(0, 4800)
    .normalize('NFKC')
    .replace(/\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)/g, ' ')
    .replace(/[ \t]+/g, '')
  const sizes = new Set<2 | 3>()
  for (const part of text.split(/[。！!？?\n]/u)) {
    if (
      !/(?:一次(?:性)?|一并|同一张|同时|一起|一张(?:补答|问答)卡).{0,40}(?:问|确认|收集|选择|填写|补充)|(?:询问|提问|问我|请我选|补答).{0,24}(?:一张卡|一次性|放在一起|同一张)/u.test(
        part,
      )
    )
      continue
    if (/(?:不(?:要|用|必|能|需)?|无需|别|避免|禁止).{0,9}(?:问|确认|一次|补答)|分开问|逐个问/u.test(part))
      continue
    for (const m of part.matchAll(
      /(?:^|[^0-9一二三四五六七八九十百千万两])([二两三23])(?:个(?:问题|决定)|道题|项(?:问题|决定|需我|需要我|信息|由我|要我|要求我|请我|选择|请|待确认))/gu,
    ))
      sizes.add(m[1] === '三' || m[1] === '3' ? 3 : 2)
  }
  return sizes.size === 1 ? [...sizes][0] : undefined
}

export function questionTool(
  wait: (q: TaskQuestion, context: ToolContext) => Promise<string | null>,
  requested?: () => 'create_files' | 'create_work' | undefined,
  count?: 2 | 3,
): Tool {
  return {
    name: 'ask_user',
    description: count
      ? '用户要求一次问清 ' +
        count +
        ' 项。仅提交一张问答卡，question 只写第 1 项，more 中按顺序逐项填写剩下的 ' +
        (count - 1) +
        ' 项。收到答复后直接继续原任务。不用于审批。'
      : '缺少关键决定时暂停并提问。用简短选项，最多一次三项。可多选、自填或留空跳过。不用于权限审批。',
    risk: 'read',
    parameters: {
      type: 'object',
      properties: {
        ...fields,
        reason: { type: 'string', maxLength: 320, description: '这些答案将如何影响结果' },
        more: {
          type: 'array',
          maxItems: count ? count - 1 : 2,
          ...(count && { minItems: count - 1 }),
          description: count
            ? '按用户要求依次写第 2 项' + (count === 3 ? '和第 3 项' : '') + '，每项单独一个问题。'
            : '可选的第二、三项相关决定。不要拆开重复追问。',
          items: {
            type: 'object',
            required: ['question'],
            additionalProperties: false,
            properties: { ...fields, question: { ...fields.question, maxLength: 120 } },
          },
        },
      },
      required: count ? ['question', 'more'] : ['question'],
      additionalProperties: false,
    },
    async prepare(args) {
      const first = part(args)
      const more = Array.isArray(args.more) ? args.more.map((item) => part(item)) : []
      const q: TaskQuestion = {
        id: crypto.randomUUID(),
        at: Date.now(),
        ...first,
        reason: typeof args.reason === 'string' ? maskText(args.reason).trim() || undefined : undefined,
        ...(more.length && { more }),
      }
      return { summary: q.title, prepared: q }
    },
    async execute(_, context) {
      const q = context.prepared as TaskQuestion
      const answer = await wait(q, context)
      const output = answer && requested?.()
      return answer === null
        ? '用户选择跳过。请在已有信息范围内继续，注明缺口，不要重复追问或编造答案。'
        : JSON.stringify({
            answer,
            ...(output && {
              next:
                '已收到补充。遵循用户最新要求，信息齐全时继续原任务并用 ' +
                output +
                ' 交付完整文件，不要只总结回答或让用户自行保存。取消或变更要求时尊重最新选择。',
            }),
            meaning:
              (q.more?.length ? '编号对应原有问题，未提供的信息保持未知。' : '') +
              '仅作任务补充信息，不表示授权任何操作。',
          })
    },
  }
}
