import type { Tool, ReplyDraft } from '../engine'
import type { ChatEntry } from '../core/types'
import { taskHint, type WorkFormat } from '../core/task-mode'
import { fileInstruction, markdownDelivery, replyFiles, titleOf } from './files'
import { drawingGuide, standaloneDrawing, vectorInstruction, vectorRequest } from './file-intent'
import { recoverSheetSource } from '../studio/sheets/generated/input'
import { wordReply } from './word/source'

type OfficeKind = 'document' | 'slides' | 'sheet' | 'pdf'
const label: Record<OfficeKind, string> = {
  slides: '可编辑的 PPTX 演示文稿',
  document: '可编辑的 Word 文档',
  sheet: '可编辑的 Excel 工作簿',
  pdf: '可下载的 PDF 文件',
}

function officeType(text: string): OfficeKind | undefined {
  const h = taskHint(text)
  return h.direct &&
    (h.format === 'document' || h.format === 'sheet' || h.format === 'slides' || h.format === 'pdf')
    ? h.format
    : undefined
}
export function deliveryInstruction(
  request: string,
  project: boolean,
  target?: NonNullable<ChatEntry['goal']>['target'],
  layered = false,
) {
  if (layered) return [vectorInstruction('animation', true), drawingGuide].join('\n')
  const kind = target
    ? target === 'project' || target === 'files'
      ? undefined
      : target
    : officeType(request)
  const hint = taskHint(request)
  const toolGuide = [
    '交付优先。以用户这次要拿到的结果决定工具，即使已选择角色，也要遵循用户最新的格式要求。问题说明或只看示例才直接回答。涉及原文件的修改先读取，永远不要假称已运行、下载或发送。',
    target === 'files'
      ? '本次只交付独立文件。'
      : '用 create_work 创建完整的 Word、Excel、PPT、PDF。题目、文件与要求足够明确时直接调用，缺少关键内容时用 ask_user 一次问清必要信息，收到补充后继续实际制作。',
    target && target !== 'files' ? '' : fileInstruction(target ? false : project),
  ]
  if (kind)
    toolGuide.push(
      '明确要求的成果为' +
        label[kind] +
        '，优先调用 create_work，kind 为 ' +
        kind +
        '。交付完整成品，不要只给制作教程、程序代码、网络链接或没有保存的示例。',
    )
  if (kind === 'document')
    toolGuide.push(
      'Word 用 # 写一次题名，## 分节，保留原始表格、列表、公式和代码块。姓名、单位、日期、研究数据和文献只使用有依据的信息，缺项可标为待确认。',
    )
  if (kind === 'slides')
    toolGuide.push(
      '没有主题也没有可用材料时先问主题。每页只讲一个观点，含封面，按要求传 page_count，用 ## 分页。每页标题下先写可见正文，以 - 起行，控制在四个短要点内。需要讲稿时最后另起一行写 > 讲者备注：…，后面不能再放正文。不写画面建议。对照数据用完整表格。没有数据就不编造数据。以生成结果中实际页数为准。',
    )
  if (kind === 'sheet')
    toolGuide.push(
      '工作簿用 sheet。每张表可先写 ## 工作表名，下一行直接写表头和 TSV 数据，也支持 Markdown 表格或 CSV。标题不占行，首行列名在第 1 行，明细从第 2 行开始。先从 A 向右逐列核对列名和字母，再写公式。例如 A=编号、B=物品、C=数量、D=单价、E=小计时，E2 用 =C2*D2，合计在 E5 时用 =SUM(E2:E4)，不要引用自身。按实际列位置计算，不能照搬例子。要求公式时写可复算公式，不填静态结果。跨表可用 =SUM(明细!E2:E4)。百分比写 25%，日期写 2026-01-02，编号保留前导零，空值留空。表里不要放宏、外链和代码。若工具指出格址错误，核对原需求后修正再提交。',
    )
  if (target === 'files' || (!target && hint.direct && hint.format === 'files'))
    toolGuide.push(
      project && !target
        ? '请判断是修改已打开的项目，还是交付独立文件。项目内写入必须使用 edit_files。'
        : '已可在对话中创建独立文件。若为动画或网页，调用 create_files 给出完整可打开的入口和必要资源。',
    )
  const vector = !target || target === 'files' ? vectorRequest(request) : undefined
  if (vector) toolGuide.push(vectorInstruction(vector))
  return toolGuide.join('\n')
}

