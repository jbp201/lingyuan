import type { Tool, ToolArgs } from '../engine'
import type { Artifact } from '../core/types'
import { scope } from '../core/app'
import type { Composition } from '../studio/slides/compose'

type Format = 'document' | 'sheet' | 'slides' | 'pdf'
const names: Record<Format, string> = {
  document: 'Word 文稿',
  sheet: 'Excel 工作簿',
  slides: '演示文稿',
  pdf: 'PDF',
}
const digits: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}
function count(value: string) {
  if (/^\d+$/.test(value)) return Number(value)
  let n = 0,
    part = 0
  for (const x of value) {
    if (x === '十' || x === '百') {
      n += (part || 1) * (x === '十' ? 10 : 100)
      part = 0
    } else if (x in digits) part = digits[x]
    else return NaN
  }
  return n + part
}
export function slideCount(prompt: string) {
  const text = prompt.normalize('NFKC').slice(0, 3500)
  if (!/(ppt|幻灯片|演示稿|演示文稿|powerpoint|\bslides?\b|presentation)/i.test(text)) return
  const candidates = new Set<number>()
  for (const match of text.matchAll(
    /([0-9]{1,4}|[一二两三四五六七八九十百〇零]{1,7})\s*(?:页|张(?:幻灯片|PPT)|(?:-\s*)?slides?\b)/giu,
  )) {
    const left = text.slice(0, match.index).trimEnd()
    const right = text.slice(match.index! + match[0].length).trimStart()
    if (
      /(?:第|从|约|大概|最多|至少|不超过|以内|不低于|修改|调整|前|后|参考|阅读|原文|[0-9一二三四五六七八九十][-到至~—–、])$/iu.test(
        left,
      ) ||
      /^(?:左右|之内|以内|到|至|以上|以下|[~—–-]|原文|数据|材料|附件|的?PDF)/iu.test(right)
    )
      continue
    const n = count(match[1])
    if (n >= 1 && n <= 300) candidates.add(n)
  }
  return candidates.size === 1 ? [...candidates][0] : undefined
}
function titleOf(args: ToolArgs) {
  const title = String(args.title)
    .trim()
    .replace(/\.(?:docx|xlsx|pptx|pdf)$/iu, '')
    .trim()
  if (!title || !String(args.content).trim()) throw Error('请提供作品标题和完整正文。')
  return title
}

export function officeTool(owner: string, request: string, created?: (item: Artifact) => void): Tool {
  return {
    name: 'create_work',
    description:
      '创建完整文件。document 为 Word，sheet 为 Excel，slides 为 PPTX，pdf 为带文字的中文 PDF。文稿和 PDF 用 Markdown 正文，表格用带表头的制表符数据或 Markdown 表格。每张幻灯片以 ## 标题开始，> 讲者备注 用于讲稿，数据表格单独一段。生成后会返回真实文件信息。',
    risk: 'write',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'title', 'content'],
      properties: {
        kind: { type: 'string', enum: ['document', 'sheet', 'slides', 'pdf'] },
        title: { type: 'string', minLength: 1, maxLength: 150 },
        content: { type: 'string', minLength: 1, maxLength: 128000 },
        page_count: {
          type: 'integer',
          minimum: 1,
          maximum: 300,
          description: '仅当用户指定演示页数时传入，含封面。',
        },
      },
    },
    async prepare(args, ctx) {
      const kind = args.kind as Format
      const title = titleOf(args)
      const text = String(args.content)
      let prepared: Composition | undefined
      if (kind === 'slides') {
        const { composePresentation } = await import('../studio/slides/compose')
        ctx.signal.throwIfAborted()
        const pageCount =
          slideCount(request) ?? (typeof args.page_count === 'number' ? args.page_count : undefined)
        prepared = composePresentation(title, text, { pageCount })
        if (!prepared.deck.slides.length) throw Error('没有可用的幻灯片，请提供内容。')
      }
      return {
        summary:
          '创建' +
          names[kind] +
          '《' +
          title +
          '》' +
          (prepared ? ' · ' + prepared.deck.slides.length + ' 页' : ''),
        detail: [...(prepared?.notices ?? []), text].join('\n\n'),
        prepared,
      }
    },
    async execute(args, ctx) {
      const { createStudioItem, createWork, removeWork } = await import('../studio/library')
      ctx.signal.throwIfAborted()
      if (scope() !== owner) throw Error('当前资料空间已改变。')
      const title = titleOf(args),
        kind = args.kind as Format,
        text = String(args.content)
      let item: Artifact
      if (kind === 'pdf') {
        const { makePdfWork } = await import('./pdf')
        item = await makePdfWork(title, text, owner, ctx.signal)
      } else if (kind === 'slides') {
        const { deck, notices } = ctx.prepared as Composition
        const work = await createWork(title, deck, owner)
        item = {
          kind,
          id: work.id,
          title: work.title,
          pageCount: deck.slides.length,
          warnings: notices.length ? notices : undefined,
        }
      } else {
        const work = await createStudioItem({ id: crypto.randomUUID(), title, kind, text }, owner)
        item = { id: work.id, title: work.title, kind }
      }
      if (ctx.signal.aborted || owner !== scope()) {
        await removeWork(item.id, owner)
        throw Error('任务已停止，未保留新副本。')
      }
      created?.(item)
      const response = [
        '已在本机生成' + names[kind] + '《' + item.title + '》。',
        item.pageCount ? '实际生成 ' + item.pageCount + ' 页，请按此数字汇报。' : '',
        ...(item.warnings ?? []),
        '用户可在当前消息中直接打开和保存。',
      ]
      return { text: response.filter(Boolean).join('\n'), reference: 'studio:' + item.id }
    },
  }
}
