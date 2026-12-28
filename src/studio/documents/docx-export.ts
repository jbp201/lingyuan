import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LineRuleType,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TableOfContents,
  TextRun,
  WidthType,
} from 'docx'
import type { Paper } from '../model'
import { compileCitations } from '../research/citations'
import { fit } from '../media'
import { coverOf, layoutOf } from './layout'
import { splitTableRow } from '../sheets/delimited'

type Run = TextRun | ExternalHyperlink
const textFont = { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '宋体' }
const headingFont = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: '黑体' }

function runs(text: string, size: number, bold = false, color = '20202A', font = textFont): Run[] {
  const list: Run[] = []
  const pattern = /(\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g
  for (const piece of text.split(pattern)) {
    if (!piece) continue
    const link = piece.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
    if (link) {
      list.push(
        new ExternalHyperlink({
          link: link[2],
          children: [new TextRun({ text: link[1], style: 'Hyperlink', size })],
        }),
      )
      continue
    }
    const strong = piece.startsWith('**') && piece.endsWith('**')
    const strike = piece.startsWith('~~') && piece.endsWith('~~')
    const code = piece.startsWith('`') && piece.endsWith('`')
    const italics = !strong && piece.startsWith('*') && piece.endsWith('*')
    const offset = strong || strike ? 2 : code || italics ? 1 : 0
    list.push(
      new TextRun({
        text: offset ? piece.slice(offset, -offset) : piece,
        size,
        color,
        bold: bold || strong,
        strike,
        italics,
        font: code ? 'Consolas' : bold ? headingFont : font,
      }),
    )
  }
  return list
}

function wordTable(lines: string[]) {
  const cells = lines.map(splitTableRow)
  const count = Math.max(...cells.map((row) => row.length))
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'DADCE6' }
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: border,
      bottom: border,
      left: border,
      right: border,
      insideHorizontal: border,
      insideVertical: border,
    },
    rows: cells.map(
      (row, y) =>
        new TableRow({
          tableHeader: y === 0,
          children: Array.from(
            { length: count },
            (_, x) =>
              new TableCell({
                width: { size: 100 / count, type: WidthType.PERCENTAGE },
                shading: { fill: y === 0 ? 'ECEEF8' : 'FFFFFF' },
                margins: { top: 90, bottom: 90, left: 100, right: 100 },
                children: (row[x] ?? '')
                  .split('\n')
                  .map((part) => new Paragraph({ children: runs(part, 20, y === 0) })),
              }),
          ),
        }),
    ),
  })
}

function coverParagraphs(title: string, paper: Paper): Paragraph[] {
  const cover = coverOf(title, paper)
  const center = (text: string, size: number, before: number, bold = false) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before, after: 90 },
      children: runs(text, size, bold, '171824'),
    })
  const result: Paragraph[] = []
  if (cover.school) result.push(center(cover.school, 34, 780, true))
  if (cover.category) result.push(center(cover.category, 38, 610))
  result.push(center(cover.title, 44, 1300, true))
  cover.fields.forEach(([label, value], i) =>
    result.push(center(label + '　　' + value, 28, i === 0 ? 1500 : 135)),
  )
  if (cover.date) result.push(center(cover.date, 26, 940))
  return result
}

