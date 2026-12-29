import {
  AlignmentType,
  Footer,
  Header,
  HeadingLevel,
  LevelFormat,
  LevelSuffix,
  LineRuleType,
  NumberFormat,
  PageBreak,
  PageNumber,
  Paragraph,
  SectionType,
  SimpleField,
  TableOfContents,
  TextRun,
  type Table,
  type ISectionOptions,
  type ILevelsOptions,
} from 'docx'
import type { Paper, ThesisHeading, ThesisLayout } from '../../model'
import type { Renderer } from '../word-runs'
import { coverOf, layoutOf } from '../layout'
import {
  outlineOf,
  planFor,
  captionsOf,
  coverTitleLine,
  headerText,
  stripPrefix,
  type Caption,
  type Plan,
} from './plan'
import { standardMargins, validThesis } from './schema'

export type WordBlock = Paragraph | Table | TableOfContents
type Part = { name: string; blocks: WordBlock[] }
const numbered = 'ly-thesis-chapters'
const levels = [
  HeadingLevel.TITLE,
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
]
const cm = (n: number) => Math.round((n * 1440) / 2.54)
const pt = (v: number) => Math.round(v * 20)
const align = (a: 'center' | 'left' | 'right') =>
  a === 'left' ? AlignmentType.LEFT : a === 'right' ? AlignmentType.RIGHT : AlignmentType.CENTER
const headingSpacing = (h: ThesisHeading) => ({
  before: pt(h.before),
  after: pt(h.after),
  line: 320,
  lineRule: LineRuleType.AUTO,
})
const font = (eastAsia: string, western: string) => ({ eastAsia, ascii: western, hAnsi: western })

/** All sections are native Word sections. Chapter sections continue the decimal
 * sequence. Only the first main-text section specifies an explicit page start. */
