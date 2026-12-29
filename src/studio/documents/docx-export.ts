import {
  AlignmentType,
  BorderStyle,
  Document,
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

import { prepareRuns, textFont, type Renderer } from './word-runs'
import { WordLists } from './word-lists'
import { ThesisWord, type WordBlock } from './thesis/word'
import { closesFence, continuesTable, fenceAt, pictureLine, tableAt, tableCaption } from './thesis/plan'

function wordTable(lines: string[], runs: Renderer, thesis?: ThesisWord, delimiter = '') {
  const cells = lines.map(splitTableRow)
  const count = Math.max(...cells.map((row) => row.length))
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'DADCE6' }
  const academic = thesis?.rules.table === 'three'
  const outer = { style: BorderStyle.SINGLE, size: 12, color: '131313' }
  const middle = { style: BorderStyle.SINGLE, size: 6, color: '131313' }
  const none = { style: BorderStyle.NIL, size: 0, color: '000000' }
  const alignment = splitTableRow(delimiter).map((spec) =>
    spec.endsWith(':')
      ? spec.startsWith(':')
        ? AlignmentType.CENTER
        : AlignmentType.RIGHT
      : AlignmentType.LEFT,
  )
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: academic
      ? {
          top: outer,
          bottom: outer,
          left: none,
          right: none,
          insideHorizontal: none,
          insideVertical: none,
        }
      : {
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
          cantSplit: academic && y === 0 ? true : undefined,
          children: Array.from(
            { length: count },
            (_, x) =>
              new TableCell({
                width: { size: 100 / count, type: WidthType.PERCENTAGE },
                shading: academic ? undefined : { fill: y === 0 ? 'ECEEF8' : 'FFFFFF' },
                borders: academic && y === 0 ? { bottom: middle } : undefined,
                margins: { top: 90, bottom: 90, left: 100, right: 100 },
                children: (row[x] ?? '').split('\n').map(
                  (part) =>
                    new Paragraph({
                      alignment: thesis ? alignment[x] : undefined,
                      children: thesis
                        ? runs(part, thesis.rules.captionPoints * 2, y === 0, '131313', thesis.bodyFont)
                        : runs(part, 20, y === 0),
                    }),
                ),
              }),
          ),
        }),
    ),
  })
}

