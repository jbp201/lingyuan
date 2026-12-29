import { cells, closes, fenceStart, separator } from './cells'

export type Block =
  | { kind: 'heading'; text: string; level: number }
  | { kind: 'text' | 'quote'; text: string }
  | { kind: 'list'; text: string; bullet: string; indent: number }
  | { kind: 'rule' }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'code'; lines: string[]; language: string }

const heading = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?$/
const bullet =
  /^([-+*•]|\d{1,4}[.)、]|[（(][一二三四五六七八九十\d]{1,4}[）)])(?:\s+|(?<=[、)）]))(?:\[([ xX])\]\s*)?(.+)$/
const rule = /^(?:-{3,}|\*{3,}|_{3,})$/

/** All nodes are text-only data. Nothing gets inserted as HTML. */
export function blocks(text: string) {
  const lines = text.replace(/\t/g, '    ').split('\n')
  const output: Block[] = []
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i],
      line = raw.trim()
    if (!line) continue
    const fence = fenceStart(line)
    if (fence) {
      const body: string[] = []
      while (++i < lines.length && !closes(lines[i], fence[0])) body.push(lines[i])
      if (body.some((value) => value.trim()))
        output.push({ kind: 'code', language: fence[1].slice(0, 18), lines: body })
      continue
    }
    if (line.includes('|') && separator(lines[i + 1])) {
      const header = cells(line)
      if (header.length > 1 && header.length <= 20) {
        const rows: string[][] = []
        i++
        while (i + 1 < lines.length && lines[i + 1].includes('|') && !fenceStart(lines[i + 1])) {
          const row = cells(lines[++i])
          if (row.length > header.length) {
            const rest = row.splice(header.length - 1)
            row.push(rest.join(' | '))
          }
          rows.push(row)
        }
        output.push({ kind: 'table', header, rows })
        continue
      }
    }
    const top = line.match(heading)
    if (top) {
      output.push({ kind: 'heading', level: top[1].length, text: top[2] })
      continue
    }
    if (!rule.test(line) && /^(?:={3,}|-{3,})$/.test(lines[i + 1]?.trim() ?? '')) {
      output.push({ kind: 'heading', level: lines[++i].trim()[0] === '=' ? 1 : 2, text: line })
      continue
    }
    if (rule.test(line)) {
      output.push({ kind: 'rule' })
      continue
    }
    const list = line.match(bullet)
    if (list) {
      const label =
        list[2] !== undefined ? (list[2].trim() ? '☑' : '☐') : /^[-+*•]$/.test(list[1]) ? '•' : list[1]
      output.push({
        kind: 'list',
        text: list[3],
        bullet: label,
        indent: Math.min(3, Math.floor((raw.length - raw.trimStart().length) / 2)),
      })
      continue
    }
    if (line.startsWith('>')) {
      const group = [line.replace(/^>+\s?/, '')]
      while (i + 1 < lines.length && lines[i + 1].trimStart().startsWith('>'))
        group.push(lines[++i].replace(/^\s*>+\s?/, ''))
      output.push({ kind: 'quote', text: group.join('\n') })
      continue
    }
    output.push({ kind: 'text', text: line })
  }
  return output
}
