import type { Paper, PaperLayout, PaperStyle, ThesisHeading, ThesisRules } from '../../studio/model'
import { layoutOf } from '../../studio/documents/layout'
import { currentFormat, withFormat } from '../../studio/documents/thesis/format'
import { newRules, type Format } from '../../studio/documents/thesis/schema'

export const layouts = [
  { id: 'meeting', label: '会议纪要', description: '突出议题和待办，段落不缩进，网格表便于追踪进度。' },
  { id: 'notice', label: '行政通知', description: '仿宋正文、黑色标题和宽松行距，适合内部通知。' },
  { id: 'lesson', label: '课程讲义', description: '微软雅黑正文，标题分层，便于阅读代码、例题和练习。' },
  { id: 'research', label: '研究计划', description: '装订边距、首行缩进、三线表和题名页眉。' },
  { id: 'report', label: '通用报告', description: '宋体正文，段落连排，保留原标题编号。' },
] as const
export type LayoutId = (typeof layouts)[number]['id']
export const labelOf = (id: LayoutId) => layouts.find((l) => l.id === id)!.label

const clues: [LayoutId, RegExp, RegExp][] = [
  [
    'notice',
    /(?:通知|通告|公告|告知书)$/u,
    /(?:行政通知|发布通知|拟写通知|印发通知|各有关单位|特此通知|现将有关事项通知如下)/u,
  ],
  [
    'meeting',
    /(?:纪要|会议记录|议事记录|会谈记录|例会记录|会议备忘录)$/u,
    /(?:会议纪要|会议记录|会议决议|参会人员|与会人员|出席人员|会议议题)/u,
  ],
  [
    'lesson',
    /(?:讲义|教案|教学设计|课程大纲|课堂练习|学习单)$/u,
    /(?:课程讲义|教学设计|教学目标|课堂练习|学习目标|课后作业|授课对象)/u,
  ],
  [
    'research',
    /(?:研究计划书?|研究方案|开题报告|课题申报书|学位论文|研究报告|论文计划书)$/u,
    /(?:研究计划|研究问题|研究假设|研究方法|研究设计|开题报告|技术路线|文献综述|研究目标|研究方案)/u,
  ],
]
export function recommend(title: string, text: string, request = ''): LayoutId {
  const headline = (text.match(/^\s*#\s+([^\n]+)/)?.[1] || '').replace(/\*\*|__|[》」】]/g, '').trim()
  const signals = [
    headline,
    title.trim(),
    request
      .normalize('NFKC')
      .slice(0, 500)
      .replace(/[。！!】」》\s]+$/u, ''),
  ]
  for (const value of signals) {
    const match = clues.find(([, ending]) => ending.test(value))
    if (match) return match[0]
  }
  const explicit = clues.find(([, , pattern]) => pattern.test(signals.join('\n')))
  if (explicit) return explicit[0]
  let score = 0,
    best: LayoutId = 'report'
  const rows = text
    .slice(0, 16000)
    .split('\n')
    .filter((row) => /^(?:#{1,4}\s|\*\*|[^：:]{1,12}[：:])/.test(row))
  for (const [id, , pattern] of clues) {
    const count = rows.filter((row) => pattern.test(row)).length
    if (count > score) {
      score = count
      best = id
    }
  }
  return best
}
type ContentStyle = {
  style: PaperStyle
  font: PaperLayout['font']
  points: number
  lineSpacing: number
  indent: boolean
  headings: [number, number, number]
  after: number
}
const designs: Record<LayoutId, ContentStyle> = {
  meeting: {
    style: 'memo',
    font: '宋体',
    points: 12,
    lineSpacing: 1.4,
    indent: false,
    headings: [15, 13, 12],
    after: 5,
  },
  notice: {
    style: 'report',
    font: '仿宋',
    points: 16,
    lineSpacing: 1.75,
    indent: true,
    headings: [16, 16, 16],
    after: 0,
  },
  lesson: {
    style: 'memo',
    font: '微软雅黑',
    points: 11,
    lineSpacing: 1.5,
    indent: false,
    headings: [16, 13, 11],
    after: 6,
  },
  research: {
    style: 'paper',
    font: '宋体',
    points: 12,
    lineSpacing: 1.5,
    indent: true,
    headings: [16, 14, 12],
    after: 0,
  },
  report: {
    style: 'report',
    font: '宋体',
    points: 12,
    lineSpacing: 1.5,
    indent: true,
    headings: [16, 14, 12],
    after: 4,
  },
}

export function formatFor(paper: Paper): Format {
  const layout = layoutOf(paper)
  return { ...currentFormat(paper), contents: layout.contents }
}

export function presetFormat(paper: Paper, id: LayoutId): Format {
  const { font, points, lineSpacing, indent, headings, after } = designs[id]
  const layout = layoutOf(paper)
  const rules: ThesisRules = newRules()
  const study = id === 'research'
  rules.frontNumbers = study ? 'upperRoman' : 'none'
  rules.header = study || id === 'lesson' ? 'title' : 'none'
  rules.footer = id === 'meeting' || id === 'lesson' ? 'right' : 'center'
  rules.table = study ? 'three' : 'grid'
  rules.bodyAfter = after
  rules.newChapter = false
  rules.omitCoverTitle = true
  rules.captionPoints = id === 'notice' ? 12 : 10.5
  rules.headings = headings.map((size, i): ThesisHeading => ({
    font: id === 'lesson' ? '微软雅黑' : id === 'notice' && i === 1 ? '楷体' : i === 2 ? font : '黑体',
    points: size,
    bold: id !== 'notice' || i === 0,
    align: study && i === 0 ? 'center' : 'left',
    before: i === 0 ? 14 : i === 1 ? 10 : 6,
    after: id === 'notice' ? 2 : i === 0 ? 8 : 5,
  })) as ThesisRules['headings']
  return {
    font,
    points,
    lineSpacing,
    indent,
    rules,
    cover: layout.cover,
    contents: layout.contents,
    margins: study ? 'binding' : id === 'lesson' ? 'compact' : 'normal',
    pageNumbers: paper.pageNumbers,
    citationStyle: paper.citationStyle,
  }
}

/** A new format changes presentation, never the manuscript or its anchors.
 * Non-academic presets use the existing advanced Word rules but keep the
 * correct report/memo category in the document editor. */
export function styled(paper: Paper, format: Format, preset?: LayoutId): Paper {
  const old = paper.layout?.thesis
  const next = withFormat(paper, format, old?.start, old?.end)
  return preset ? { ...next, style: designs[preset].style } : next
}
