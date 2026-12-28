import {
  ExternalHyperlink,
  FootnoteReferenceRun,
  LineRuleType,
  Paragraph,
  TextRun,
  type Math as OfficeMath,
  type NoteContent,
  type ParagraphChild,
} from 'docx'
import { typeset, type ExportNotice } from './typesetting'
import { nativeFormula } from './word-math'

export const textFont = { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '宋体' }
const headingFont = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: '黑体' }
export type Renderer = (
  text: string,
  size: number,
  bold?: boolean,
  color?: string,
  font?: typeof textFont,
) => ParagraphChild[]

function explanation(error: unknown) {
  const text = error instanceof Error ? error.message : '暂不能转换该表达式。'
  const command = text.match(/Undefined control sequence:\s*(\\[a-zA-Z]+)/)
  if (command) return '未识别的命令 ' + command[1] + '。'
  if (/KaTeX parse error/i.test(text)) {
    const where = text.match(/at position (\d+)/)?.[1]
    return (where ? '第 ' + where + ' 个字符附近' : '公式末尾') + '有语法错误或缺少参数。'
  }
  return text.slice(0, 140)
}

export async function prepareRuns(body: string) {
  const parsed = typeset(body)
  const warnings: ExportNotice[] = [...parsed.warnings]
  const converted = new Map<string, OfficeMath>()
  if (parsed.equations.size) {
    const { renderToString } = await import('katex')
    for (const [key, eq] of parsed.equations) {
      try {
        converted.set(key, nativeFormula(eq, renderToString))
      } catch (error) {
        warnings.push({ line: eq.line, source: eq.raw, reason: explanation(error) })
      }
    }
  }
  const runs: Renderer = (text, size, bold = false, color = '20202A', font = textFont) => {
    const output: ParagraphChild[] = []
    const pattern = /(\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g
    for (const piece of text.split(pattern)) {
      if (!piece) continue
      const link = piece.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
      if (link && parsed.split(piece).length === 1) {
        output.push(
          new ExternalHyperlink({
            link: link[2],
            children: [new TextRun({ text: link[1], style: 'Hyperlink', size })],
          }),
        )
        continue
      }
      const strong = piece.startsWith('**') && piece.endsWith('**') && piece.length > 4
      const strike = piece.startsWith('~~') && piece.endsWith('~~') && piece.length > 4
      const code = piece.startsWith('`') && piece.endsWith('`') && piece.length > 2
      const italics = !strong && piece.startsWith('*') && piece.endsWith('*') && piece.length > 2
      const offset = strong || strike ? 2 : code || italics ? 1 : 0
      for (const fragment of parsed.split(offset ? piece.slice(offset, -offset) : piece)) {
        if (!fragment) continue
        const equation = parsed.equations.get(fragment)
        const call = parsed.calls.get(fragment)
        if (equation) {
          const native = converted.get(fragment)
          if (native) output.push(native)
          else
            equation.raw.split('\n').forEach((line, i) =>
              output.push(
                new TextRun({
                  text: line,
                  break: i ? 1 : undefined,
                  font: 'Consolas',
                  size: Math.max(size - 2, 18),
                  color,
                }),
              ),
            )
        } else if (call) output.push(new FootnoteReferenceRun(call.number))
        else
          output.push(
            new TextRun({
              text: fragment,
              size,
              color,
              bold: bold || strong,
              strike,
              italics,
              font: code ? 'Consolas' : bold ? headingFont : font,
            }),
          )
      }
    }
    return output
  }
  const footnotes: Record<string, NoteContent> = {}
  for (const { number, body } of parsed.notes.values()) {
    footnotes[number] = {
      children: [
        new Paragraph({
          spacing: { line: 265, lineRule: LineRuleType.AUTO, after: 60 },
          children: runs('　' + body, 20),
        }),
      ],
    }
  }
  return {
    text: parsed.text,
    runs,
    footnotes,
    warnings,
    converted: converted.size,
    display: (key: string) => parsed.equations.get(key)?.display === true,
  }
}
