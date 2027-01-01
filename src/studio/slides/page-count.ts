import type { Slide, SlideTheme } from '../model'
import { bodyLines, emptySlide } from './format'
import { isData, parseData } from './data'
import { noteText } from './brief-structure'
import { slideFits } from './paginate'
import { em, wrapText } from './typography'

export interface SourcePage {
  original: Slide
  raw: string
  pages: Slide[]
  condensed: boolean
  directions: boolean
  gridFallback?: boolean
  tableIssue?: string
  merged?: { points: string[]; speaker: string }
}

function fitsOne(slide: Slide, theme: SlideTheme) {
  if (isData(slide.layout)) {
    const parsed = parseData(slide.body, slide.layout)
    if (!parsed.grid || parsed.grid.header.length > 10 || parsed.grid.rows.length > 24) return false
  }
  if (['steps', 'metrics'].includes(slide.layout) && bodyLines(slide.body).length > 8) return false
  return slideFits(slide, theme, true)
}

function excerpt(t: string, limit: number) {
  if (em(t) <= limit) return t
  const full = t.match(/^.+?[。！？!?；;](?:\s|$|(?=\S))/u)?.[0]?.trim()
  if (full && em(full) <= limit) return full
  const line = wrapText(t, limit - 1)[0]?.trim()
  return line ? line.replace(/[，、,:：\s]+$/, '') + '…' : ''
}
const mismatch = (target: number) =>
  new Error('无法在保留全部图表和图片的前提下排成 ' + target + ' 页，请减少同页材料，或允许增加页数。')

function condensed(item: SourcePage, theme: SlideTheme, target: number): SourcePage {
  const s = item.original
  if (fitsOne(s, theme)) return { ...item, pages: [s] }
  if (isData(s.layout) || s.layout === 'equation') throw mismatch(target)
  const lines = bodyLines(s.body)
  if (!lines.length && !s.title && !s.image) throw mismatch(target)
  const head = excerpt(s.title, 36)
  const layout =
    s.layout === 'cover' || s.layout === 'section' || s.layout === 'image' || s.layout === 'closing'
      ? s.layout
      : 'bullets'
  const count = layout === 'cover' || layout === 'section' ? 2 : 4
  const notes = item.condensed ? s.notes : noteText(s.notes, '完整原文\n' + item.raw)
  for (const budget of [65, 46, 28]) {
    const body = lines
      .slice(0, count)
      .map((t) => excerpt(t, budget))
      .join('\n')
    const compact: Slide = {
      ...s,
      layout,
      title: head,
      body,
      notes,
      build: undefined,
      subtitle: s.subtitle ? excerpt(s.subtitle, 43) : undefined,
    }
    if (fitsOne(compact, theme)) return { ...item, pages: [compact], condensed: true }
  }
  throw mismatch(target)
}

function canCombine(s: Slide) {
  return !s.image && !isData(s.layout) && s.layout !== 'equation'
}

/** When only one continuation is over budget, keep the other pages. This
 * prevents losing later topics by summarising a whole chapter to one page
 * and then filling the count by repeatedly splitting that same summary. */
function tighten(group: SourcePage, amount: number, theme: SlideTheme, target: number): SourcePage {
  if (amount <= 1 || !canCombine(group.original)) return condensed(group, theme, target)
  const pages: Slide[] = []
  let shortened = group.condensed
  for (let i = 0; i < amount; i++) {
    const segment = group.pages.slice(
      Math.floor((i * group.pages.length) / amount),
      Math.floor(((i + 1) * group.pages.length) / amount),
    )
    const first = segment[0]
    const original = {
      ...first,
      title: group.original.title + (i ? '（续 ' + (i + 1) + '）' : ''),
      body: segment.map((s) => s.body).join('\n'),
      notes: '',
    }
    const part = condensed({ ...group, original, condensed: false }, theme, target)
    pages.push({ ...part.pages[0], notes: '' })
    shortened ||= part.condensed
  }
  const notes = group.original.notes
  pages[0].notes = shortened && !group.condensed ? noteText(notes, '完整原文\n' + group.raw) : notes
  return { ...group, pages, condensed: shortened }
}

function combine(
  a: SourcePage,
  b: SourcePage,
  theme: SlideTheme,
  target: number,
  title: string,
): SourcePage {
  const left = a.original,
    right = b.original
  const summary = (s: Slide) => {
    const line = (s.subtitle || bodyLines(s.body)[0] || '').replace(/[|｜]/g, '　')
    const head = excerpt(s.title, 17)
    return [head, line && excerpt(line, 44)].filter(Boolean).join('｜')
  }
  const points = [
    ...(a.merged?.points ?? [summary(left)]),
    ...(b.merged?.points ?? [summary(right)]),
  ].filter(Boolean)
  const speaker = noteText(a.merged?.speaker ?? left.notes, b.merged?.speaker ?? right.notes)
  const raw = noteText(a.raw, b.raw)
  const notes = noteText(speaker, '合并前的完整原文\n' + raw)
  const head = (target === 1 && title) || left.title || right.title
  const active = points.slice()
  if (head === left.title && active[0]?.startsWith(excerpt(left.title, 17) + '｜'))
    active[0] = active[0].slice(active[0].indexOf('｜') + 1)
  const slide: Slide = {
    ...emptySlide(),
    title: head,
    layout: 'bullets',
    theme: left.theme,
    body: active.join('\n'),
    notes,
  }
  return condensed(
    {
      original: slide,
      pages: [slide],
      raw,
      condensed: true,
      directions: a.directions || b.directions,
      tableIssue: a.tableIssue ?? b.tableIssue,
      merged: { points, speaker },
    },
    theme,
    target,
  )
}