export async function writeWord(title: string, paper: Paper): Promise<Uint8Array> {
  const compiled = compileCitations(paper.text, paper.references, paper.citationStyle)
  const lines = compiled.body.replace(/\r\n?/g, '\n').split('\n')
  const sections: Array<Paragraph | Table | TableOfContents> = []
  const layout = layoutOf(paper)
  const bodyFont = { ...textFont, eastAsia: layout.font }
  const bodySize = Math.round(layout.points * 2)
  if (layout.contents) {
    sections.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 320 },
        children: runs('目　录', 34, true),
      }),
      new TableOfContents('目录', { hyperlink: true, headingStyleRange: '1-3' }),
      new Paragraph({ children: [new PageBreak()] }),
    )
  }
  const academic = paper.style === 'paper'
  const color = academic ? '131313' : '302C6C'
  const lineHeight = Math.round(240 * paper.lineSpacing)
  let code = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    if (/^```/.test(trimmed)) {
      code = !code
      continue
    }
    if (code) {
      sections.push(
        new Paragraph({
          shading: { fill: 'F1F3F7' },
          indent: { left: 150 },
          children: [new TextRun({ text: line, font: 'Consolas', size: 20 })],
        }),
      )
      continue
    }
    if (!trimmed) continue
    const picture = trimmed.match(/^!\[([^\]]*)\]\((lyfig-[\w-]+)\)$/)
    if (picture) {
      const figure = paper.figures?.[picture[2]]
      if (figure) {
        const size = fit(figure, 535, 620)
        sections.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            keepNext: Boolean(picture[1]),
            spacing: { before: 140, after: 100 },
            children: [new ImageRun({ type: figure.format, data: figure.data, transformation: size })],
          }),
        )
        if (picture[1])
          sections.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 150 },
              children: runs(picture[1], 20, false, '53586A'),
            }),
          )
        continue
      }
    }
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/)
    if (heading) {
      const level = heading[1].length
      const levels = [
        HeadingLevel.TITLE,
        HeadingLevel.HEADING_1,
        HeadingLevel.HEADING_2,
        HeadingLevel.HEADING_3,
      ]
      sections.push(
        new Paragraph({
          heading: levels[Math.min(level - 1, 3)],
          alignment: level === 1 ? AlignmentType.CENTER : AlignmentType.LEFT,
          keepNext: true,
          spacing: { before: level === 1 ? 100 : 270, after: 160, line: 320 },
          children: runs(heading[2], [36, 32, 28, 24][Math.min(level - 1, 3)], true, color),
        }),
      )
      continue
    }
    if (
      trimmed.includes('|') &&
      lines[i + 1]?.includes('|') &&
      splitTableRow(lines[i + 1]).every((part) => /^:?-{3,}:?$/.test(part))
    ) {
      const table = [trimmed]
      i++
      while (lines[i + 1]?.includes('|')) table.push(lines[++i])
      sections.push(wordTable(table))
      continue
    }
    if (trimmed === '---') {
      sections.push(
        new Paragraph({ border: { bottom: { color: 'BBBBCC', style: BorderStyle.SINGLE, size: 6 } } }),
      )
      continue
    }
    if (trimmed === '<!-- page -->') {
      sections.push(new Paragraph({ children: [new PageBreak()] }))
      continue
    }
    const bullet = /^[-*+]\s+/.test(trimmed)
    const quote = /^>\s*/.test(trimmed)
    const numbered = /^\d+[.)、]\s*/.test(trimmed)
    sections.push(
      new Paragraph({
        ...(bullet ? { bullet: { level: 0 } } : {}),
        spacing: { line: lineHeight, lineRule: LineRuleType.AUTO, after: academic ? 70 : 150 },
        alignment: academic && !bullet ? AlignmentType.JUSTIFIED : AlignmentType.LEFT,
        indent: quote
          ? { left: 460 }
          : paper.indent && !bullet && !numbered
            ? { firstLine: bodySize * 20 }
            : undefined,
        widowControl: true,
        children: runs(
          trimmed.replace(/^(?:[-*+]\s+|>\s*)/, ''),
          bodySize,
          false,
          quote ? '595E73' : '181820',
          bodyFont,
        ),
      }),
    )
  }
  if (compiled.references.length) {
    if (!compiled.hasReferenceHeading)
      sections.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          keepNext: true,
          spacing: { before: 350, after: 180 },
          children: runs('参考文献', 32, true, color),
        }),
      )
    for (const text of compiled.references) {
      sections.push(
        new Paragraph({
          indent: { hanging: 440, left: 440 },
          spacing: { line: 300, after: 90 },
          children: [new TextRun({ text, font: textFont, size: 21 })],
        }),
      )
    }
  }
  if (!sections.length) sections.push(new Paragraph({ text: title }))
  const doc = new Document({
    title,
    creator: paper.author || '灵元',
    features: { updateFields: layout.contents },
    styles: { default: { document: { run: { size: bodySize, font: bodyFont, color: '181820' } } } },
    sections: [
      ...(layout.cover
        ? [
            {
              properties: { page: { size: { width: 11906, height: 16838 } } },
              children: coverParagraphs(title, paper),
            },
          ]
        : []),
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            pageNumbers: { start: 1 },
            margin:
              layout.margins === 'compact'
                ? { top: 960, bottom: 960, left: 960, right: 960 }
                : {
                    top: 1417,
                    bottom: 1417,
                    left: layout.margins === 'binding' ? 1701 : 1417,
                    right: 1417,
                  },
          },
        },
        headers:
          academic || paper.author
            ? {
                default: new Header({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: runs(
                        [paper.author, title].filter(Boolean).join('   ·   '),
                        18,
                        false,
                        '777785',
                      ),
                    }),
                  ],
                }),
              }
            : undefined,
        footers: paper.pageNumbers
          ? {
              default: new Footer({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ children: [PageNumber.CURRENT], size: 19, color: '777785' })],
                  }),
                ],
              }),
            }
          : undefined,
        children: sections,
      },
    ],
  })
  return new Uint8Array(await Packer.toArrayBuffer(doc))
}
