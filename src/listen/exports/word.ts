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
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'
import { type Delivery, type PublicRow } from './plan'
import { cueTitle, intro, minutes, paragraph } from './text'
import { WordParts } from './word-parts'

const ink = '182B3C',
  accent = '116D62',
  subtle = '495F72',
  navy = '19445B',
  line = 'CCDCE1'
const spacing = { line: 340, lineRule: LineRuleType.AUTO, after: 120 }
function run(text: string, size = 23, color = ink, bold = false) {
  return new TextRun({
    text: paragraph(text),
    size,
    color,
    bold,
    font: { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: bold ? '黑体' : '宋体' },
  })
}
const privateNote = (text: string) =>
  new Paragraph({
    children: [run('个人备注　', 20, accent, true), run(text, 20, subtle)],
    spacing: { ...spacing, before: 20 },
    indent: { left: 170 },
  })
function speech(settings: Delivery, row: PublicRow, index: number, numbered = false) {
  const pieces: Paragraph[] = []
  const label = cueTitle(settings, row)
  if (label || numbered)
    pieces.push(
      new Paragraph({
        children: [
          run(
            [numbered ? String(index + 1).padStart(2, '0') : '', label].filter(Boolean).join('　'),
            19,
            accent,
            true,
          ),
        ],
        keepNext: true,
        spacing: { before: 135, after: 45 },
      }),
    )
  pieces.push(new Paragraph({ children: [run(row.text)], spacing, widowControl: true }))
  if (row.note) pieces.push(privateNote(row.note))
  return pieces
}
function actionTable(settings: Delivery, rows: PublicRow[], offset: number) {
  const width = 9072
  const columns = [
    { name: '时段', width: 1940 },
    { name: '行动项原文', width: width - 1940 },
  ]
  if (settings.include.owner) columns.push({ name: '负责人', width: 1140 })
  if (settings.include.due) columns.push({ name: '期限', width: 1340 })
  columns[1].width -= columns.slice(2).reduce((n, c) => n + c.width, 0)
  const tr = (item: PublicRow | undefined, n: number) => {
    const body = (text: string, header = false) =>
      new Paragraph({
        children: [run(text, 20, header ? 'FFFFFF' : ink, header)],
        spacing: { line: 300, lineRule: LineRuleType.AUTO, after: 35 },
      })
    return new TableRow({
      tableHeader: !item,
      children: columns.map((column, i) => {
        const fields: Paragraph[] = []
        if (!item) fields.push(body(column.name, true))
        else if (i === 0) {
          const label = cueTitle(settings, item)
          fields.push(body(String(n + 1).padStart(2, '0') + '\n' + label.replace(' – ', '\n至 ')))
        } else if (i === 1) {
          fields.push(body(item.text))
          if (item.note) fields.push(privateNote(item.note))
        } else fields.push(body(column.name === '负责人' ? item.owner || '' : item.due || ''))
        return new TableCell({
          width: { size: column.width, type: WidthType.DXA },
          children: fields,
          shading: { fill: !item ? navy : n % 2 ? 'EFF5F6' : 'FFFFFF' },
        })
      }),
    })
  }
  const border = { style: BorderStyle.SINGLE, size: 4, color: line }
  return new Table({
    rows: [tr(undefined, 0), ...rows.map((r, i) => tr(r, offset + i))],
    layout: TableLayoutType.FIXED,
    width: { size: width, type: WidthType.DXA },
    columnWidths: columns.map((c) => c.width),
    margins: { left: 100, right: 100, top: 88, bottom: 88 },
    borders: {
      top: border,
      bottom: border,
      left: border,
      right: border,
      insideVertical: border,
      insideHorizontal: border,
    },
  })
}

function front(data: Delivery) {
  return [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [run(data.title, 42, navy, true)],
      spacing: { before: 70, after: 155 },
      keepNext: true,
    }),
    new Paragraph({
      children: [run(intro(data), 20, subtle)],
      spacing: { ...spacing, after: 280 },
      keepNext: true,
      border: { bottom: { style: BorderStyle.SINGLE, size: 9, color: accent, space: 8 } },
    }),
  ]
}
interface Batch {
  title: string
  entries: PublicRow[]
  start: number
  end: number
  table: boolean
}
function batches(data: Delivery) {
  const sections =
    data.product === 'minutes' ? minutes(data) : [{ mark: undefined, title: '', entries: data.rows }]
  const result: Batch[] = []
  for (const group of sections) {
    const table = group.mark === 'action'
    const rows = group.entries
    for (let start = 0; start < rows.length;) {
      let end = start,
        chars = 0,
        breaks = 0
      // Limit object graphs from both a very large table and newline-heavy notes.
      while (end < Math.min(rows.length, start + (table ? 280 : 680)) && chars < 245000 && breaks < 7000) {
        const row = rows[end++]
        for (const text of [row.text, row.note, row.owner, row.due])
          if (text) {
            chars += text.length
            breaks += text.match(/[\r\n\u2028\u2029]/g)?.length ?? 0
          }
      }
      result.push({ title: group.title, entries: rows, start, end, table })
      start = end
    }
  }
  return result
}
function content(data: Delivery, group: Batch): (Paragraph | Table)[] {
  const parts: (Paragraph | Table)[] = []
  if (group.title && !group.start)
    parts.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [run(group.title, 31, navy, true), run('　' + group.entries.length + ' 项', 19, subtle)],
        spacing: { before: 310, after: 130 },
        keepNext: true,
      }),
    )
  if (group.table) parts.push(actionTable(data, group.entries.slice(group.start, group.end), group.start))
  else
    for (let i = group.start; i < group.end; i++)
      parts.push(...speech(data, group.entries[i], i, data.product === 'minutes'))
  return parts
}
async function pack(data: Delivery, parts: (Paragraph | Table)[]) {
  const document = new Document({
    creator: '灵元',
    lastModifiedBy: '灵元',
    title: data.title,
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { left: 1417, right: 1417, top: 1230, bottom: 1230 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT], color: subtle, size: 18 })],
              }),
            ],
          }),
        },
        children: parts,
      },
    ],
  })
  return new Uint8Array(await Packer.toArrayBuffer(document))
}

/** No Markdown, HTML or formula parsing. Only the footer contains a generated field. */
export async function transcriptWord(data: Delivery, signal: AbortSignal, step: (msg: string) => void) {
  signal.throwIfAborted()
  const groups = batches(data)
  if (groups.length === 1 || (data.rows.length < 240 && !groups.some((g) => g.start))) {
    step('封装可编辑 Word 文件')
    return pack(data, [...front(data), ...groups.flatMap((g) => content(data, g))])
  }
  const output = new WordParts()
  try {
    let written = 0
    for (const group of groups) {
      step(`排版文字稿 ${written} / ${data.rows.length}`)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
      const parts = content(data, group)
      if (!written) parts.unshift(...front(data))
      const bytes = await pack(data, parts)
      signal.throwIfAborted()
      output.add(bytes, group.table && group.start > 0, group.table && group.end < group.entries.length)
      written += group.end - group.start
    }
    return output.finish()
  } catch (e) {
    output.stop()
    throw e
  }
}
