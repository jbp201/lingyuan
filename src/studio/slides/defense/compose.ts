import type { Deck, Paper, Slide } from '../../model'
import { budget } from '../../media'
import { inspectSlide, splitSlide, textGroups } from '../arrange'
import { gridText, pageData, parseData, type Grid } from '../data'
import { slideLayout } from '../layout'
import { abbreviate } from '../typography'
import { Catalog, omittedMarkers, readable } from './references'
import {
  cardNumber,
  defaultTitle,
  lineRange,
  personalText,
  textOf,
  textPosition,
  type Card,
  type PaperParts,
  type Project,
  type SheetItem,
} from './model'
import { columnOf, personalColumn, projectGrid, quoteFor } from './sources'

export interface Issue {
  text: string
  page?: number
  card?: number
  blocking?: boolean
}
export interface Group {
  card: number
  start: number
  end: number
  name: string
  location: string
}
export interface Output {
  deck: Deck
  main: number
  groups: Group[]
  notes: number
  references: number
  footnotes: number
  issues: Issue[]
}
export class InvalidCard extends Error {
  constructor(
    readonly card: number,
    message: string,
  ) {
    super(cardNumber(card) + ' · ' + message)
  }
}
interface Ready {
  page: (catalog: Catalog) => Slide[]
  origin: string
  detail: (catalog: Catalog) => string
  warnings: string[]
}
const compact = (value: string) => value.replace(/\s+/g, ' ').trim()

function speaker(card: Card) {
  const rows: string[] = []
  if (card.notes.trim()) rows.push('我的讲稿\n' + card.notes.trim())
  for (const part of card.remarks) {
    const quote = quoteFor(part.item, part)
    const label =
      part.item.kind === 'speaker' ? '原稿讲稿' : personalText(part.item) ? '稿内个人记录' : '文稿摘录'
    rows.push(`${label} · ${textPosition(quote)}\n${textOf(quote)}`)
  }
  return rows.join('\n\n')
}
function projectedGrid(grid: Grid, apply: (v: string) => string): Grid {
  return { header: grid.header.map(apply), rows: grid.rows.map((row) => row.map(apply)) }
}
function sameGrid(a: Grid, b: Grid) {
  const line = (x: string[], y?: string[]) =>
    y && x.length === y.length && x.every((v, i) => v.trim() === y[i])
  return (
    line(a.header, b.header) &&
    a.rows.length === b.rows.length &&
    a.rows.every((row, index) => line(row, b.rows[index]))
  )
}