function divide(s: Slide): [Slide, Slide] | undefined {
  if (
    !canCombine(s) ||
    s.layout === 'cover' ||
    s.layout === 'section' ||
    s.layout === 'compare' ||
    s.layout === 'quote'
  )
    return
  const entries = bodyLines(s.body)
  if (entries.length < 2) {
    const split =
      entries[0]
        ?.match(/[^。！？!?；;]+[。！？!?；;]*/gu)
        ?.map((t) => t.trim())
        .filter(Boolean) ?? []
    if (split.length < 2) return
    entries.splice(0, entries.length, ...split)
  }
  const middle = Math.ceil(entries.length / 2)
  return [
    { ...s, body: entries.slice(0, middle).join('\n') },
    { ...s, title: s.title + '（续）', body: entries.slice(middle).join('\n'), notes: '' },
  ]
}

/** A requested count controls real pages, not a post-export slice. Never
 * manufacture content or silently subset the source of a numeric exhibit. */
export function settlePages(
  groups: SourcePage[],
  theme: SlideTheme,
  name: string,
  target: number | undefined,
  allowCover: boolean,
) {
  const total = () => groups.reduce((n, g) => n + g.pages.length, 0)
  if (target !== undefined) {
    if (!Number.isInteger(target) || target < 1 || target > 300)
      throw new Error('指定页数应是 1 到 300 之间的整数。')
    while (total() > target) {
      const over = total() - target
      let use = -1
      for (const [i, group] of groups.entries()) {
        if (group.pages.length < 2) continue
        if (
          !canCombine(group.original) &&
          (group.pages.length - 1 > over || !fitsOne(group.original, theme))
        )
          continue
        if (use < 0 || group.pages.length > groups[use].pages.length) use = i
      }
      if (use >= 0) {
        groups[use] = tighten(groups[use], groups[use].pages.length - over, theme, target)
        continue
      }
      let pair = -1,
        best = Infinity
      for (let i = 0; i < groups.length - 1; i++) {
        const a = groups[i].original,
          b = groups[i + 1].original
        if (groups[i].pages.length !== 1 || groups[i + 1].pages.length !== 1) continue
        if (!canCombine(a) || !canCombine(b)) continue
        const cost =
          em(a.body) + em(b.body) + (a.layout === 'cover' ? 10000 : 0) + (b.layout === 'closing' ? 5000 : 0)
        if (cost < best) {
          pair = i
          best = cost
        }
      }
      if (pair < 0) throw mismatch(target)
      groups.splice(pair, 2, combine(groups[pair], groups[pair + 1], theme, target, name))
    }
    if (total() < target && allowCover && name && groups[0]?.original.layout !== 'cover') {
      const s: Slide = { ...emptySlide(), title: name, layout: 'cover' }
      groups.unshift({ original: s, raw: name, pages: [s], directions: false, condensed: false })
    }
    while (total() < target) {
      let selected: { group: SourcePage; index: number; pair: [Slide, Slide]; cost: number } | undefined
      for (const group of groups)
        for (const [index, s] of group.pages.entries()) {
          const cost = em(s.body)
          if (selected && cost <= selected.cost) continue
          const pair = divide(s)
          if (pair && pair.every((part) => fitsOne(part, theme))) selected = { group, index, pair, cost }
        }
      if (!selected) throw new Error('现有材料不足以排成 ' + target + ' 页，请补充要点或减少指定页数。')
      const { group, index, pair } = selected
      group.pages.splice(index, 1, ...pair)
    }
  }
  if (total() > 300) throw new Error('排版后超过 300 页，请按章节分开制作。')
  const slides: Slide[] = [],
    condensedPages: number[] = [],
    advice: number[] = []
  const tableWarnings: string[] = []
  for (const group of groups) {
    if (group.condensed) condensedPages.push(slides.length + 1)
    if (group.directions) advice.push(slides.length + 1)
    if (group.tableIssue) tableWarnings.push('第 ' + (slides.length + 1) + ' 页' + group.tableIssue)
    slides.push(...group.pages)
  }
  const notices: string[] = []
  if (tableWarnings.length)
    notices.push(
      tableWarnings.slice(0, 3).join('') +
        (tableWarnings.length > 3 ? '另有 ' + (tableWarnings.length - 3) + ' 页。' : '') +
        '未自动转为原生表格，内容按文字保留。请将表格分开放置并核对各行列数。',
    )
  if (groups.some((group) => group.gridFallback))
    notices.push('部分图表类型、单位、数据或标签不适合直接绘制，已保留为可编辑表格。')
  if (condensedPages.length)
    notices.push('第 ' + condensedPages.join('、') + ' 页已提炼要点，完整原文保留在对应页的演讲备注中。')
  if (advice.length) notices.push('设计说明已移入演讲备注。')
  return { slides, condensedPages, notices }
}
