import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  LineRuleType,
  PageNumber,
  Packer,
  Paragraph,
  Tab,
  TextRun,
} from 'docx'
import { type Plan, type Step, yieldToScreen } from './delivery'

const ink = '1D3044',
  accent = '12665B',
  muted = '536778'
const rule = { style: BorderStyle.SINGLE, size: 5, color: 'CAD7DF' }
const font = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: '宋体' }
const spacing = { line: 340, lineRule: LineRuleType.AUTO, after: 80 }
function runs(text: string, size = 24, color = ink, bold = false) {
  return text.split(/\r\n?|\n/).map(
    (line, i) =>
      new TextRun({
        children: line.split('\t').flatMap((part, j) => (j ? [new Tab(), part] : [part])),
        break: i ? 1 : 0,
        size,
        color,
        bold,
        font: { ...font, eastAsia: bold ? '黑体' : '宋体' },
      }),
  )
}
function heading(label: string, count: number, pageBreakBefore = false) {
  return new Paragraph({
    children: [...runs(label, 34, ink, true), ...runs('    共 ' + count + ' 题', 20, muted)],
    spacing: { before: 80, after: 240 },
    border: { bottom: { ...rule, color: accent, size: 11, space: 8 } },
    keepNext: true,
    pageBreakBefore,
  })
}
function detail(label: string, value: string) {
  return new Paragraph({
    children: [...runs(label + '　', 20, accent, true), ...runs(value, 21, muted)],
    indent: { left: 500 },
    spacing,
    widowControl: true,
  })
}
function numbered(index: number, text: string, answer = false) {
  return new Paragraph({
    children: [
      ...runs(String(index + 1).padStart(2, '0') + '　', 24, accent, true),
      ...runs(text, 24, ink, !answer),
    ],
    spacing: { ...spacing, before: 200 },
    indent: { left: 540, hanging: 540 },
    widowControl: true,
    keepNext: !answer,
  })
}
export async function quiz(file: Plan, signal: AbortSignal, step: Step) {
  const cards = file.cards
  const pages = [
    heading('课堂测验', cards.length),
    new Paragraph({ children: runs(file.title, 28, ink, true), spacing, keepNext: true }),
    new Paragraph({
      children: runs('班级 ____________　姓名 ____________　日期 ____________', 22, muted),
      spacing: { ...spacing, after: 180 },
      keepNext: true,
    }),
  ]
  for (const [i, item] of cards.entries()) {
    if (i % 75 === 0) {
      step('正在排版试题 ' + i + ' / ' + cards.length)
      await yieldToScreen(signal)
    }
    pages.push(numbered(i, item.front))
    if (item.hint) pages.push(detail('提示', item.hint))
    if (item.tags.length) pages.push(detail('标签', item.tags.join('、')))
    if (item.source) pages.push(detail('来源', item.source))
    if (item.quote) pages.push(detail('原句', item.quote))
    for (let j = 0; j < file.lines; j++)
      pages.push(
        new Paragraph({
          children: runs(' ', 20),
          indent: { left: 540 },
          spacing: { line: 430, lineRule: LineRuleType.EXACT, after: 0 },
          border: { bottom: rule, between: rule },
          keepNext: j + 1 < file.lines,
        }),
      )
  }
  if (file.answers) {
    pages.push(heading('参考答案', cards.length, true))
    for (const [i, item] of cards.entries()) {
      if (i % 150 === 0) {
        step('正在排版答案 ' + i + ' / ' + cards.length)
        await yieldToScreen(signal)
      }
      pages.push(numbered(i, item.back, true))
    }
  }
  step('正在生成 Word 文件')
  await yieldToScreen(signal)
  const doc = new Document({
    creator: '灵元',
    lastModifiedBy: '灵元',
    title: file.title,
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { left: 1350, right: 1350, top: 1340, bottom: 1300, header: 645, footer: 650 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                children: runs('学习卡片    /    ' + file.title, 18, muted),
                border: { bottom: rule },
                spacing: { after: 140 },
              }),
            ],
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
                    children: ['第 ', PageNumber.CURRENT, ' 页    /    共 ', PageNumber.TOTAL_PAGES, ' 页'],
                  }),
                ],
              }),
            ],
          }),
        },
        children: pages,
      },
    ],
  })
  signal.throwIfAborted()
  return new Uint8Array(await Packer.toArrayBuffer(doc))
}
