import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  LineRuleType,
  Packer,
  PageNumber,
  Paragraph,
  TextRun,
} from 'docx'
import { ensureOfficeText, evidenceOf, labelOf, type Composition } from './writing'

const ink = '172139',
  accent = '354F92',
  note = '10675E',
  muted = '555F77'
function lines(text: string, color = ink, size = 22, bold = false) {
  ensureOfficeText(text)
  return text.split(/\r?\n/).map(
    (line, i) =>
      new TextRun({
        text: line,
        break: i ? 1 : undefined,
        color,
        bold,
        size,
        font: { ascii: 'Cambria', hAnsi: 'Cambria', eastAsia: bold ? '黑体' : '宋体' },
      }),
  )
}
const spacing = { line: 340, lineRule: LineRuleType.AUTO, after: 105 }

/** Use plain runs for literal quotations, so Markdown in source code, citations and URLs
 * does not become links, fields or a different mathematical expression in the Word file. */
export async function writeNotes(data: Composition, evidence = false) {
  if (!data.writable && !evidence) throw new Error('还没有可写入的原句或个人观点。')
  const body: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: lines(data.title, ink, 38, true),
      spacing,
      keepNext: true,
    }),
    new Paragraph({
      children: lines(
        `核对原句 ${data.verified} 条　附正式引文 ${data.cited} 条　PDF 页序从文件首页起算。`,
        muted,
        19,
      ),
      spacing,
    }),
  ]
  if (evidence)
    body.push(
      new Paragraph({
        children: lines(
          '出处核对等级只说明材料的来源与位置，不评价研究质量。待核对的摘录不附原句，识别文字须对照扫描页。',
          muted,
          19,
        ),
        spacing,
      }),
    )
  for (const group of data.sections) {
    const entries = evidence ? group.rows : group.rows.filter((r) => r.text || r.opinion)
    if (!entries.length && !group.thought) continue
    body.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: lines(group.title, accent, 30, true),
        spacing: { before: 320, after: 140 },
        keepNext: true,
      }),
    )
    if (group.thought)
      body.push(
        new Paragraph({
          children: [...lines('我的归纳　', note, 22, true), ...lines(group.thought)],
          spacing,
        }),
      )
    for (const row of entries) {
      body.push(
        new Paragraph({
          children: lines(labelOf(row), muted, 19, true),
          keepNext: true,
          spacing: { ...spacing, before: 180 },
        }),
      )
      if (evidence)
        body.push(
          new Paragraph({
            children: lines(
              evidenceOf(row) + '　' + row.state.quoteStatus + ' · ' + row.state.recordStatus,
              accent,
              19,
            ),
            keepNext: !!(row.text || row.opinion),
            spacing,
          }),
        )
      if (row.text) {
        body.push(
          new Paragraph({
            border: { left: { style: BorderStyle.SINGLE, size: 14, color: '7892CC', space: 8 } },
            indent: { left: 320 },
            children: lines(row.text),
            spacing,
            widowControl: true,
          }),
        )
        body.push(
          new Paragraph({
            children: lines(
              row.citation ? '原句出处　' + row.citation : '本机材料 · 原页已核对，未生成正式引文。',
              accent,
              19,
            ),
            indent: { left: 320 },
            spacing,
          }),
        )
      }
      if (row.opinion)
        body.push(
          new Paragraph({
            children: [...lines('我的观点　', note, 22, true), ...lines(row.opinion)],
            spacing,
            widowControl: true,
          }),
        )
    }
  }
  if (data.bibliography.length) {
    body.push(
      new Paragraph({
        children: lines('参考文献', accent, 30, true),
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 320, after: 140 },
        keepNext: true,
      }),
    )
    for (const text of data.bibliography)
      body.push(
        new Paragraph({ children: lines(text, ink, 21), indent: { left: 420, hanging: 420 }, spacing }),
      )
  }
  const output = new Document({
    title: data.title,
    creator: '灵元',
    lastModifiedBy: '灵元',
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1270, bottom: 1270, left: 1417, right: 1417 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT], color: muted, size: 18 })],
              }),
            ],
          }),
        },
        children: body,
      },
    ],
  })
  return new Uint8Array(await Packer.toArrayBuffer(output))
}
