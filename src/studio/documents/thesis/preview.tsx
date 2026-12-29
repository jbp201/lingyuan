import { type CSSProperties, type ReactNode } from 'react'
import type { Components } from 'react-markdown'
import type { Paper, PaperLayout, ThesisHeading } from '../../model'
import {
  captionsOf,
  coverTitleLine,
  headerText,
  outlineOf,
  pageBreaksOf,
  planFor,
  stripPrefix,
  type Heading,
  type PlannedHeading,
} from './plan'
import { standardMargins } from './schema'
import './thesis.css'

const numberLabel = {
  upperRoman: 'I、II、III',
  lowerRoman: 'i、ii、iii',
  decimal: '1、2、3',
  none: '不显示页码',
}
export function frontLabel(style: PaperLayout, pageNumbers: boolean) {
  return pageNumbers && style.thesis ? numberLabel[style.thesis.rules.frontNumbers] : '不显示页码'
}
function headingStyles(h: ThesisHeading, western: string): CSSProperties {
  return {
    fontFamily: `"${western}", "${h.font}", serif`,
    fontSize: h.points + 'pt',
    fontWeight: h.bold ? 700 : 400,
    textAlign: h.align,
    margin: `${h.before}pt 0 ${h.after}pt`,
  }
}
function boundary(label: string, header?: string) {
  return (
    <div className="lyth-section-marker">
      <span>{label}</span>
      {header && <strong>{header}</strong>}
    </div>
  )
}

export function makePreview(
  paper: Paper,
  layout: PaperLayout,
  title: string,
  raw: string,
  outline: Heading[],
) {
  if (!layout.thesis) return
  const rules = layout.thesis.rules
  const plan = planFor(outline, layout.thesis)
  // Citation and equation rendering can change line lengths and line breaks. Match the
  // heading sequence in the rendered copy, not volatile offsets in the original.
  const visible = outlineOf(raw)
  const byLine = new Map<number, PlannedHeading>()
  const lines = raw.split('\n')
  const tocRows = plan.headings.filter((item) => item.toc)
  const hidden = coverTitleLine(paper.text, outline, layout.thesis, layout.cover)
  const m = rules.margins ?? standardMargins(layout.margins)
  const inset = (cm: number) => `clamp(12px, ${(cm / 21) * 100}%, ${cm}cm)`
  const bodyStyle: CSSProperties = {
    lineHeight: rules.fixedLine ? rules.fixedLine + 'pt' : paper.lineSpacing,
    fontSize: layout.points + 'pt',
    fontFamily: `"${rules.western}", "${layout.font}", serif`,
    padding: [m.top, m.right, m.bottom, m.left].map(inset).join(' '),
  }
  let error = plan.error
  for (const [i, item] of plan.headings.entries()) {
    const row = visible[i]
    if (!row || row.level !== item.level) {
      error ||= '预览中的标题层级与源文不一致，请核对代码块和公式。'
      continue
    }
    byLine.set(row.line, item)
    if (hidden === item.line) lines[row.line - 1] = ''
    if (item.label) {
      const look = lines[row.line - 1]
      lines[row.line - 1] =
        look.slice(0, look.indexOf(row.title)) + item.label + '　' + stripPrefix(row.title, item.removed)
    }
  }
  const captions = captionsOf(raw, { ...plan, byLine }, rules, paper.figures)
  const breaks = pageBreaksOf(raw)
  for (const line of breaks) {
    let index = line
    while (index < lines.length && !lines[index].trim()) index++
    const next = byLine.get(index + 1)
    lines[line - 1] = next?.line === plan.start || next?.breakBefore ? '' : '***'
  }
  for (const item of captions.values())
    if (item.type === 'table') lines[item.line - 1] = item.prefix + item.text
  const boundaryLine =
    visible[plan.headings.findIndex((row) => row.line === plan.start)]?.line ?? plan.start
  const showFront =
    plan.start > 1 &&
    !!lines
      .slice(0, boundaryLine - 1)
      .join('\n')
      .trim()
  const inlineToc = layout.contents && rules.contentsAt === 'after' && showFront && !error
  const mainLabel = `正文 · ${paper.pageNumbers ? '从 ' + rules.mainStart + ' 起' : '不显示页码'}`
  const first = plan.headings.find((h) => !h.front && h.level === 2)
  const header = (chapter?: string) => headerText(rules.header, title, paper.author, chapter)
  const heading = (depth: 1 | 2 | 3, children: ReactNode) =>
    depth === 1 ? (
      <h2 style={headingStyles(rules.headings[0], rules.western)}>{children}</h2>
    ) : depth === 2 ? (
      <h3 style={headingStyles(rules.headings[1], rules.western)}>{children}</h3>
    ) : (
      <h4 style={headingStyles(rules.headings[2], rules.western)}>{children}</h4>
    )
  function render(toc: ReactNode): Components {
    if (error) return {}
    return {
      hr: ({ node }) => (breaks.has(node?.position?.start.line ?? 0) ? boundary('手动分页') : <hr />),
      h2: ({ node, children, id, className }) => {
        const row = byLine.get(node?.position?.start.line ?? 0)
        if (className === 'sr-only' || id === 'footnote-label')
          return (
            <h2 id={id} className={className}>
              {children}
            </h2>
          )
        const start = showFront && row?.line === plan.start
        const chapterBreak = row?.breakBefore || (!row && children === '参考文献' && rules.newChapter)
        return (
          <>
            {start && inlineToc && toc}
            {start
              ? boundary(mainLabel, header(row?.display))
              : chapterBreak
                ? boundary('新章另起页', header(row?.display ?? '参考文献'))
                : null}
            {heading(1, children)}
          </>
        )
      },
      h3: ({ children }) => heading(2, children),
      h4: ({ children }) => heading(3, children),
      p: ({ node, children }) => {
        const item = captions.get(node?.position?.start.line ?? 0)
        return item?.type === 'table' ? (
          <p className="lyth-caption" style={{ fontSize: rules.captionPoints + 'pt' }}>
            {children}
          </p>
        ) : (
          <p style={{ marginBlockStart: rules.bodyBefore + 'pt', marginBlockEnd: rules.bodyAfter + 'pt' }}>
            {children}
          </p>
        )
      },
      table: ({ children }) => (
        <div className="lyth-table-zone">
          <table style={{ fontSize: rules.captionPoints + 'pt' }}>{children}</table>
        </div>
      ),
    }
  }
  const opening = showFront
    ? boundary('前置页 · ' + frontLabel(layout, paper.pageNumbers))
    : boundary(mainLabel, header(first?.display))
  return {
    bodyStyle,
    content: error ? raw : lines.join('\n'),
    tocRows,
    inlineToc,
    render,
    opening,
    captions,
    error,
    rules,
  }
}