function prepare(
  card: Card,
  index: number,
  project: Project,
  catalog: Catalog,
  sourceName: (book: SheetItem) => string,
): Ready {
  const material = card.material
  if (material.problem) throw new Error(material.problem)
  if (material.kind === 'speaker') throw new Error('讲者备注不能作为公开原文。')
  const paper = material.source === 'paper'
  const label = cardNumber(index)
  const warnings: string[] = []
  const excerpt = card.statement
  if (excerpt && excerpt.item.kind !== 'text') throw new Error('公开说明必须来自正文段落。')
  if (excerpt?.placement === 'aside' && material.kind !== 'figure' && material.kind !== 'formula')
    throw new Error('仅图示和公式页能放置旁注，请更换原文位置。')
  const selected = excerpt && quoteFor(excerpt.item, excerpt)
  const personal = personalText(material) || !!(selected && personalText(selected.item))
  if (personal) warnings.push('材料在原稿中标为个人观点或归纳，请与文献原句区分。')
  const quoted = selected ? textOf(selected) : ''
  const quoteTitle = excerpt?.placement === 'title'
  const title = quoteTitle
    ? quoted
    : card.title.trim() ||
      (paper ? defaultTitle(card) : project.includeNames ? material.sheetName : '数据对照')
  const sourceTitle = quoteTitle || (!card.title.trim() && paper)
  if (sourceTitle) catalog.add(title)
  const rawText = material.kind === 'text' ? quoteFor(material, card.span) : undefined
  if ((selected && omittedMarkers(selected)) || (rawText && omittedMarkers(rawText)))
    warnings.push('所选片段未包含原段全部引文或脚注标记。请核对出处是否齐全。')
  const body = rawText
    ? textOf(rawText)
    : material.kind === 'formula'
      ? material.text
      : excerpt?.placement === 'aside'
        ? quoted
        : ''
  if (body && material.kind !== 'formula') catalog.add(body)
  if (excerpt?.placement === 'aside') catalog.add(quoted)
  const statement = selected
    ? ' · ' + (quoteTitle ? '标题原文' : '旁注原文') + ' ' + textPosition(selected)
    : ''
  const sheet = paper ? undefined : sourceName(material)
  const position = paper
    ? rawText
      ? textPosition(rawText)
      : lineRange(material.line, material.end)
    : material.spec.area
  const extra = compact(card.unit)
  const locationBase = paper ? '文稿 · ' + position : sheet + ' · ' + position
  const header = paper ? material.heading : sheet!
  const kicker = abbreviate(compact(header.replace(/\[@[^\]\n]+\]/g, '')), 36)
  const titleSource = paper ? material.caption : ''
  const publicSource =
    project.includeSources && paper ? [header, titleSource].filter(Boolean).join(' · ') : ''
  if (publicSource) catalog.add(publicSource)
  const refNumber =
    paper && material.caption ? material.caption.match(/^[图表]\s*\d+(?:[-.]\d+)*/)?.[0] : ''
  const footer = [
    label,
    paper ? '文稿 ' + position : abbreviate(sheet!, 20) + ' · ' + position,
    refNumber,
    selected ? (quoteTitle ? '标题' : '说明') + '源自文稿 ' + textPosition(selected).split(' · ')[0] : '',
    extra,
  ]
    .filter(Boolean)
    .join(' · ')
  const notes = speaker(card)
  let shown: Grid | undefined
  let details = ''
  if (material.kind === 'sheet' || material.kind === 'table') {
    const { plot } = card
    if (!plot || !material.grid) throw new Error('请选择要展示的数据。')
    const selection = projectGrid(material.grid, plot)
    shown = selection.shown
    if (shown.header.some(personalColumn))
      warnings.push('展示列可能包含姓名、编号或联系方式，请核对是否适合公开。')
    if (paper) for (const row of [shown.header, ...shown.rows]) for (const cell of row) catalog.add(cell)
    details =
      ' · 展示列 ' +
      [plot.category, ...plot.columns].map((col) => columnOf(material, col)).join('、') +
      ` · ${shown.rows.length} 条`
    if (selection.omitted) details += ` · 已排除 ${selection.omitted} 条合计行`
    if (!paper) {
      if (material.blanks) details += ` · 空行 ${material.blanks} 条`
      if (material.errors)
        warnings.push(`所选区域有 ${material.errors} 个公式错误，请核对展示列。表格按原错误值保留。`)
      if (!material.spec.firstHeader) details += ' · 首行作数据'
    }
    if (plot.layout !== 'table' && new Set(shown.rows.map((row) => row[0])).size !== shown.rows.length)
      warnings.push('存在同名类别，图表会逐行展示，不自动合并。')
  }
  if (!sourceTitle && /\[@[^\]]+\]/.test(title))
    warnings.push('自拟标题中的引用标记仅作文字展示，不会据此新增题录。')
  return {
    warnings,
    origin: compact(locationBase),
    detail: (ctx) =>
      compact([ctx.render(publicSource), extra].filter(Boolean).join(' · ') + details + statement).replace(
        /^·\s*/,
        '',
      ),
    page: (ctx) => {
      const text = sourceTitle ? compact(readable(ctx.render(title))) : compact(title)
      if (!text) throw new Error('请填写本页标题。')
      const tag = personal
        ? '稿内个人观点'
        : quoteTitle
          ? '标题选自原稿'
          : card.title.trim()
            ? '自拟标题'
            : material.kind === 'formula'
              ? '公式与说明'
              : material.kind === 'text'
                ? '原文选段'
                : '材料对照'
      const heading = compact(header) === text ? '' : kicker
      const base = {
        title: text,
        source: footer,
        kicker: heading ? [tag, heading].join('  /  ') : tag,
        notes,
      }
      if (material.kind === 'figure') {
        if (!material.figure) throw new Error('缺少本机插图，无法生成此页。')
        return [{ ...base, layout: 'image', body: readable(ctx.render(body)), image: material.figure }]
      }
      if (material.kind === 'formula')
        return [
          {
            ...base,
            layout: 'equation',
            body:
              material.text + (excerpt?.placement === 'aside' ? '\n' + readable(ctx.render(quoted)) : ''),
          },
        ]
      if (shown && card.plot) {
        const grid = paper ? projectedGrid(shown, (value) => ctx.render(value)) : shown
        const layout = card.plot.layout
        const pages = pageData(grid, layout)
        if (!pages.length || pages.length > 300) throw new Error('数据拆分页数超限，请缩小区域。')
        if (pages.length > 1) warnings.push(`数据已拆为 ${pages.length} 页，请比较各页量纲、坐标轴和续表。`)
        return pages.map((part, i) => {
          const body = gridText(part)
          const rendered = parseData(body, layout)
          if (!rendered.grid || !sameGrid(part, rendered.grid))
            throw new Error('部分单元格在演示版式中无法完整保留。请检查空行、换行与分隔符。')
          return {
            ...base,
            layout,
            body,
            title: text + (pages.length > 1 ? `（${i + 1}/${pages.length}）` : ''),
            notes: i ? '' : notes,
          }
        })
      }
      const literal = readable(ctx.render(body))
      if (!literal) throw new Error('无法提取可显示的文字，请重新选择段落。')
      return splitSlide({ ...base, body: literal, layout: card.textStyle }, false)
    },
  }
}

