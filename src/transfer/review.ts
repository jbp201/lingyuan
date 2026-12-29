import { listBoards, loadBoard } from '../board/library'
import type { Note } from '../core/types'
import { listStudioItems, flushStudioItem, loadAttachment, loadWork } from '../studio/library'
import type { StudioContent, Work } from '../studio/model'
import type { Flag, Job, Kind, LocalItem, Mode, Review, Reviewed, TransferProps } from './contracts'
import { check, encode, errText, itemLimit, jsonBytes, keyOf, progress } from './shared'
import { listReadingItems } from './reading'

type Context = Pick<TransferProps, 'scope' | 'notes'>
export async function inventory(
  { scope, notes }: Context,
  notice?: (text: string) => void,
): Promise<LocalItem[]> {
  const [works, boards, studies] = await Promise.all([
    listStudioItems(scope),
    listBoards(scope),
    listReadingItems(scope).catch(() => {
      notice?.('暂时无法读取研读工作集，其他作品仍可选择。请刷新后再试。')
      return []
    }),
  ])
  const row = (
    kind: Kind,
    id: string,
    title: string,
    updated: number,
    detail?: string,
    project?: string,
  ): LocalItem => ({
    key: keyOf(kind, id),
    kind,
    originId: id,
    title,
    updated,
    detail,
    project,
  })
  return [
    ...studies,
    ...works.map((item) => row(item.kind, item.id, item.title, item.updatedAt)),
    ...boards.map((item) => row('board', item.id, item.title, item.updated, item.nodes + ' 个节点')),
    ...notes.map((item) =>
      row(
        'note',
        item.id,
        item.title || '未命名笔记',
        item.updated,
        item.content.length.toLocaleString() + ' 字',
        item.project,
      ),
    ),
  ].sort((a, b) => b.updated - a.updated)
}

export function getNote(notes: readonly Note[], id: string): Note {
  const note = notes.find((n) => n.id === id)
  if (!note) throw new Error('笔记已移除。')
  return note
}
export function linkedPdfs(content: StudioContent) {
  const refs =
    content.kind === 'research' ? content.sources : content.kind === 'document' ? content.references : []
  return [...new Set(refs.flatMap((ref) => ref.readings?.map((r) => r.documentId) || []))]
}

const hint =
  /(?:姓\s*名|作\s*者|学校|学院|专业班级|学号|工号|负责人|填表人|联系人|导师|指导教师|单位|答辩人|汇报人|姓名拼音|author|student\s*(?:id|name)|prepared by)\s*[:：=＝\s]|[\p{Script=Han}]{2,4}(?:同学|老师|教授)(?=\s|[，。！？、：]|$)/iu
const contact =
  /(?:[\w.+-]{1,64}@[\w.-]+\.[a-z]{2,})|(?:^|[^\d])1[3-9]\d{9}(?!\d)|(?:邮箱|手机号|联系电话|email|phone)\s*[:：=＝]/i
function scanner() {
  const flags: Flag[] = []
  const found = new Set<Flag['issue']>()
  const patterns: [Flag['issue'], RegExp, string][] = [
    ['name', hint, '有姓名、身份或单位线索，请人工核对。'],
    ['contact', contact, '可能含邮箱或电话号码。'],
    ['annotation', /<!--(?!\s*page\s*-->)|(?:批注|审阅意见|内部备注)\s*[:：]/i, '可能有批注或内部备注。'],
  ]
  const inspect = (raw: string, position?: string, locator?: Flag['locator']) => {
    if (!raw || found.size === patterns.length) return
    for (const [issue, pattern, description] of patterns) {
      if (found.has(issue)) continue
      const match = pattern.exec(raw)
      if (!match) continue
      found.add(issue)
      // Store a position, never the matched identity or source excerpt.
      const at = match.index
      let line = 1
      if (!position) for (let i = 0; i < at; i++) if (raw[i] === '\n') line++
      flags.push({
        issue,
        text: (position || '正文第 ' + line + ' 行') + description,
        locator: position ? locator : { offset: at, length: match[0].length },
      })
    }
  }
  return { inspect, flags }
}

