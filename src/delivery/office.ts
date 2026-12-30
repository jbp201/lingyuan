import type { Tool, ToolArgs } from '../engine'
import type { Artifact } from '../core/types'
import { scope } from '../core/app'
import type { Composition } from '../studio/slides/compose'
import type { PreparedWorkbook } from '../studio/sheets/generated/compose'
import type { Composition as WordComposition } from './word/compose'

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

export function officeTool(
  owner: string,
  request: string,
  created?: (item: Artifact) => void,
  register?: import('../office/verification/lane').RegisterWork,
): Tool {
  return {
    name: 'create_work',
    description:
      '创建完整文件。document 为 Word，sheet 为 Excel，slides 为 PPTX，pdf 为带文字的中文 PDF。文稿和 PDF 用 Markdown。Excel 用带表头的 TSV、CSV 或 Markdown 表格，多表用 ## 工作表名 分开。首行列名，数据从第 2 行开始，按实际列字母写公式，避免自引用。幻灯片每页先写 ## 标题，紧跟可见正文或要点列表，数据表格单独一段。讲稿可省略，放该页最后一行，以「> 讲者备注：」开头。生成后返回真实文件信息。',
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
      if (kind === 'document') {
        const { composeDocument } = await import('./word/compose')
        ctx.signal.throwIfAborted()
        const draft = composeDocument(title, text, request)
        return { summary: draft.summary, detail: draft.detail, prepared: draft }
      }
      if (kind === 'sheet') {
        const { prepareWorkbook, describeWorkbook, workbookReview } =
          await import('../studio/sheets/generated/compose')
        const prepared = prepareWorkbook(text, request, ctx.signal, title)
        return {
          summary: '创建 Excel 工作簿《' + title + '》，' + describeWorkbook(prepared),
          detail: workbookReview(prepared, text),
          prepared,
        }
      }
      let prepared: Composition | undefined
      if (kind === 'slides') {
        const { composePresentation } = await import('../studio/slides/compose')
        ctx.signal.throwIfAborted()
        const pageCount =
          slideCount(request) ?? (typeof args.page_count === 'number' ? args.page_count : undefined)
        prepared = composePresentation(title, text, { pageCount, generated: true, styleHint: request })
        if (!prepared.deck.slides.length) throw Error('没有可用的幻灯片，请提供内容。')
        const pages = prepared.deck.slides.slice(1)
        if (
          pages.length &&
          (pages.length > 1 || pages[0].notes.trim()) &&
          pages.every((s) => !s.body.trim() && !s.subtitle && !s.image) &&
          !/(?:只|仅)(?:有|要|含|保留|做|写)?(?:标题|页名)|空白|标题页|分隔页|章节页|title[- ]only/i.test(
            request,
          )
        )
          throw Error(
            '封面之后只有标题，缺少放映时可见的正文。请重新调用 create_work，每页先用 - 写可见要点，讲者备注只能放在本页最后，或省略讲稿。',
          )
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
      const { createWork, removeWork } = await import('../studio/library')
      ctx.signal.throwIfAborted()
      if (scope() !== owner) throw Error('当前资料空间已改变。')
      const title = titleOf(args),
        kind = args.kind as Format,
        text = String(args.content)
      let item: Artifact
      let stored: import('../studio/model').Work | undefined
      let calculation = ''
      if (kind === 'pdf') {
        const { makePdfWork } = await import('./pdf')
        item = await makePdfWork(title, text, owner, ctx.signal)
      } else if (kind === 'sheet') {
        const { confirmWorkbook, describeWorkbook } = await import('../studio/sheets/generated/compose')
        const result = confirmWorkbook(ctx.prepared as PreparedWorkbook, ctx.signal)
        ctx.signal.throwIfAborted()
        if (scope() !== owner) throw Error('当前资料空间已改变。')
        const work = await createWork(title, result.book, owner)
        stored = work
        item = {
          kind,
          id: work.id,
          title: work.title,
          warnings: result.notices.length ? result.notices : undefined,
        }
        calculation = '已在本机核对 ' + describeWorkbook(result) + '。'
      } else if (kind === 'slides') {
        const { deck, notices } = ctx.prepared as Composition
        const work = await createWork(title, deck, owner)
        stored = work
        item = {
          kind,
          id: work.id,
          title: work.title,
          pageCount: deck.slides.length,
          warnings: notices.length ? notices : undefined,
        }
      } else {
        const draft = ctx.prepared as WordComposition | undefined
        if (draft?.kind !== 'document' || draft.input !== title || draft.source !== text)
          throw Error('待交付的文稿与预览不一致，请重新核对。')
        const work = await createWork(draft.title, draft.paper, owner)
        stored = work
        item = {
          kind,
          id: work.id,
          title: work.title,
          warnings: draft.notices.length ? draft.notices : undefined,
        }
      }
      if (ctx.signal.aborted || owner !== scope()) {
        await removeWork(item.id, owner)
        throw Error('任务已停止，未保留新副本。')
      }
      created?.(item)
      const key = stored && register ? await register(stored, ctx) : undefined
      const response = [
        key
          ? '本轮核查编号 ' + key + '。如需检查导出，调用 check_office，参数 key 使用该编号，勿重复创建。'
          : '',
        '已在本机生成' + names[kind] + '《' + item.title + '》。',
        calculation,
        item.pageCount ? '实际生成 ' + item.pageCount + ' 页，请按此数字汇报。' : '',
        ...(item.warnings ?? []),
        kind === 'document' ? '消息中的“套用版式”可预览其他排版和另存 Word。' : '',
        '用户可在当前消息中直接打开和保存。',
      ]
      return { text: response.filter(Boolean).join('\n'), reference: 'studio:' + item.id }
    },
  }
}
