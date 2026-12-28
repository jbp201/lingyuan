import { createTwoFilesPatch } from 'diff'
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

export type Revision = { title: string; content: Paper | Workbook | Deck; summary: string; detail: string }
type Correction = { before: string; after: string }
type CellEdit = { sheet: string; cell: string; before: string; after: string }
type SlideEdit = { page: number; title?: string; body?: string; notes?: string }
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
): Revision => {
  if (detail.length > 100000) throw new Error('修订较多，请分批预览。')
  return { title, content, summary: '创建修订副本《' + title + '》 · ' + summary + ' · 保留原件', detail }
}

export function revisePaper(work: Work<Paper>, title: string, edits: Correction[], append: string) {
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
  const count = edits.length + (append.trim() ? 1 : 0)
  const note = missing ? '，' + missing + ' 条批注需重新定位' : ''
  return preview(
    title,
    { ...result, text, review },
    count + ' 处正文修改' + note,
    diff(work.title + '.md', original.text, text),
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
  const details = targets.map(({ n, r, c, key, before, after }) => {
    const result = calculate(r, c, n)
    if (after.startsWith('=') && result.error)
      throw new Error(key + ' 的新公式无法求值。请修正公式后再提交。')
    const computed = after.startsWith('=')
      ? '   预览结果 ' + displayCell(content.sheets[n], r, c, result.value)
      : ''
    return [key, '− ' + JSON.stringify(before), '+ ' + JSON.stringify(after) + computed].join('\n')
  })
  if (!targets.length) throw new Error('请先指定要修改的单元格。')
  content.active = targets[0].n
  return preview(title, content, targets.length + ' 个单元格', details.join('\n\n'))
}

function slideBody(page: Slide) {
  return ['# ' + page.title, '', page.body, '', '讲者备注', page.notes].join('\n')
}
export function reviseDeck(work: Work<Deck>, title: string, edits: SlideEdit[]) {
  const content = structuredClone(work.content)
  const seen = new Set<number>()
  const details = edits.map((edit) => {
    if (!Number.isInteger(edit.page) || edit.page < 1 || edit.page > content.slides.length)
      throw new Error('请核对原演示中的页码。')
    if (seen.has(edit.page)) throw new Error('请合并对同一页的修改。')
    seen.add(edit.page)
    const i = edit.page - 1
    const old = content.slides[i]
    const next = {
      ...old,
      title: edit.title ?? old.title,
      body: edit.body ?? old.body,
      notes: edit.notes ?? old.notes,
    }
    content.slides[i] = next
    return diff(work.title + '-第' + edit.page + '页.md', slideBody(old), slideBody(next))
  })
  if (!details.length) throw new Error('请先指定要修改的页面。')
  content.active = edits[0].page - 1
  return preview(title, content, details.length + ' 页演示', details.join('\n'))
}
