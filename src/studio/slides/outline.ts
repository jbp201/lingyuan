import { gridText, pageData, readGrid } from './data'
import { withoutFence, type Deck, type Slide, type SlideLayout, type SlideTheme } from '../model'

export const themes: Record<
  SlideTheme,
  { label: string; base: string; ink: string; brand: string; soft: string; accent: string }
> = {
  campus: {
    label: '学院蓝',
    base: '#FBFAF6',
    ink: '#182A41',
    brand: '#173F63',
    soft: '#E3EBEF',
    accent: '#B74A32',
  },
  business: {
    label: '深墨绿',
    base: '#F7F9F6',
    ink: '#132E2B',
    brand: '#005B4B',
    soft: '#DDECE4',
    accent: '#B3DB4B',
  },
  iris: {
    label: '风信子',
    base: '#FCFBFF',
    ink: '#22203D',
    brand: '#5644CB',
    soft: '#E8E5FF',
    accent: '#E29334',
  },
  ocean: {
    label: '群青',
    base: '#F9FCFF',
    ink: '#142A49',
    brand: '#1657B8',
    soft: '#DCEAFF',
    accent: '#27A8BA',
  },
  forest: {
    label: '杉林',
    base: '#FAFCF6',
    ink: '#17332B',
    brand: '#216A52',
    soft: '#DFEEDC',
    accent: '#D6A142',
  },
  night: {
    label: '夜幕',
    base: '#161E35',
    ink: '#EEF3FF',
    brand: '#ABBCFE',
    soft: '#273552',
    accent: '#56D7CA',
  },
}

export const layouts: Record<SlideLayout, string> = {
  cover: '封面',
  bullets: '要点',
  compare: '双栏对照',
  quote: '引语',
  steps: '流程步骤',
  metrics: '关键指标',
  bars: '条形图',
  columns: '柱状图',
  line: '折线图',
  table: '数据表',
  image: '图文',
  equation: '公式与说明',
  section: '章节页',
  closing: '结论与展望',
}
export const emptySlide = (): Slide => ({ title: '', body: '', layout: 'bullets', notes: '' })
export const plainLine = (line: string) =>
  line
    .trim()
    .replace(/^[#>\s]+|^(?:[-*+•]\s+|\d+[.)、](?!\d)\s*)/, '')
    .replace(/\*\*([^*]+)\*\*|`([^`]+)`/g, (_raw, strong, code) => strong || code)
export const bodyLines = (body: string) => body.split('\n').map(plainLine).filter(Boolean)

export function barSeries(text: string) {
  const values = bodyLines(text).flatMap((line) => {
    const match = line.match(/^(.+?)[\s:：,，|]\s*([+-]?\d+(?:\.\d+)?)\s*(%?)$/)
    return match ? [{ name: match[1].trim(), value: Number(match[2]), unit: match[3] }] : []
  })
  const max = Math.max(1, ...values.map((item) => Math.abs(item.value)))
  return values.map((item) => ({ ...item, ratio: Math.abs(item.value) / max }))
}

export function deckFromText(value: string): Deck {
  const clean = withoutFence(value).trim().replace(/\r\n?/g, '\n')
  const sections = /^---\s*$/m.test(clean) ? clean.split(/^---[ \t]*$/m) : clean.split(/(?=^#{1,2}\s+\S)/m)
  const slides: Slide[] = []
  for (const part of sections) {
    if (!part.trim()) continue
    const lines = part.trim().split(/\n/)
    const title = plainLine(lines.shift() ?? '')
    const noteAt = lines.findIndex((line) =>
      /^\s*(?:>\s*)?(讲稿|备注|讲者备注|演讲者备注|演讲备注|notes?)[：:]/i.test(line),
    )
    const notes =
      noteAt < 0
        ? ''
        : lines
            .splice(noteAt)
            .join('\n')
            .replace(/^\s*(?:>\s*)?(讲稿|备注|讲者备注|演讲者备注|演讲备注|notes?)[：:]\s*/i, '')
    const meta: { kicker?: string; source?: string } = {}
    const visible = lines.filter((line) => {
      const directive = line.match(/^\s*>\s*(章节|来源)[：:]\s*(.*)$/)
      if (!directive) return !!line.trim()
      if (directive[1] === '来源') meta.source = directive[2]
      else meta.kicker = directive[2]
      return false
    })
    if (
      visible.length >= 2 &&
      (visible.every((line) => line.includes('\t')) ||
        (visible.every((line) => line.includes('|')) && /\|\s*:?-{3,}/.test(visible[1])))
    ) {
      try {
        const table = readGrid(visible.join('\n'))
        pageData(table, 'table').forEach((grid, i) =>
          slides.push({
            ...meta,
            title: i ? title + '（续 ' + (i + 1) + '）' : title,
            layout: 'table',
            notes: i ? '' : notes,
            body: gridText(grid),
          }),
        )
        continue
      } catch {
        /* Keep malformed tables editable as ordinary text. */
      }
    }
    const full = visible.join('\n')
    if (/^\$\$[\s\S]+\$\$$/.test(full)) {
      slides.push({ ...meta, title, notes, body: full.replace(/\s*\n\s*/g, ' '), layout: 'equation' })
      continue
    }
    const body = visible.map(plainLine).filter(Boolean)
    if (slides.length === 0 && body.length <= 2) {
      slides.push({ ...meta, title, body: body.join('\n'), notes, layout: 'cover' })
      continue
    }
    // Long outlines get real continuation slides instead of losing the trailing paragraphs.
    const chunks: string[][] = [[]]
    for (const line of body) {
      const last = chunks[chunks.length - 1]
      if (last.length >= 5 || (last.length && last.join('').length + line.length > 330)) chunks.push([line])
      else last.push(line)
    }
    chunks.forEach((chunk, page) => {
      const text = chunk.join('\n')
      const chart = chunk.length > 1 && barSeries(text).length === chunk.length
      slides.push({
        ...meta,
        title: page ? title + '（续）' : title,
        body: text,
        notes: page === 0 ? notes : '',
        layout: chart ? 'bars' : 'bullets',
      })
    })
  }
  if (!slides.length) slides.push({ ...emptySlide(), layout: 'cover' })
  if (slides.length > 300) throw new Error('演示页数过多，请先拆分为不超过 300 页的演示。')
  return { kind: 'slides', active: 0, theme: 'iris', slides }
}

export function outlineText(deck: Deck): string {
  return deck.slides
    .map((slide, index) =>
      [
        (index === 0 ? '# ' : '## ') + slide.title,
        slide.kicker && '> 章节：' + slide.kicker,
        slide.body,
        slide.source && '> 来源：' + slide.source,
        slide.notes && '> 讲稿：' + slide.notes,
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
    .join('\n\n---\n\n')
}