function reviewWork(work: Work, mode: Mode) {
  const { content: c } = work
  const { inspect, flags } = scanner()
  let overhead = 0
  switch (c.kind) {
    case 'document': {
      if (c.author.trim()) flags.push({ issue: 'author', text: '文档作者字段已填写。', removable: true })
      if (c.layout?.cover)
        flags.push({ issue: 'cover', text: '自动封面可能标有学校、学号和导师。', removable: true })
      if (c.figures && Object.keys(c.figures).length)
        flags.push({ issue: 'image', text: '插图可能带有姓名、标志或截图信息。' })
      if (c.references.length)
        flags.push({ issue: 'citation', text: '保留参考文献的作者著录，请检查自引表述。' })
      inspect(c.text)
      overhead = 8500
      break
    }
    case 'sheet': {
      for (const [sheetIndex, sheet] of c.sheets.entries()) {
        const location = '第 ' + (sheetIndex + 1) + ' 张表'
        inspect(sheet.name, location + '的名称', { sheet: sheetIndex + 1, row: 1 })
        for (const [i, row] of sheet.rows.entries()) {
          inspect(row.join(' ') + ' ', location + '第 ' + (i + 1) + ' 行', {
            sheet: sheetIndex + 1,
            row: i + 1,
          })
        }
      }
      flags.push({ issue: 'name', text: '逐表检查名单、编号、数据列及工作表名。' })
      overhead = 7000
      break
    }
    case 'slides': {
      const count = c.slides.filter((slide) => slide.notes.trim()).length
      if (count)
        flags.push({
          issue: 'speaker',
          text: count + ' 页含讲者备注。',
          removable: true,
          locator: { slide: c.slides.findIndex((s) => s.notes.trim()) + 1 },
        })
      flags.push({ issue: 'cover', text: '检查演示封面、页脚和致谢页上的身份信息。' })
      if (c.slides.some((s) => s.image))
        flags.push({ issue: 'image', text: '插图需检查校徽、署名和截图内容。' })
      for (const [i, slide] of c.slides.entries())
        inspect(slide.title + ' ' + slide.body, '第 ' + (i + 1) + ' 页', { slide: i + 1 })
      overhead = 42000 + c.slides.length * 4200
      break
    }
    case 'research': {
      if (!c.sources.length && mode === 'delivery') throw new Error('文献库为空，无法导出题录。')
      const notes = c.sources.filter((s) => s.notes || s.tags).length
      if (notes)
        flags.push({ issue: 'private', text: notes + ' 条题录含私人笔记或标签。', removable: true })
      flags.push({ issue: 'citation', text: '保留原作者和发表信息，请核对自引、网址及摘要。' })
      for (const [i, ref] of c.sources.entries())
        inspect([ref.abstract, ref.url].join(' '), '第 ' + (i + 1) + ' 条题录', { sourceKey: ref.key })
      break
    }
    case 'pdf':
      flags.push({
        issue: 'pdf',
        text: 'PDF 按原件交付。文件内的签名、元数据、文字和嵌入批注都需人工检查。',
      })
      break
  }
  const raw = jsonBytes(c).length
  return {
    flags,
    estimate:
      mode === 'migration'
        ? Math.ceil(raw * 0.65) + 1200
        : c.kind === 'pdf'
          ? 0
          : c.kind === 'research'
            ? Math.ceil(raw * 1.9)
            : overhead + Math.ceil(raw * 0.86),
  }
}

