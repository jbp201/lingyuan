import { createTwoFilesPatch } from 'diff'
import type { Review, TextChange, PageChange } from './inspection'
import { changedMarks } from './anchors'
import { formulaImpact } from './impact'
import { fitRevision } from './layout/fit'
import type { DataLayout } from '../studio/slides/data'
import type { Deck, Paper, Slide, Work, Workbook } from '../studio/model'
import { fileStem } from '../studio/model'
import { saveVersion, shiftReview } from '../studio/documents/review/notes'
import {
  address,
  parseAddress,
  checkDimensions,
  widthOf,
  maxRows,
  maxCols,
} from '../studio/sheets/delimited'
import { calculator, displayCell } from '../studio/sheets/formula'

export type Revision = {
  title: string
  content: Paper | Workbook | Deck
  summary: string
  detail: string
  review: Review
  expanded?: number
}
type Correction = { before: string; after: string }
type CellEdit = { sheet: string; cell: string; before: string; after: string }
const safe = (name: string) => fileStem(name).replace(/[\r\n\t]/g, ' ')
function diff(name: string, before: string, after: string) {
  if (before === after) throw new Error('修订前后没有区别，请只提交确实需要修改的内容。')
  const file = safe(name)
  const result = createTwoFilesPatch('a/' + file, 'b/' + file, before, after, '', '', {
    context: 2,
    timeout: 230,
    maxEditLength: 5000,
  })
  if (!result || result.length > 90000) throw new Error('修订范围太大，请分成较小的修改。')
  return result
}
const preview = (
  title: string,
  content: Revision['content'],
  summary: string,
  detail: string,
  review: Review,
): Revision => {
  if (detail.length > 100000) throw new Error('修订较多，请分批预览。')
  return {
    title,
    content,
    summary: '创建修订副本《' + title + '》 · ' + summary + ' · 保留原件',
    detail,
    review,
  }
}

