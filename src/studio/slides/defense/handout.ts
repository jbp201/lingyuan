import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  TextRun,
} from 'docx'
import type { Output } from './compose'
import { duration, scriptRows, validTiming, type Timing } from './timing'

const ink = '192A43',
  muted = '49617A',
  accent = '185B77'
function lines(text: string, size: number, color = ink, bold = false) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(text))
    throw new Error('讲稿含有无法写入 Word 的字符，请检查材料和手写备注。')
  return text.split(/\r\n?|\n/).map(
    (part, i) =>
      new TextRun({
        text: part,
        break: i ? 1 : undefined,
        bold,
        size,
        color,
        font: { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: bold ? '黑体' : '宋体' },
      }),
  )
}

/** Plain Office text only. Do not forward hidden slide content or cross-document metadata. */
export async function handout(output: Output, plan: Timing) {
  if (!validTiming(output, plan)) throw new Error('请核对各页时间。')
  const rows = scriptRows(output, plan)
  const total = plan.seconds.reduce((sum, v) => sum + v, 0)
  const body: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      keepNext: true,
      children: lines('答辩逐页讲稿', 38, ink, true),
    }),
    new Paragraph({
      keepNext: true,
      children: lines(output.deck.slides[0].title, 26, accent, true),
      spacing: { after: 180 },
    }),
    new Paragraph({
      children: lines(
        `正文与封面 ${output.main} 页　计划 ${duration(total)}　目标 ${duration(output.deck.goalSeconds ?? 0)}`,
        21,
        muted,
      ),
    }),
    new Paragraph({
      children: lines(
        (plan.notes ? '含本人讲稿和选入的原文备注。' : '未附演讲备注。') +
          '时间为计划分秒，按生成时的演示页码核对。' +
          (plan.appendix ? '备查页不计时。' : ''),
        19,
        muted,
      ),
      spacing: { after: 170 },
    }),
  ]
  for (const row of rows) {
    const stamp = row.backup ? '备查' : `${duration(row.from)} – ${duration(row.until)}　${row.seconds} 秒`
    body.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        keepLines: true,
        spacing: { before: 230, after: 90, line: 320 },
        border: { top: { style: BorderStyle.SINGLE, size: 6, color: 'CAD8E5', space: 8 } },
        children: [...lines(`第 ${row.number} 页　`, 22, accent, true), ...lines(row.title, 26, ink, true)],
      }),
      new Paragraph({ keepNext: true, children: lines(stamp, 21, accent, true), spacing: { after: 70 } }),
      new Paragraph({
        children: lines(row.source, 19, muted),
        keepNext: !!row.notes,
        spacing: { after: 110, line: 280 },
      }),
    )
    if (row.notes)
      body.push(
        new Paragraph({
          children: lines(row.notes, 22),
          spacing: { line: 340, after: 150 },
          widowControl: true,
        }),
      )
    else if (!row.backup)
      body.push(
        new Paragraph({
          spacing: { before: 45, after: 90 },
          children: lines('提示　________________________________________________', 19, '7890A5'),
        }),
      )
  }
  const doc = new Document({
    creator: '灵元',
    lastModifiedBy: '灵元',
    title: '答辩逐页讲稿',
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1320, left: 1417, right: 1417, bottom: 1320 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  ...lines('讲稿纸页　', 17, muted),
                  new TextRun({ children: [PageNumber.CURRENT], size: 17, color: muted }),
                ],
              }),
            ],
          }),
        },
        children: body,
      },
    ],
  })
  return new Uint8Array(await Packer.toArrayBuffer(doc))
}