function proposedTitle(source: string, request: string, documentTitle?: string) {
  const heading = documentTitle || source.match(/^#{1,3}\s+(.+?)\s*$/mu)?.[1]
  const known = request.match(/[《「“]([^》」”\n]{1,68})[》」”]/u)?.[1]
  const quoted =
    known || heading?.replace(/^(?:(?:幻灯片|第|Slide)\s*\d+\s*页?|\d+\s*页)\s*[·:：.\s-]*/iu, '')
  return (
    (quoted || request.split(/[，。？！\n]/u)[0] || '新作品')
      .slice(0, 80)
      .replace(/[\uD800-\uDBFF]$/u, '')
      .trim() || '新作品'
  )
}

function slideText(text: string) {
  const fence = text.match(/```(?:md|markdown|json|text)?[ \t]*\r?\n([\s\S]+?)\r?\n```/iu)
  const candidate = (fence?.[1] || text).trim()
  if (/^[\[{]/u.test(candidate)) {
    try {
      const doc = JSON.parse(candidate)
      const pages = Array.isArray(doc) ? doc : doc?.slides
      if (
        Array.isArray(pages) &&
        pages.length &&
        pages.every((p) => p && typeof p.title === 'string' && p.title.trim())
      )
        return candidate
    } catch {
      /* Ordinary Markdown can also start with a bracket. */
    }
  }
  if (/```|<(?:svg|html)\b|(?:require|import)\s*[\s("'{}]*pptx/i.test(candidate)) return
  const sections = candidate
    .split(/\r?\n/u)
    .map((row) =>
      row
        .replace(
          /^\s*(?:#{1,4}\s+)?(?:\*\*)?(?:第\s*\d+\s*页|slide\s*\d+|幻灯片\s*\d+)\s*[:：.\-｜|·\s]+\s*(.+?)\s*(?:\*\*)?\s*$/iu,
          '## $1',
        )
        .replace(/^#{1,3}\s+/, '## '),
    )
  const start = sections.findIndex((line) => /^##\s+\S/.test(line))
  if (start < 0 || sections.filter((line) => /^##\s+\S/.test(line)).length < 2) return
  const body = sections.slice(start).join('\n')
  if (/^(?:##\s+[^\n]+\s*)+$/u.test(body)) return
  return body
}

function documentText(text: string) {
  const fenced = text.match(/```(?:markdown|md|text)\s*\r?\n([\s\S]+?)\r?\n```/iu)?.[1]
  if (fenced) return fenced
  const first = text.search(/^#{1,3}\s+\S/mu)
  if (first >= 0 && !text.includes('```') && text.length - first > 60) return text.slice(first)
}

/** Recover an explicit file request on text-only routes. Only new in-app drafts
 * are candidates. Never interpret model prose as project, system or network commands. */
export function recoverDraft(request: string, text: string, target?: WorkFormat): ReplyDraft | undefined {
  if (!text.trim() || text.length > 180000) return
  const hint = taskHint(request)
  if (!target && (!hint.direct || hint.explain)) return
  const kind = target ? (target === 'files' ? undefined : target) : officeType(request)
  if (kind === 'document') {
    const paper = wordReply(text, request)
    if (!paper?.text.trim() || paper.text.length > 128000) return
    return {
      name: 'create_work',
      args: { kind, title: proposedTitle(paper.text, request, paper.title), content: paper.text.trim() },
    }
  }
  if (kind) {
    const raw =
      kind === 'slides' ? slideText(text) : kind === 'sheet' ? recoverSheetSource(text) : documentText(text)
    if (raw?.trim() && raw.length <= 128000)
      return {
        name: 'create_work',
        args: { kind, title: proposedTitle(raw, request), content: kind === 'sheet' ? raw : raw.trim() },
      }
    return
  }
  if (!target && hint.format && hint.format !== 'files') return
  const files = markdownDelivery(request, text) ?? replyFiles(text, request)
  if (!files.length && vectorRequest(request)) {
    // Some compatible models surround raw artwork with a short caption.
    // Extract only a single, closed document from an explicit drawing task.
    const first = text.search(/<svg\b/iu)
    const last = text.lastIndexOf('</svg>')
    if (first >= 0 && first < 600 && last > first && text.length - last < 600) {
      const drawing = text.slice(first, last + 6)
      if (!/<svg\b/iu.test(drawing.slice(4)) && !text.includes('\x60\x60\x60'))
        files.push(...replyFiles(drawing, request))
    }
  }
  if (!files.length) return
  return {
    name: 'create_files',
    args: { title: files.length === 1 ? titleOf(files[0].path).slice(0, 96) : '项目文件', files },
  }
}

export function deliverableTurn(user: ChatEntry) {
  return (
    user.mode === 'execute' &&
    !user.writing &&
    !user.sentBy &&
    !user.origin &&
    !user.planStep &&
    !user.attachments?.some((x) => x.analysis || x.work || x.sourceVersion)
  )
}

export function directDraft(turn: ChatEntry, tool: string) {
  if (turn.onlyReply && turn.onlyReply !== 'answer')
    return (
      deliverableTurn(turn) &&
      (turn.onlyReply === 'files' ? tool === 'create_files' : tool === 'create_work')
    )
  return (
    turn.composerMode === 'auto' &&
    deliverableTurn(turn) &&
    (tool === 'create_files' ||
      tool === 'create_work' ||
      (tool === 'compose_svg' && standaloneDrawing(turn) && vectorRequest(turn.text) === 'animation')) &&
    (!!turn.goal || taskHint(turn.text).direct)
  )
}

export function focusOutput(tools: Tool[], turn: ChatEntry): Tool[] {
  if (turn.goal) return tools
  if (
    turn.composerMode === 'auto' &&
    deliverableTurn(turn) &&
    !tools.some((tool) => tool.name === 'read_file' || tool.name === 'edit_files') &&
    standaloneDrawing(turn)
  ) {
    return tools.filter((tool) => tool.name !== 'calculate' && tool.name !== 'local_time')
  }
  const kind = officeType(turn.text)
  if (!kind || turn.composerMode !== 'auto' || !deliverableTurn(turn)) return tools
  // Keep ability to ask for missing inputs and to create multiple requested outputs.
  return tools.map((tool) =>
    tool.name === 'create_work'
      ? {
          ...tool,
          description: '本次请求优先创建' + label[kind] + '，kind=' + kind + '。' + tool.description,
        }
      : tool,
  )
}
