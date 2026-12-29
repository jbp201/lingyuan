import {
  Document,
  AlignmentType,
  Paragraph,
  TextRun,
  Packer,
  Tab,
  Header,
  Footer,
  PageNumber,
  BorderStyle,
} from 'docx'
import type { Document as Extract } from './record'
const ink = '202637',
  muted = '55677B'
const font = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: '宋体' }
const sans = { ...font, eastAsia: '黑体' }
const span = (text: string, size = 22, color = ink, bold = false) =>
  new TextRun({
    children: text.split('\t').flatMap((v, i) => (i ? [new Tab(), v] : [v])),
    size,
    color,
    bold,
    font: bold ? sans : font,
  })
export async function render(input: Extract) {
  const nodes: Paragraph[] = [
    new Paragraph({
      children: [span(input.title, 38, ink, true)],
      spacing: { before: 100, after: 360 },
      keepNext: true,
    }),
  ]
  let count = 0
  for (const item of input.sections) {
    const accent = item.role === 'user' ? '5149B7' : '0D7169'
    nodes.push(
      new Paragraph({
        children: [
          span(String(item.order).padStart(2, '0') + '　' + item.heading, 25, accent, true),
          ...(item.note ? [span('　' + item.note, 18, muted)] : []),
        ],
        border: { bottom: { style: BorderStyle.SINGLE, color: 'CBD2E0', size: 6, space: 7 } },
        spacing: { before: 280, after: 210 },
        keepNext: true,
      }),
    )
    for (const line of item.text.split('\n')) {
      if (++count > 11500) throw Error('本次文字行数过多，建议分批导出 Word 或保存为 Markdown。')
      nodes.push(
        new Paragraph({
          children: [span(line)],
          spacing: { line: 350, after: line ? 90 : 0 },
          widowControl: true,
        }),
      )
    }
    if (item.order % 20 === 0) await new Promise((done) => setTimeout(done, 0))
  }
  const doc = new Document({
    creator: '灵元',
    lastModifiedBy: '灵元',
    title: input.title,
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { left: 1430, right: 1430, top: 1360, bottom: 1320, header: 640, footer: 655 },
          },
        },
        headers: {
          default: new Header({
            children: [new Paragraph({ children: [span('灵元    /    对话节选', 18, muted)] })],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    font,
                    size: 18,
                    color: muted,
                    children: ['第 ', PageNumber.CURRENT, ' 页　/　共 ', PageNumber.TOTAL_PAGES, ' 页'],
                  }),
                ],
              }),
            ],
          }),
        },
        children: nodes,
      },
    ],
  })
  return new Uint8Array(await Packer.toArrayBuffer(doc))
}
