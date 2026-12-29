import type { Deck, Slide, SlideLayout, SlideTheme } from '../model'
import { gridText, isData, pageData, toChart, type Grid } from './data'
import { slideLayout } from './layout'
import { builds, em, wrapText } from './typography'
import { bodyLines } from './format'

const tooLong = () => new Error('排版后超过 300 页，请按章节分开制作。')
const suffix = (index: number) => (index ? '（续 ' + (index + 1) + '）' : '')
function fragment(slide: Slide, index: number, body: string, layout: SlideLayout = slide.layout): Slide {
  return {
    ...slide,
    layout,
    body,
    title: slide.title + suffix(index),
    notes: index ? '' : slide.notes,
    image: index ? undefined : slide.image,
    build: builds.includes(layout) ? slide.build : undefined,
  }
}

function fits(slide: Slide, theme: SlideTheme, comfortable = true) {
  const parts = slideLayout(slide, theme, 2, 2)
  for (const p of parts) {
    if (p.clipped) return false
    if (
      comfortable &&
      p.size &&
      p.role &&
      ['line', 'detail', 'value', 'metric'].includes(p.role) &&
      p.size < 20
    )
      return false
    if (p.table) {
      const { grid, size, rowHeight, widths } = p.table
      if (comfortable && size < 18) return false
      const cells = [grid.header, ...grid.rows]
      if (
        cells.some((row) =>
          row.some(
            (v, i) =>
              wrapText(v, Math.max(1, (widths[i] - 26) / size)).length * size * 1.28 > rowHeight - 8,
          ),
        )
      )
        return false
    }
  }
  return true
}
export { fits as slideFits }

/** Prefer punctuation over breaking an English word or a Chinese clause.
 * The text is never truncated to the preview's pixel budget. */
function phrases(value: string, limit: number) {
  const result: string[] = []
  let current = '',
    width = 0
  for (const part of value.match(/[^。！？；!?;，,、]+[。！？；!?;，,、]*|[。！？；!?;，,、]+/gu) ?? []) {
    const length = em(part)
    if (current && width + length > limit) {
      result.push(current)
      current = ''
      width = 0
    }
    if (length > limit) {
      const lines = wrapText(part, limit)
      result.push(...lines.slice(0, -1))
      current = lines.at(-1) || ''
      width = em(current)
    } else {
      current += part
      width += length
    }
  }
  if (current) result.push(current)
  return result
}

function tablePages(slide: Slide, theme: SlideTheme, grid: Grid): Slide[] {
  if (!isData(slide.layout)) return []
  const pages: Slide[] = []
  const add = (g: Grid, kind: SlideLayout) => {
    if (pages.length >= 300) throw tooLong()
    let layout = kind
    if (isData(layout) && layout !== 'table') {
      try {
        const chart = toChart(g, layout)
        const labelLimit = layout === 'bars' ? 8.8 : Math.max(1, (965 / chart.labels.length - 24) / 21)
        const legendLimit = (1134 / chart.series.length - 62) / 18
        if (
          chart.labels.some((s) => em(s) > labelLimit) ||
          chart.series.some((s) => em(s.name) > legendLimit)
        )
          layout = 'table'
      } catch {
        layout = 'table'
      }
    }
    const next = fragment(slide, pages.length, gridText(g), layout)
    if (layout === 'table' && !fits(next, theme)) {
      if (g.rows.length > 1) {
        const mid = Math.ceil(g.rows.length / 2)
        add({ ...g, rows: g.rows.slice(0, mid) }, layout)
        add({ ...g, rows: g.rows.slice(mid) }, layout)
        return
      }
      if (g.header.length > 2) {
        const mid = 1 + Math.ceil((g.header.length - 1) / 2)
        for (const [from, to] of [
          [1, mid],
          [mid, g.header.length],
        ]) {
          const pick = (row: string[]) => [row[0], ...row.slice(from, to)]
          add({ header: pick(g.header), rows: g.rows.map(pick) }, layout)
        }
        return
      }
      if (!fits(next, theme, false))
        throw new Error('「' + slide.title.slice(0, 40) + '」有单元格过长，请拆成短行或移到讲稿。')
    }
    pages.push(next)
  }
  for (const group of pageData(grid, slide.layout)) add(group, slide.layout)
  return pages
}