export async function reviewSelection(
  api: Context,
  selected: readonly LocalItem[],
  mode: Mode,
  job: Job = {},
): Promise<Review> {
  if (!selected.length) throw new Error('请先选择需要打包的作品。')
  if (selected.length > itemLimit) throw new Error('一次最多选择 ' + itemLimit + ' 项，请分批导出。')
  const items: Reviewed[] = []
  const { scope, notes } = api
  for (const [i, item] of selected.entries()) {
    await progress(job, i, selected.length, '核对 · ' + item.title)
    const row: Reviewed = { ...item, flags: [], estimate: 0, linked: [] }
    try {
      if (hint.test(item.title) || contact.test(item.title))
        row.flags.push({ issue: 'title', text: '文件名有身份或联系方式线索。', removable: true })
      if (item.kind === 'reading') {
        const { reviewReading } = await import('./evidence')
        const scan = scanner()
        const report = await reviewReading(scope, item, mode, job, scan.inspect, (message) =>
          job.progress?.({ at: i, count: selected.length, message }),
        )
        row.estimate = report.estimate
        row.reading = report.reading
        row.linked = report.linked
        row.flags.push(...scan.flags, ...report.flags)
      } else if (item.kind === 'note') {
        const note = getNote(notes, item.originId)
        if (note.updated !== item.updated) throw new Error('笔记有更新，请返回选择页刷新。')
        const scan = scanner()
        scan.inspect(note.content)
        row.flags.push(...scan.flags)
        row.estimate =
          mode === 'migration' ? jsonBytes(note).length + 120 : encode(note.content).length + 512
      } else if (item.kind === 'board') {
        const { data, revision } = await loadBoard(scope, item.originId)
        if (revision !== item.updated) throw new Error('白板有更新，请返回选择页刷新。')
        row.revision = revision
        const scan = scanner()
        for (const [i, n] of data.nodes.entries())
          scan.inspect(n.label + ' ' + n.detail, '第 ' + (i + 1) + ' 个节点')
        for (const [i, edge] of data.edges.entries()) scan.inspect(edge.label, '第 ' + (i + 1) + ' 条连线')
        for (const [i, group] of data.groups.entries())
          scan.inspect(group.label, '第 ' + (i + 1) + ' 个分组')
        row.flags.push(...scan.flags)
        row.estimate = jsonBytes(data).length * (mode === 'migration' ? 1 : 3)
      } else {
        await flushStudioItem(item.originId, scope)
        const work = await loadWork(item.originId, scope)
        if (work.kind !== item.kind || work.updatedAt !== item.updated)
          throw new Error('作品有更新，请返回选择页刷新。')
        row.revision = work.revision
        row.linked = linkedPdfs(work.content)
        const review = reviewWork(work, mode)
        row.estimate = review.estimate
        row.flags.push(...review.flags)
        if (work.kind === 'pdf') row.estimate += (await loadAttachment(work.id, scope)).byteLength
      }
    } catch (error) {
      row.problem = errText(error)
    }
    items.push(row)
  }
  check(job)
  return { items, mode, estimated: items.reduce((sum, item) => sum + item.estimate, 0) }
}

/** Applies only to a delivery snapshot. Visible body text and published authors are preserved. */
export function deliveryCopy(original: Work, title: string, reduce: boolean): Work {
  if (!reduce) return { ...original, title }
  const c = original.content
  if (c.kind === 'document')
    return {
      ...original,
      title,
      content: {
        ...c,
        author: '',
        layout: c.layout
          ? {
              ...c.layout,
              cover: false,
              school: '',
              category: '',
              major: '',
              student: '',
              supervisor: '',
              date: '',
            }
          : undefined,
      },
    }
  if (c.kind === 'slides')
    return {
      ...original,
      title,
      content: { ...c, slides: c.slides.map((slide) => ({ ...slide, notes: '' })) },
    }
  if (c.kind === 'research')
    return {
      ...original,
      title,
      content: {
        ...c,
        sources: c.sources.map((ref, i) => ({
          ...ref,
          key: 'ref' + (i + 1),
          notes: undefined,
          tags: undefined,
        })),
      },
    }
  return { ...original, title }
}