function coverParagraphs(title: string, paper: Paper, runs: Renderer): Paragraph[] {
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

export async function prepareWord(title: string, paper: Paper, withComments = false) {
  const compiled = compileCitations(paper.text, paper.references, paper.citationStyle)
  const prepared = await prepareRuns(compiled.body)
  const { runs, footnotes, warnings, converted } = prepared
  const lines = prepared.text.split('\n')
  const keepLabels =
    withComments && !!paper.review?.threads.some((t) => /^\s*\d+[.)、]\s/u.test(t.anchor.quote))
  const lists = new WordLists(lines, keepLabels)
  const standard: WordBlock[] = []
  let sections = standard
  const layout = layoutOf(paper)
  const thesis = layout.thesis ? new ThesisWord(paper, title, layout.thesis, runs) : undefined
  const bodyFont = thesis?.bodyFont ?? { ...textFont, eastAsia: layout.font }
  const bodySize = Math.round(layout.points * 2)
  if (layout.contents && !thesis) {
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
  let code = ''
  let tableCount = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    const fence = fenceAt(line)
    if ((!code && fence) || (code && closesFence(line, code))) {
      code = code ? '' : fence
      continue
    }
    const n = prepared.sourceLines[i] ?? i + 1
    const heading = code ? undefined : trimmed.match(/^(#{1,6})\s+(.+)$/)
    if (thesis) sections = thesis.target(n, heading?.[1].length)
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
    if (prepared.display(trimmed)) {
      sections.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 110, after: 130, line: 300, lineRule: LineRuleType.AUTO },
          keepLines: true,
          children: runs(trimmed, bodySize, false, '181820', bodyFont),
        }),
      )
      continue
    }
    const caption = thesis?.captions.get(n)
    const attached = tableCaption(trimmed)
    if (thesis && caption?.type === 'table' && attached) {
      sections.push(thesis.caption(caption, attached))
      continue
    }
    const picture = pictureLine(trimmed)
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
        if (thesis && caption?.type === 'figure') sections.push(thesis.caption(caption, picture[1]))
        else if (picture[1])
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
    if (heading) {
      const level = heading[1].length
      if (thesis) {
        if (n === thesis.hiddenTitle) continue
        sections.push(thesis.heading(heading[2], level, n))
        continue
      }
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
    if (tableAt(trimmed, lines[i + 1])) {
      const table = [trimmed]
      const delimiter = lines[i + 1]
      i++
      while (continuesTable(lines[i + 1])) table.push(lines[++i])
      sections.push(wordTable(table, runs, thesis, delimiter))
      tableCount++
      continue
    }
    if (trimmed === '---') {
      sections.push(
        new Paragraph({ border: { bottom: { color: 'BBBBCC', style: BorderStyle.SINGLE, size: 6 } } }),
      )
      continue
    }
    if (trimmed === '<!-- page -->') {
      if (thesis) {
        let next = i + 1
        while (next < lines.length && !lines[next].trim()) next++
        const nextLine = prepared.sourceLines[next]
        if (nextLine === thesis.plan.start || thesis.plan.byLine.get(nextLine)?.breakBefore) continue
      }
      sections.push(new Paragraph({ children: [new PageBreak()] }))
      continue
    }
    const item = lists.take(i)
    const bullet = !!item?.bullet
    const quote = /^>\s*/.test(trimmed)
    const numbered = /^\d+[.)、]\s*/.test(trimmed)
    sections.push(
      new Paragraph({
        bullet: item?.bullet,
        numbering: item?.numbering,
        style: thesis && !bullet && !quote && !numbered ? 'ThesisText' : undefined,
        spacing: thesis?.bodySpacing ?? {
          line: lineHeight,
          lineRule: LineRuleType.AUTO,
          after: academic ? 70 : 150,
        },
        alignment: academic && !item ? AlignmentType.JUSTIFIED : AlignmentType.LEFT,
        indent: quote
          ? { left: 460 }
          : paper.indent && !bullet && !numbered
            ? { firstLine: bodySize * 20, ...(thesis ? { firstLineChars: 200 } : {}) }
            : undefined,
        widowControl: true,
        children: runs(
          item?.text ?? trimmed.replace(/^>\s*/, ''),
          bodySize,
          false,
          quote ? '595E73' : '181820',
          bodyFont,
        ),
      }),
    )
  }
  if (compiled.references.length) {
    if (thesis && !compiled.hasReferenceHeading) sections = thesis.references()
    else if (!compiled.hasReferenceHeading)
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
          children: [new TextRun({ text, font: thesis?.bodyFont ?? textFont, size: 21 })],
        }),
      )
    }
  }
  if (!thesis && !sections.length) sections.push(new Paragraph({ text: title }))
  const review =
    withComments && paper.review?.threads.length ? await import('./review/word-comments') : undefined
  const comments = review?.wordNotes(paper)
  const planned = thesis?.build(layout.cover ? coverParagraphs(title, paper, runs) : [])
  const doc = new Document({
    comments,
    title,
    creator: paper.author || '灵元',
    lastModifiedBy: '灵元',
    footnotes,
    features: {
      updateFields: layout.contents || !!(thesis?.captions.size && thesis.rules.captions !== 'keep'),
    },
    numbering: lists.numbering(thesis?.numbering),
    styles: {
      default: {
        document: { run: { size: bodySize, font: bodyFont, color: '181820' } },
        ...thesis?.styles,
      },
      paragraphStyles: thesis?.paragraphStyles,
    },
    sections: planned ?? [
      ...(layout.cover
        ? [
            {
              properties: { page: { size: { width: 11906, height: 16838 } } },
              children: coverParagraphs(title, paper, runs),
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
  const clean = new Uint8Array(await Packer.toArrayBuffer(doc))
  const bytes = review ? review.attachWordComments(clean, paper, warnings) : clean
  return {
    bytes,
    warnings,
    converted,
    footnoteCount: Object.keys(footnotes).length,
    comments: comments?.children.length || 0,
    plan:
      planned && thesis
        ? {
            sections: planned.length,
            depth: layout.contents ? thesis.rules.depth : 0,
            captions: thesis.captions.size,
            tables: tableCount,
            three: thesis.rules.table === 'three',
          }
        : undefined,
  }
}

/** General exports stay clean, including deliveries and previews. */
export async function writeWord(title: string, paper: Paper): Promise<Uint8Array> {
  return (await prepareWord(title, paper)).bytes
}
