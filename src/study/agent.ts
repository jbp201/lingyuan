import type { Tool, ToolArgs } from '../engine'
import { scope } from '../core/app'
import type { CardDraft, Deck } from './types'
import { cleanDraft, limits, newDeck, previewQuestion } from './core'

type Passage = { text: string }
type Context = {
  owner: string
  entry: string
  prompt: string
  materials: Passage[]
  lengths: () => number[]
}

export const cardsInstruction =
  '用户明确要求制成可以复习的学习卡片、问答卡或闪卡时，使用 create_study_cards 提交新卡组。front 只写能独立理解的问题，绝对不要在问题、提示或标签里给出原句或答案。不要重复创建，用户拒绝后不再尝试。若使用本轮材料，尽量让答案直接摘自原句，source 填 [D编号] 的数字、quote 填含答案的连续原话。引用当前用户提问的原句时 source 填 0。非引用的自拟题请省略 source 和 quote，不要声称有出处。'
const field = (maxLength: number, minLength = 1) => ({ type: 'string', minLength, maxLength })
const optional = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
export function cardProposal(input: ToolArgs, context: Context) {
  const title = optional(input.title)
  if (!title || /[\r\n\0]/.test(title)) throw Error('请给卡组填写简短的单行标题。')
  const max = context.lengths()
  const cards = (input.cards as ToolArgs[]).map((row, i) => {
    const quote = optional(row.quote)
    const n = row.source as number | undefined
    const item: CardDraft = {
      front: optional(row.front),
      back: optional(row.back),
      hint: optional(row.hint),
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      origin: { key: 'answer:' + context.entry },
      source: '模型拟题 · 未核对出处',
    }
    if (quote || n !== undefined) {
      const source =
        n === 0 ? context.prompt : n ? context.materials[n - 1]?.text.slice(0, max[n - 1] || 0) : undefined
      if (!quote || !source || !source.includes(quote) || quote.length < Math.min(4, source.trim().length))
        throw Error('第 ' + (i + 1) + ' 张没有完整对应本次提交的原句。请核对序号、位置和原话。')
      if (!quote.includes(item.back))
        throw Error('第 ' + (i + 1) + ' 张附出处的答案必须是所引原句内连续文字。')
      item.quote = quote
      item.source = (n ? '本轮材料 D' + n : '本轮提问') + ' · 已匹配文字'
    }
    item.front = previewQuestion(item.front, item.back, item.quote)
    if (item.hint && item.back.length > 1 && item.hint.includes(item.back)) item.hint = undefined
    item.tags = item.tags.filter((t) => !t.includes(item.back))
    return cleanDraft(item)
  })
  const deck = newDeck(title, cards)
  const detail = [
    '新卡组只保存在执行任务的设备上。出处匹配只核对字面对应，请核实问题、答案和真实来源。',
    ...deck.cards.map((c, i) =>
      [
        i + 1 + '. ' + c.front,
        '答　' + c.back,
        c.hint && '提示　' + c.hint,
        c.tags.length ? '标签　' + c.tags.join('、') : '',
        c.source,
        c.quote && '原句　' + c.quote,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
  ].join('\n\n')
  if (detail.length > 29000) throw Error('这组卡片过长，无法完整审批，请减少数量或缩短答案。')
  return { summary: '创建学习卡组《' + title + '》 · ' + deck.cards.length + ' 张', detail, prepared: deck }
}
export function createCardsTool(context: Context): Tool {
  let stored = false
  return {
    name: 'create_study_cards',
    risk: 'write',
    description:
      '在当前设备创建可练习的灵元学习卡组，一次提交 1 至 20 张完整问答。仅在用户要求制卡时使用。front 写问题，back 写答案，hint 提示，tags 标签。原话摘录必须给 source 编号和逐字 quote，答案须在该句中。自拟题省略这两项。',
    parameters: {
      type: 'object',
      required: ['title', 'cards'],
      additionalProperties: false,
      properties: {
        title: field(limits.title),
        cards: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            required: ['front', 'back'],
            additionalProperties: false,
            properties: {
              front: field(limits.front),
              back: field(limits.back),
              hint: field(limits.hint, 0),
              tags: { type: 'array', maxItems: 10, items: field(32) },
              source: {
                type: 'integer',
                minimum: 0,
                maximum: context.materials.length,
                description: '本轮提问为 0，材料 [D1] 为 1，以此类推。',
              },
              quote: field(limits.quote),
            },
          },
        },
      },
    },
    async prepare(input) {
      if (stored) throw Error('本条回复已经创建了卡组。')
      return cardProposal(input, context)
    },
    async execute(_, ctx) {
      const deck = ctx.prepared as Deck | undefined
      const { writeBook } = await import('./library')
      ctx.signal.throwIfAborted()
      if (!deck || context.owner !== scope() || stored)
        throw Error('已切换资料空间，或本次制卡提案已经失效。')
      stored = true
      try {
        await writeBook(context.owner, undefined, deck)
        return {
          text: '已在本机新建学习卡组，共 ' + deck.cards.length + ' 张。用户可从本条回复进入练习。',
          reference: 'study:' + deck.id,
        }
      } catch (e) {
        stored = false
        throw e
      }
    },
  }
}