function textPages(slide: Slide, theme: SlideTheme): Slide[] {
  const layout = slide.layout
  const lines = bodyLines(slide.body)
  if (!lines.length || layout === 'equation') return [slide]
  const amount =
    layout === 'steps' || layout === 'metrics' || layout === 'closing' ? 4 : layout === 'compare' ? 8 : 5
  if (lines.length <= amount && em(slide.body) <= 360 && fits(slide, theme)) return [slide]
  if (layout === 'compare') {
    // Keep the two columns distinguishable on overflow. A blank line in the
    // authored body allows unequal numbers of points on the two sides.
    const groups = slide.body.split(/\n\s*\n/).map(bodyLines)
    const mid = Math.ceil(lines.length / 2)
    const columns = groups.length === 2 ? groups : [lines.slice(0, mid), lines.slice(mid)]
    if (columns.every((col) => col.length > 0)) {
      const left = columns[0],
        right = columns[1]
      const rest = columns.map((col) => col.slice(1).flatMap((t) => phrases(t, 70)))
      if (rest.some((col) => col.length)) {
        const result: Slide[] = []
        while (rest.some((col) => col.length)) {
          const one = [left[0]],
            two = [right[0]]
          let count = 0
          for (let j = 0; j < 3; j++) {
            const add = [rest[0][0], rest[1][0]]
            if (!add.some(Boolean)) break
            const text = [
              [...one, add[0]].filter(Boolean).join('\n'),
              [...two, add[1]].filter(Boolean).join('\n'),
            ].join('\n\n')
            if (!fits(fragment(slide, result.length, text), theme)) break
            if (rest[0].length) one.push(rest[0].shift()!)
            if (rest[1].length) two.push(rest[1].shift()!)
            count++
          }
          if (!count) break
          result.push(fragment(slide, result.length, one.join('\n') + '\n\n' + two.join('\n')))
          if (result.length > 300) throw tooLong()
        }
        if (!rest.some((col) => col.length)) return result
      }
    }
    if (fits(slide, theme, false)) return [slide]
  }
  const pages: Slide[] = []
  // Keep a step or measure and its explanation together whenever they fit
  // as one row. Exceptionally long entries become prose, never stray values.
  const structured = layout === 'metrics' || layout === 'steps'
  const entries = lines.flatMap((line) => {
    if (structured && em(line) <= 315 && fits(fragment(slide, 0, line), theme, false))
      return [{ value: line, prose: false }]
    return phrases(line, layout === 'image' ? 86 : 125).map((value) => ({ value, prose: structured }))
  })
  let cursor = 0
  while (cursor < entries.length) {
    if (pages.length >= 300) throw tooLong()
    const prose = entries[cursor].prose
    let style: SlideLayout = layout === 'compare' || prose ? 'bullets' : layout
    if (pages.length && ['image', 'cover', 'section'].includes(style)) style = 'bullets'
    const group: string[] = []
    while (cursor < entries.length && group.length < amount) {
      if (entries[cursor].prose !== prose) break
      const text = [...group, entries[cursor].value].join('\n')
      if (group.length && em(text) > 265) break
      const candidate = fragment(slide, pages.length, text, style)
      if (!fits(candidate, theme)) {
        if (group.length) break
        if (!fits(candidate, theme, false)) {
          if (style === 'bullets')
            throw new Error('「' + slide.title.slice(0, 40) + '」的文字过长，请分段后再生成。')
          if (['cover', 'image', 'section'].includes(style) && !pages.length)
            pages.push(fragment(slide, 0, '', style))
          style = 'bullets'
          continue
        }
      }
      group.push(entries[cursor++].value)
    }
    pages.push(fragment(slide, pages.length, group.join('\n'), style))
  }
  return pages
}

export function paginate(source: Slide, theme: SlideTheme, grid?: Grid): Slide[] {
  const slide = { ...source }
  const prefix: Slide[] = []
  const append: Slide[] = []
  if (slide.kicker && em(slide.kicker) > 68) {
    slide.subtitle = [slide.kicker, slide.subtitle].filter(Boolean).join('\n')
    slide.kicker = undefined
  }
  if (slide.source && em(slide.source) > 120) {
    append.push(
      ...textPages(
        { title: '资料来源', layout: 'bullets', body: slide.source, notes: '', theme: slide.theme },
        theme,
      ),
    )
    slide.source = '来源见后页'
  }
  if (em(slide.title) > 145) {
    const chunks = phrases(slide.title, 86)
    const heading = chunks.shift()!
    slide.title = heading
    slide.subtitle = [...chunks, slide.subtitle].filter(Boolean).join('\n')
  }
  if (slide.subtitle && (em(slide.subtitle) > 98 || slide.subtitle.split('\n').length > 3)) {
    const body = slide.subtitle
    slide.subtitle = undefined
    const context: Slide = {
      title: slide.title,
      layout: 'bullets',
      body,
      notes: '',
      kicker: slide.kicker,
      source: slide.source,
      theme: slide.theme,
    }
    if (slide.layout === 'cover' || slide.layout === 'section') append.unshift(...textPages(context, theme))
    else prefix.push(...textPages(context, theme))
  }
  const main = grid && isData(slide.layout) ? tablePages(slide, theme, grid) : textPages(slide, theme)
  const pages = [...prefix, ...main, ...append]
  if (pages.length > 300) throw tooLong()
  return pages
}

export function assertDeck(deck: Deck) {
  if (!deck.slides.length || deck.slides.length > 300) throw new Error('每份演示应有 1 至 300 页。')
  for (const [i, slide] of deck.slides.entries()) {
    if (!fits(slide, deck.theme, false))
      throw new Error('第 ' + (i + 1) + ' 页仍有内容超出页面，请先拆分文字或数据后再导出。')
  }
}
