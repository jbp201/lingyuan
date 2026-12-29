import type { CitationStyle, Source } from '../studio/model'
import { fileStem } from '../studio/model'
import { asBibTex, asRis } from '../studio/research/exchange'
import { asCsl } from '../studio/research/csl'
import { reference } from '../studio/research/citations'
import { mimeTypes } from '../studio/ingest'
import type { Selection } from './selection'

export type Format = 'bib' | 'ris' | 'json' | 'txt'
export const formats: Record<Format, string> = {
  bib: 'BibTeX',
  ris: 'RIS',
  json: 'CSL JSON',
  txt: '参考文献文本',
}
export function citations(records: Source[], style: CitationStyle) {
  return records
    .map((s, i) => [reference(s, style, i + 1), s.flag && s.notes].filter(Boolean).join(' '))
    .join('\n\n')
}
export function asText({ records }: Selection, style: CitationStyle, format: Format) {
  if (format === 'ris') return asRis(records)
  if (format === 'json') return asCsl(records)
  if (format === 'txt') return citations(records, style)
  // Escape original backslashes before the shared writer quotes braces.
  // A public title containing TeX text must not introduce a TeX command.
  const token = 'LYLITERAL' + crypto.randomUUID().replaceAll('-', '')
  const sanitized = records.map((record) => {
    const replace = (s: string) =>
      s
        .replaceAll('\\', token + 'B')
        .replaceAll('^', token + 'C')
        .replaceAll('~', token + 'T')
    const copy = { ...record, authors: record.authors.map(replace) }
    for (const key of ['title', 'publication', 'publisher', 'place', 'volume', 'issue', 'pages'] as const)
      if (copy[key]) copy[key] = replace(copy[key]!)
    return copy
  })
  return asBibTex(sanitized)
    .replaceAll(token + 'B', '\\textbackslash{}')
    .replaceAll(token + 'C', '\\textasciicircum{}')
    .replaceAll(token + 'T', '\\textasciitilde{}')
}

export function output(name: string, selection: Selection, style: CitationStyle, format: Format) {
  const text = asText(selection, style, format)
  return {
    name: fileStem(name) + '.' + format,
    mime: mimeTypes[format],
    bytes: new TextEncoder().encode(text),
  }
}
