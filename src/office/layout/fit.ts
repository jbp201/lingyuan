import type { Deck, Slide, SlideTheme } from '../../studio/model'
import { inspectSlide } from '../../studio/slides/arrange'
import { gridText, isData, parseData, safeRowCount, type Grid } from '../../studio/slides/data'
import { bodyLines } from '../../studio/slides/format'
import { slideFits } from '../../studio/slides/paginate'
import { builds } from '../../studio/slides/typography'
import type { PageChange } from '../inspection'

const tooMany = () => Error('续排后超过 300 页，请减少本次修改的内容。')

function valid(slide: Slide, theme: SlideTheme) {
  return !inspectSlide(slide, theme).some((p) => p.blocking) && slideFits(slide, theme, false)
}

// A revision may paginate only the changed body. Keep every other field on
// the first page, and do not multiply the image or the presenter's notes.
function fragment(s: Slide, index: number, body: string): Slide {
  if (!index) return { ...s, body }
  const layout = ['image', 'cover', 'section'].includes(s.layout) ? 'bullets' : s.layout
  return {
    title: s.title + '（续 ' + (index + 1) + '）',
    layout,
    body,
    notes: '',
    source: s.source,
    kicker: s.kicker,
    subtitle: s.subtitle,
    theme: s.theme,
    build: builds.includes(layout) ? s.build : undefined,
  }
}

function tableRows(s: Slide, theme: SlideTheme, grid: Grid) {
  const pages: Slide[] = []
  const { header, rows } = grid
  if (header.length > 10) return []
  for (let i = 0; i < rows.length;) {
    if (pages.length >= 300) throw tooMany()
    let size = Math.min(rows.length - i, safeRowCount('table', header.length))
    while (size > 0) {
      const section = { header, rows: rows.slice(i, i + size) }
      const next = fragment(s, pages.length, gridText(section))
      if (slideFits(next, theme, size > 1)) {
        // Re-parse each block to catch a quoting or delimiter change. Never
        // split a row, drop a column, or convert native data to text.
        if (JSON.stringify(parseData(next.body, 'table').grid) !== JSON.stringify(section)) return []
        pages.push(next)
        i += size
        break
      }
      size--
    }
    if (!size) return []
  }
  return pages
}

function paragraphs(s: Slide, theme: SlideTheme) {
  const pages: Slide[] = []
  let block: string[] = []
  function flush() {
    if (pages.length >= 300) throw tooMany()
    pages.push(fragment(s, pages.length, block.join('\n')))
    block = []
  }
  const fit = (a: string[], comfortable = true) =>
    slideFits(fragment(s, pages.length, a.join('\n')), theme, comfortable)
  function add(line: string) {
    if (block.length && (block.length >= 5 || !fit([...block, line]))) flush()
    if (!block.length && !fit([line], false)) return false
    block.push(line)
    return true
  }
  for (const line of s.body.split('\n')) {
    if (add(line)) continue
    // Split long continuous prose only at sentence boundaries. Protect
    // references, equations, inline code and structured metric pairs.
    if (s.layout === 'metrics' || /[`$\\\[\]*_{}]|https?:/iu.test(line)) return []
    const sentences = line.split(/(?<=[。！？；!?;])(?=\S)|(?<=\.\s)(?=[A-Z])/u)
    if (sentences.length < 2) return []
    for (const part of sentences) if (!add(part)) return []
  }
  if (block.length) flush()
  // Avoid stranding a single item on its own last page. Rebalance only
  // across an actual newline, and require both resulting pages to fit.
  if (pages.length > 1) {
    const end = pages.length - 1
    const left = pages[end - 1].body.split('\n')
    const right = pages[end].body
    if (left.length >= 4 && !right.includes('\n')) {
      const split = Math.ceil((left.length + 1) / 2)
      const before = fragment(s, end - 1, left.slice(0, split).join('\n'))
      const after = fragment(s, end, [...left.slice(split), right].join('\n'))
      if (slideFits(before, theme) && slideFits(after, theme)) {
        pages[end - 1] = before
        pages[end] = after
      }
    }
  }
  const visible = (body: string) => bodyLines(body).join('').replace(/\s/g, '')
  if (pages.some((p) => !visible(p.body))) return []
  const raw = pages
    .map((p) => p.body)
    .join('')
    .replace(/\n/g, '')
  if (raw !== s.body.replace(/\n/g, '')) return []
  return pages.map((p) => visible(p.body)).join('') === visible(s.body) ? pages : []
}

function fit(slide: Slide, theme: SlideTheme, label: string, allowSplit: boolean, bodyChanged: boolean) {
  const data = isData(slide.layout) ? parseData(slide.body, slide.layout) : undefined
  if (bodyChanged && data?.error)
    throw Error(label + '的数据不能按原生图表或表格读取。请保留表头与列数，图表数值需有效且单位一致。')
  if (valid(slide, theme)) return [slide]
  if (!allowSplit) throw Error(label + '超出单页容量。本次不能自动加页，请缩短该页内容或另行授权整稿续排。')
  let parts: Slide[] = []
  if (bodyChanged) {
    if (slide.layout === 'table' && data?.grid) parts = tableRows(slide, theme, data.grid)
    // Splitting a comparison, step sequence or chart can change meaning.
    else if (!isData(slide.layout) && !['equation', 'steps', 'compare'].includes(slide.layout))
      parts = paragraphs(slide, theme)
  }
  if (parts.length < 2 || !parts.every((p) => valid(p, theme)))
    throw Error(label + '超出单页容量，无法原样续排。请缩短文字、分开提交各页或调整数据范围。')
  return parts
}

export function fitRevision(
  original: Deck,
  slides: Slide[],
  changes: PageChange[],
  touched: Set<Slide>,
  allowSplit: boolean,
) {
  const result: Slide[] = []
  const pages: PageChange[] = []
  const notices: string[] = []
  const mapped = new Map(changes.map((c) => [c.to, c]))
  let active = -1
  for (const [i, slide] of slides.entries()) {
    const change = mapped.get(i)
    const to = result.length
    if (change) pages.push({ ...change, to })
    if (!change || !touched.has(slide)) {
      result.push(slide)
      continue
    }
    if (active < 0) active = to
    const old = change.from == null ? undefined : original.slides[change.from]
    const label =
      change.from == null ? '新增页（副本第 ' + (to + 1) + ' 页）' : '原第 ' + (change.from + 1) + ' 页'
    const notesOnly =
      old &&
      old.notes !== slide.notes &&
      old.body === slide.body &&
      old.title === slide.title &&
      old.source === slide.source &&
      old.kicker === slide.kicker &&
      old.subtitle === slide.subtitle
    const parts = notesOnly
      ? [slide]
      : fit(slide, original.theme, label, allowSplit, old?.body !== slide.body)
    result.push(...parts)
    if (result.length > 300) throw tooMany()
    if (parts.length > 1) {
      notices.push(label + ' → 副本第 ' + (to + 1) + '–' + result.length + ' 页')
      for (let j = 1; j < parts.length; j++)
        pages.push({ label: '续页 ' + (j + 1) + '/' + parts.length, to: to + j })
    }
  }
  if (result.length > 300) throw tooMany()
  pages.push(...changes.filter((c) => c.to == null))
  const content: Deck = { ...original, slides: result, active: Math.max(0, active) }
  return { content, pages, notices, expanded: result.length - slides.length }
}