/** Keep the handover index in native PowerPoint table cells. If one record is too
 * long for a cell even on its own page, let it continue as editable paragraphs. */
function indexPages(rows: string[][], project: Project, source: string) {
  const pages: Slide[] = []
  const base = { title: '来源索引', kicker: '答辩备查', notes: '', source }
  for (let start = 0; start < rows.length;) {
    let count = Math.min(6, rows.length - start)
    for (; count > 0; count--) {
      const grid = {
        header: ['证据 · 演示页', '原始位置', '材料说明与口径'],
        rows: rows.slice(start, start + count),
      }
      const slide: Slide = { ...base, layout: 'table', body: gridText(grid) }
      const parsed = parseData(slide.body, 'table')
      if (!parsed.grid || !sameGrid(grid, parsed.grid) || inspectSlide(slide, project.theme).length)
        continue
      pages.push(slide)
      break
    }
    if (!count) {
      for (const body of textGroups(rows[start].join(' · '), 3, 110))
        pages.push({ ...base, layout: 'quote', body })
      count = 1
    }
    start += count
  }
  return pages.map((p, i) => ({
    ...p,
    title: p.title + (pages.length > 1 ? `（${i + 1}/${pages.length}）` : ''),
  }))
}

export function compose(paper: Paper, parts: PaperParts, project: Project): Output {
  const issues: Issue[] = []
  const cards = project.cards
  const catalog = new Catalog()
  const aliases = new Map<string, string>()
  const sourceName = (item: SheetItem) => {
    if (project.includeNames) return item.title + ' · ' + item.sheetName
    if (!aliases.has(item.spec.work)) aliases.set(item.spec.work, '工作簿 ' + (aliases.size + 1))
    return aliases.get(item.spec.work) + ' · 第 ' + (item.spec.sheet + 1) + ' 表'
  }
  const all = cards.map((card, i) => {
    try {
      return prepare(card, i, project, catalog, sourceName)
    } catch (error) {
      throw new InvalidCard(i, error instanceof Error ? error.message : '工作材料无法读取。')
    }
  })
  catalog.finish(paper, parts.footnotes)
  for (const warning of catalog.warnings) issues.push({ text: warning })
  const groups: Group[] = []
  const slides: Slide[] = []
  const linked: string[][] = []
  const cover: Slide = {
    layout: 'cover',
    title: project.title.trim(),
    kicker: '论文答辩',
    body: project.coverAuthor ? paper.author : '',
    notes: '',
  }
  const push = (slide: Slide, card?: number) => {
    if (slides.length >= 300) throw new Error('演示超过 300 页，请减少条目或缩小数据范围。')
    if (slide.image)
      budget(
        slides.map((s) => s.image),
        slide.image,
      )
    const page = slides.length
    const checks = inspectSlide(slide, project.theme)
    for (const check of checks) issues.push({ page, card, text: check.message, blocking: check.blocking })
    if (
      !checks.some((c) => c.blocking) &&
      slideLayout(slide, project.theme, page + 1, 300).some((p) => p.clipped)
    ) {
      const notice = issues.find((item) => item.page === page && item.text.includes('省略号'))
      if (notice) notice.blocking = true
      else
        issues.push({ page, card, text: '页面有文字超出投影区域，请缩短标题或改选原文。', blocking: true })
    }
    slides.push(slide)
  }
  if (!cover.title) issues.push({ text: '请填写封面题名。', blocking: true })
  if (!Number.isFinite(project.minutes) || project.minutes <= 0 || project.minutes > 180)
    issues.push({ text: '演练目标需大于 0 且不超过 180 分钟。', blocking: true })
  push(cover)
  for (const [i, entry] of all.entries()) {
    try {
      const start = slides.length
      const batch = entry.page(catalog)
      for (const slide of batch) push(slide, i)
      const end = slides.length - 1
      if (start > end) throw new Error('没有可以生成的页面。')
      const details = entry.detail(catalog)
      const alias = cards[i].material.source === 'paper' && project.includeNames ? parts.workTitle : ''
      const location = [alias, entry.origin, details].filter(Boolean).join(' · ')
      groups.push({ card: i, start, end, name: batch[0].title, location })
      for (const text of entry.warnings) issues.push({ text, card: i, page: start })
      if (project.includeSources) {
        const range = start === end ? String(start + 1) : `${start + 1}–${end + 1}`
        linked.push([`${cardNumber(i)} · 第 ${range} 页`, entry.origin, details || '—'])
      }
    } catch (error) {
      throw new InvalidCard(i, error instanceof Error ? error.message : '无法编排此页。')
    }
  }
  const main = slides.length
  const appendix = (title: string, items: string[], source: string) => {
    if (!items.length) return
    const chunks = textGroups(items.join('\n'), 4, 140)
    for (const [i, body] of chunks.entries())
      push({
        title: title + (chunks.length > 1 ? `（${i + 1}/${chunks.length}）` : ''),
        body,
        source,
        notes: '',
        kicker: '答辩备查',
        layout: 'bullets',
      })
  }
  const origin = project.includeNames
    ? `文稿 · ${abbreviate(parts.workTitle, 46)}`
    : '按生成时的文稿行号和工作表区域定位'
  for (const page of indexPages(linked, project, origin)) push(page)
  appendix(
    '脚注与说明',
    catalog.notes.map((n) => catalog.render(n)),
    '仅列公开材料所用脚注',
  )
  appendix('参考文献', catalog.references, '按所选原文的引文标记编排 · 请复核正式著录')
  const deck: Deck = {
    kind: 'slides',
    active: 0,
    theme: project.theme,
    slides,
    goalSeconds: Math.round(project.minutes * 60),
  }
  return {
    deck,
    main,
    groups,
    notes: slides.filter((s) => !!s.notes.trim()).length,
    references: catalog.references.length,
    footnotes: catalog.notes.length,
    issues,
  }
}