export class ThesisWord {
  readonly plan: Plan
  readonly captions: Map<number, Caption>
  readonly rules: ThesisLayout['rules']
  readonly bodyFont: ReturnType<typeof font>
  readonly hiddenTitle?: number
  private readonly front: WordBlock[] = []
  private readonly parts: Part[] = [{ name: '', blocks: [] }]
  private readonly title: string
  private boundaries = new Set<number>()
  constructor(
    private paper: Paper,
    title: string,
    layout: ThesisLayout,
    private runs: Renderer,
  ) {
    if (!validThesis(layout)) throw new Error('论文排版设置不完整，请重新打开论文排版。')
    this.rules = layout.rules
    this.plan = planFor(outlineOf(paper.text), layout)
    this.hiddenTitle = coverTitleLine(paper.text, this.plan.headings, layout, layoutOf(paper).cover)
    if (this.plan.error) throw new Error(this.plan.error)
    this.captions = captionsOf(paper.text, this.plan, this.rules, paper.figures)
    this.bodyFont = font(layoutOf(paper).font, this.rules.western)
    this.title = coverOf(title, paper, this.plan.headings).title
    if (layout.start) this.boundaries.add(this.plan.start)
    if (layout.end) this.boundaries.add(this.plan.end)
  }
  get numbering() {
    if (this.rules.numbering === 'keep') return
    const levels: ILevelsOptions[] = this.rules.headings.map((heading, index) => ({
      level: index,
      start: 1,
      format: LevelFormat.DECIMAL,
      suffix: LevelSuffix.SPACE,
      text:
        index === 0 && this.rules.numbering === 'chapter' ? '第%1章' : ['%1', '%1.%2', '%1.%2.%3'][index],
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 0, hanging: 0 } }, run: this.headRun(heading) },
    }))
    return { config: [{ reference: numbered, levels }] }
  }
  private headRun(h: ThesisHeading) {
    return { font: font(h.font, this.rules.western), size: h.points * 2, bold: h.bold, color: '131313' }
  }
  get styles() {
    const definitions = this.rules.headings.map((h, index) => ({
      run: this.headRun(h),
      next: 'ThesisText',
      paragraph: {
        alignment: align(h.align),
        spacing: headingSpacing(h),
        keepNext: true,
        keepLines: true,
        outlineLevel: index,
      },
    }))
    return { heading1: definitions[0], heading2: definitions[1], heading3: definitions[2] }
  }
  get bodySpacing() {
    const rules = this.rules
    return {
      line: rules.fixedLine ? pt(rules.fixedLine) : Math.round(this.paper.lineSpacing * 240),
      lineRule: rules.fixedLine ? LineRuleType.EXACT : LineRuleType.AUTO,
      before: pt(rules.bodyBefore),
      after: pt(rules.bodyAfter),
    }
  }
  get paragraphStyles() {
    return [
      {
        id: 'ThesisText',
        name: this.paper.style === 'paper' ? '论文正文' : '文稿正文',
        basedOn: 'Normal',
        next: 'ThesisText',
        quickFormat: true,
        run: { font: this.bodyFont, size: Math.round(layoutOf(this.paper).points * 2), color: '181820' },
        paragraph: {
          alignment: AlignmentType.JUSTIFIED,
          spacing: this.bodySpacing,
          indent: this.paper.indent ? { firstLineChars: 200 } : undefined,
          widowControl: true,
        },
      },
      {
        id: 'Caption',
        name: 'caption',
        basedOn: 'Normal',
        next: 'ThesisText',
        quickFormat: true,
        run: { font: this.bodyFont, size: this.rules.captionPoints * 2, color: '181820' },
        paragraph: { alignment: AlignmentType.CENTER, keepLines: true },
      },
    ]
  }
  private chapter(name: string, split: boolean) {
    if (split && this.parts.at(-1)!.blocks.length) this.parts.push({ name, blocks: [] })
    else if (!this.parts.at(-1)!.name) this.parts.at(-1)!.name = name
  }
  target(line: number, level?: number) {
    const heading = this.plan.byLine.get(line)
    if (this.boundaries.has(line) && level !== 2)
      throw new Error('正文位置与排版后的标题不一致，请重新选择章节。')
    if (heading && level === 2 && !heading.front) this.chapter(heading.display, heading.breakBefore)
    return line < this.plan.start ? this.front : this.parts.at(-1)!.blocks
  }
  heading(text: string, level: number, line: number) {
    const item = this.plan.byLine.get(line)
    if ((this.boundaries.has(line) || item) && item?.level !== level)
      throw new Error('标题与正文位置不一致，请检查标题和换行后重试。')
    this.boundaries.delete(line)
    const style = level === 1 ? undefined : this.rules.headings[Math.min(2, level - 2)]
    const keepTitle = item?.front && !this.rules.includeFront && level !== 1
    const title = stripPrefix(text, item?.removed ?? '')
    const type = font(style?.font ?? '黑体', this.rules.western)
    return new Paragraph({
      heading: keepTitle ? undefined : levels[level - 1],
      outlineLevel: keepTitle || level === 1 ? undefined : level - 2,
      numbering: item?.label ? { reference: numbered, level: level - 2 } : undefined,
      keepNext: true,
      keepLines: true,
      alignment: align(style?.align ?? 'center'),
      spacing: style ? headingSpacing(style) : { before: 100, after: 160, line: 320 },
      children: this.runs(title, (style?.points ?? 18) * 2, style?.bold ?? true, '131313', type),
    })
  }
  references() {
    this.chapter('参考文献', this.rules.newChapter)
    const last = this.parts.at(-1)!.blocks
    last.push(this.heading('参考文献', 2, 0))
    return last
  }
  caption(caption: Caption, text: string) {
    const size = this.rules.captionPoints * 2
    const name = caption.type === 'table' ? 'Table' : 'Figure'
    const children = this.runs(
      stripPrefix(text.trim(), caption.removed),
      size,
      false,
      '181820',
      this.bodyFont,
    )
    if (caption.serial) {
      // No user text enters an instruction. Each chapter restarts its own sequence.
      const instruction =
        'SEQ ' + name + ' \\* ARABIC' + (caption.chapter && caption.serial === 1 ? ' \\r 1' : '')
      children.unshift(
        ...this.runs(
          (caption.type === 'table' ? '表 ' : '图 ') + (caption.chapter ? caption.chapter + '-' : ''),
          size,
          false,
          '181820',
          this.bodyFont,
        ),
        new SimpleField(instruction, { text: String(caption.serial), font: this.bodyFont, size }),
        ...this.runs('　', size, false, '181820', this.bodyFont),
      )
    }
    return new Paragraph({
      style: 'Caption',
      children,
      alignment: AlignmentType.CENTER,
      keepLines: true,
      keepNext: caption.type === 'table',
      spacing: { before: 120, after: 120, line: 280, lineRule: LineRuleType.AUTO },
    })
  }
  private header(name: string) {
    const value = headerText(this.rules.header, this.title, this.paper.author, name)
    return value
      ? {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: value, font: this.bodyFont, size: 18, color: '555555' })],
              }),
            ],
          }),
        }
      : undefined
  }
  private footer() {
    return {
      default: new Footer({
        children: [
          new Paragraph({
            alignment: align(this.rules.footer),
            children: [
              new TextRun({
                children: [PageNumber.CURRENT],
                font: this.bodyFont,
                size: 20,
                color: '333333',
              }),
            ],
          }),
        ],
      }),
    }
  }
  build(cover: Paragraph[]): ISectionOptions[] {
    if (this.boundaries.size) throw new Error('未找到选定的分节标题，请检查标题是否被代码或公式包围。')
    const { rules, paper } = this
    const layout = layoutOf(paper)
    const m = rules.margins ?? standardMargins(layout.margins)
    const page = {
      size: { width: 11906, height: 16838 },
      margin: {
        left: cm(m.left),
        right: cm(m.right),
        top: cm(m.top),
        bottom: cm(m.bottom),
        header: cm(m.header),
        footer: cm(m.footer),
      },
    }
    const sections: ISectionOptions[] = []
    if (cover.length) sections.push({ properties: { page, type: SectionType.NEXT_PAGE }, children: cover })
    const prefix = [...this.front]
    if (layout.contents) {
      const after = !!prefix.length && rules.contentsAt === 'after'
      const title = new Paragraph({
        alignment: AlignmentType.CENTER,
        pageBreakBefore: after,
        spacing: { after: 320 },
        children: this.runs('目　录', 34, true),
      })
      const toc = new TableOfContents('目录', { hyperlink: true, headingStyleRange: '1-' + rules.depth })
      if (after) prefix.push(title, toc)
      else
        prefix.unshift(
          title,
          toc,
          ...(prefix.length ? [new Paragraph({ children: [new PageBreak()] })] : []),
        )
    }
    if (prefix.length) {
      sections.push({
        properties: {
          type: SectionType.NEXT_PAGE,
          page: {
            ...page,
            pageNumbers: {
              start: 1,
              formatType: rules.frontNumbers === 'none' ? NumberFormat.DECIMAL : rules.frontNumbers,
            },
          },
        },
        footers: paper.pageNumbers && rules.frontNumbers !== 'none' ? this.footer() : undefined,
        children: prefix,
      })
    }
    for (const [i, part] of this.parts.entries()) {
      if (!part.blocks.length) part.blocks.push(new Paragraph({ text: this.title }))
      sections.push({
        properties: {
          type: SectionType.NEXT_PAGE,
          page: {
            ...page,
            pageNumbers: { formatType: NumberFormat.DECIMAL, start: i === 0 ? rules.mainStart : undefined },
          },
        },
        headers: this.header(part.name),
        footers: paper.pageNumbers ? this.footer() : undefined,
        children: part.blocks,
      })
    }
    return sections
  }
}