export function revisePaper(
  work: Work<Paper>,
  title: string,
  edits: Correction[],
  append: string,
  allowReferenceChange = false,
) {
  const original = work.content
  const ranges = edits
    .map(({ before, after }, i) => {
      const start = original.text.indexOf(before)
      if (!before || start < 0)
        throw new Error('第 ' + (i + 1) + ' 处未找到逐字匹配的原文，请核对标点和换行。')
      if (original.text.indexOf(before, start + 1) !== -1)
        throw new Error('第 ' + (i + 1) + ' 处原文不唯一，请多提供一些上下文。')
      return { start, end: start + before.length, after }
    })
    .sort((a, b) => b.start - a.start)
  const result = saveVersion(original, '灵元修订前', true)
  let text = original.text
  let review = result.review
  let edge = text.length
  for (const r of ranges) {
    if (r.end > edge) throw new Error('修改范围有重叠。请按原稿位置分别修改。')
    const change = text.slice(0, r.start) + r.after + text.slice(r.end)
    if (review) review = shiftReview(review, text, change)
    text = change
    edge = r.start
  }
  if (append.trim()) {
    const change = text + (text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n') + append
    if (review) review = shiftReview(review, text, change)
    text = change
  }
  const missing = review?.threads.filter((s) => s.anchor.detached).length || 0
  const marks = changedMarks(original, text, allowReferenceChange)
  const safeguard = marks.length ? ' · ' + marks.length + ' 项标记变动，需本人在原设备核对' : ''
  const count = edits.length + (append.trim() ? 1 : 0)
  const note = missing ? '，' + missing + ' 条批注需重新定位' : ''
  return preview(
    title,
    { ...result, text, review },
    count + ' 处正文修改' + note + safeguard,
    diff(work.title + '.md', original.text, text),
    {
      kind: 'document',
      marks,
      rows: [
        ...[...ranges].reverse().map((r, i) => ({
          label: '修改正文 ' + (i + 1),
          before: original.text.slice(r.start, r.end),
          after: r.after,
        })),
        ...(append.trim() ? [{ label: '追加到文末', before: '', after: append }] : []),
      ],
    },
  )
}

export function reviseSheets(work: Work<Workbook>, title: string, changes: CellEdit[]) {
  const content = structuredClone(work.content)
  const seen = new Set<string>()
  const targets = changes.map((item) => {
    const n = content.sheets.findIndex((s) => s.name === item.sheet)
    const sheet = content.sheets[n]
    if (!sheet) throw new Error('请填写工作表的精确名称。')
    const position = parseAddress(item.cell)
    if (!position || position[0] >= maxRows || position[1] >= maxCols)
      throw new Error('单元格位置超出工作表范围。')
    const [r, c] = position
    const key = sheet.name + '!' + address(r, c)
    if (seen.has(key)) throw new Error('请合并对 ' + key + ' 的重复修改。')
    seen.add(key)
    const previous = sheet.rows[r]?.[c] ?? ''
    if (previous !== item.before) throw new Error(key + ' 的原值不匹配，请核对该格的原始文本或公式。')
    if (previous === item.after) throw new Error(key + ' 没有变化，请移除这条修改。')
    while (sheet.rows.length <= r) sheet.rows.push([])
    while (sheet.rows[r].length <= c) sheet.rows[r].push('')
    sheet.rows[r][c] = item.after
    return { ...item, n, r, c, key }
  })
  let cells = 0
  for (const sheet of content.sheets) {
    const width = widthOf(sheet.rows)
    cells += sheet.rows.length * width
    checkDimensions(sheet.rows.length, width, cells)
  }
  const calculate = calculator(content)
  const rows: TextChange[] = []
  const details = targets.map(({ n, r, c, key, before, after }) => {
    const result = calculate(r, c, n)
    if (after.startsWith('=') && result.error)
      throw new Error(key + ' 的新公式无法求值。请修正公式后再提交。')
    const computed = after.startsWith('=')
      ? '   预览结果 ' + displayCell(content.sheets[n], r, c, result.value)
      : ''
    rows.push({ label: key, before, after, result: computed.trim() || undefined })
    return [key, '− ' + JSON.stringify(before), '+ ' + JSON.stringify(after) + computed].join('\n')
  })
  if (!targets.length) throw new Error('请先指定要修改的单元格。')
  content.active = targets[0].n
  const impact = formulaImpact(work.content, content)
  return preview(title, content, targets.length + ' 个单元格', details.join('\n\n'), {
    kind: 'sheet',
    rows,
    impact,
  })
}

type SlideEdit = {
  page: number
  title?: string
  body?: string
  subtitle?: string
  notes?: string
  kicker?: string
  source?: string
}
type AddedSlide = {
  after: number
  title: string
  body: string
  subtitle?: string
  notes?: string
  source?: string
  layout?:
    'bullets' | 'steps' | 'compare' | 'closing' | 'cover' | 'section' | 'quote' | 'metrics' | DataLayout
}
export type DeckChanges = {
  pages?: SlideEdit[]
  additions?: AddedSlide[]
  remove?: number[]
  order?: number[]
}
function slideBody(page: Slide, withNotes: boolean) {
  return [
    page.kicker && '章节：' + page.kicker,
    '# ' + page.title,
    page.subtitle && '副标题：' + page.subtitle,
    '',
    page.body,
    page.source && '来源：' + page.source,
    ...(withNotes ? ['', '讲者备注', page.notes] : []),
  ]
    .filter((s) => s != null)
    .join('\n')
}

export function reviseDeck(
  work: Work<Deck>,
  title: string,
  input: DeckChanges,
  allowNotes = true,
  allowSplit = true,
) {
  const { pages: edits = [], additions = [], remove = [], order } = input
  const original = work.content
  const total = original.slides.length
  const changes: string[] = []
  const valid = (page: number) => Number.isInteger(page) && page >= 1 && page <= total
  const deleted = new Set(remove)
  if (deleted.size !== remove.length || !remove.every(valid))
    throw Error('删除列表需要使用互不重复的原始页码。')
  const remaining = original.slides.map((_, i) => i + 1).filter((i) => !deleted.has(i))
  const sequence = order ?? remaining
  if (
    order &&
    (sequence.length !== remaining.length ||
      new Set(sequence).size !== remaining.length ||
      !sequence.every((v) => valid(v) && !deleted.has(v)))
  )
    throw Error('排序列表必须完整列出保留的原始页面，每页只出现一次。')
  const requested = remaining.length + additions.length
  if (requested < 1 || requested > 300) throw Error('修改后必须保留 1 至 300 页。')
  const changed = new Map<number, Slide>()
  const inserted = new Map<number, Slide[]>()
  const touched = new Set<Slide>()
  for (const edit of edits) {
    if (!valid(edit.page) || deleted.has(edit.page)) throw Error('请使用保留页面的原始页码。')
    if (changed.has(edit.page)) throw Error('请合并对同一页的修改。')
    if (!allowNotes && edit.notes) throw Error('本次未选中讲者备注，不要提交 notes 字段。')
    const old = original.slides[edit.page - 1]
    const next = { ...old }
    for (const key of ['title', 'body', 'kicker', 'subtitle', 'source', 'notes'] as const) {
      if (edit[key] !== undefined && (key !== 'notes' || allowNotes)) next[key] = edit[key]
    }
    if (!next.title.trim() && !next.body.trim() && !next.image)
      throw Error('不能清空整页。若要删页，请通过 remove 指定页码。')
    const effect = diff(
      work.title + '-第' + edit.page + '页.md',
      slideBody(old, allowNotes),
      slideBody(next, allowNotes),
    )
    changed.set(edit.page, next)
    touched.add(next)
    changes.push(effect)
  }
  for (const page of remove) {
    const old = original.slides[page - 1]
    changes.push(
      '移除原第 ' +
        page +
        ' 页' +
        (old.image ? '（含配图）' : '') +
        '\n' +
        diff(work.title + '-第' + page + '页.md', slideBody(old, allowNotes), ''),
    )
  }
  if (order && order.some((v, i) => v !== remaining[i]))
    changes.push('原稿页重新排序为 ' + order.join(' → '))
  for (const added of additions) {
    if (added.after !== 0 && (!valid(added.after) || deleted.has(added.after)))
      throw Error('请在保留的原始页码之后插入，放在开头请填 0。')
    if (!added.title.trim() || (!added.body.trim() && !['section', 'cover'].includes(added.layout || '')))
      throw Error('补充页面需有标题和可见正文。')
    if (!allowNotes && added.notes) throw Error('本次未选中讲者备注，不要提交 notes 字段。')
    const next: Slide = {
      title: added.title,
      body: added.body,
      layout: added.layout || 'bullets',
      notes: added.notes || '',
      subtitle: added.subtitle,
      source: added.source,
    }
    touched.add(next)
    const batch = inserted.get(added.after) || []
    batch.push(next)
    inserted.set(added.after, batch)
    changes.push(
      (added.after ? '在原第 ' + added.after + ' 页后' : '在演示开头') +
        '新增一页\n' +
        diff('新增页面.md', '', slideBody(next, allowNotes)),
    )
  }
  if (!changes.length) throw Error('请指定至少一处有实际变化的修订。')
  const slides: Slide[] = []
  const pages: PageChange[] = []
  function appendAfter(n: number) {
    for (const slide of inserted.get(n) ?? []) {
      pages.push({ label: '新增页面', to: slides.length })
      slides.push(slide)
    }
  }
  appendAfter(0)
  for (const [i, n] of sequence.entries()) {
    if (changed.has(n) || n !== remaining[i]) {
      pages.push({ label: changed.has(n) ? '修改页面' : '调整顺序', from: n - 1, to: slides.length })
    }
    slides.push(changed.get(n) ?? original.slides[n - 1])
    appendAfter(n)
  }
  for (const n of remove) pages.push({ label: '从副本移除', from: n - 1 })
  const {
    content,
    pages: mapped,
    notices,
    expanded,
  } = fitRevision(original, slides, pages, touched, allowSplit)
  if (expanded) {
    changes.unshift(
      ...notices,
      '续页沿用来源，原页的配图和讲稿仅保留在首张。请核对正文中的原页码和逐页讲解顺序。',
    )
  }
  const label = [
    '共 ' + content.slides.length + ' 页',
    expanded && '自动续排 ' + expanded + ' 页',
    changed.size && '修改 ' + changed.size + ' 页',
    additions.length && '新增 ' + additions.length + ' 页',
    remove.length && '移除 ' + remove.length + ' 页',
    order && '重新排序',
  ]
    .filter(Boolean)
    .join(' · ')
  const plan = preview(title, content, label, changes.join('\n'), {
    kind: 'slides',
    before: original,
    after: content,
    pages: mapped,
    notes: allowNotes,
  })
  return { ...plan, expanded }
}
