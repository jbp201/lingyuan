import {
  all,
  attribute,
  child,
  children,
  first,
  normalized,
  Package,
  textRuns,
  TooLarge,
} from '../../../office/check/parts'
import { queueExport } from '../../../office/check/shared'
import { isFigure } from '../../media'
import type { Paper } from '../../model'
import { splitTableRow } from '../../sheets/delimited'
import { prepareWord } from '../docx-export'
import { typeset } from '../typesetting'
import type { Call, Proof } from './audit'

export type Witness = { state: 'match' | 'difference' | 'manual'; place: string; actual?: string }
export interface Evidence {
  bytes: number
  entries: number
  listed: Map<number, Witness>
  positions: Map<number, Witness>
  written: Map<number, Witness>
  matched: number
  changed: number
  unclear: number
}

function requireLive(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('已取消核对。', 'AbortError')
}
function clean(s: string) {
  return normalized(
    s.replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s)]+\)/g, '$1').replace(/(\*\*|~~|\*|`)([^*`~\n]+?)\1/g, '$2'),
  )
}
const memo = (v: string) => normalized(v).slice(0, 480)
type Paragraph = { value: string; place: string }
function sourceBlocks(proof: Proof) {
  const prepared = typeset(proof.compiled.body)
  const mapped = new Map<number, Paragraph[]>()
  const source = proof.compiled.body.split('\n')
  const seen = new Set(proof.calls.map((c) => c.line))
  const literal = (s: string) =>
    prepared
      .split(s)
      .filter((part) => !prepared.calls.has(part))
      .join('')
  for (const [i, line] of prepared.text.split('\n').entries()) {
    const n = prepared.sourceLines[i] ?? i + 1
    if (!seen.has(n)) continue
    const value = literal(line.trim())
    if (!value) continue
    const body = value.replace(/^(?:#{1,6}\s+|>\s*|[-+*]\s+|\d+[.)、]\s+)/, '')
    const blocks = [{ value: clean(body), place: '正文' }]
    if (value.includes('|'))
      for (const cell of splitTableRow(value)) blocks.push({ value: clean(cell), place: '表格' })
    mapped.set(n, blocks)
  }
  for (const n of seen) {
    const key = source[n - 1]?.match(/^ {0,3}\[\^([^\s\]]+)\]:/)?.[1]
    const note = key && prepared.notes.get(key)
    if (note) mapped.set(n, [{ value: clean(literal(note.body)), place: '脚注' }])
  }
  return mapped
}

// Only diagnose a changed in-text marker when a unique literal paragraph
// still has both of its unchanged sides. Unsupported markup stays unverified.
function changedLabel(expected: Paragraph, label: string, rows: Map<string, Paragraph[]>) {
  if (expected.place !== '正文' || !label) return
  const parts = expected.value.split(label)
  if (parts.length !== 2 || parts[0].length < 6 || parts[1].length < 2) return
  const pool = rows.get(parts[0].slice(0, 6))
  if (!pool || pool.length > 100) return
  const possible = pool.filter((p) => p.value.startsWith(parts[0]) && p.value.endsWith(parts[1]))
  if (possible.length !== 1) return
  const mid = possible[0].value.slice(parts[0].length, -parts[1].length)
  if (mid.length > 160 || mid === label) return
  return mid
}

/** Verify an in-memory standard export. The bibliography writer creates
 * one body paragraph per entry, with a dedicated 440 twip hanging indent.
 * A coincidentally matching text in prose must never stand in for an entry. */
export function readCitations(bytes: Uint8Array, proof: Proof, signal: AbortSignal): Evidence {
  requireLive(signal)
  const pkg = new Package(bytes)
  const body = first(pkg.main('word/document.xml'), 'body')
  if (!body) throw Error()
  const bibliography = new Set<Element>()
  for (const p of children(body, 'p')) {
    const paragraph = child(p, 'pPr'),
      indent = child(paragraph, 'ind')
    if (attribute(indent, 'hanging') === '440' && attribute(indent, 'left') === '440') bibliography.add(p)
  }
  const actual = [...bibliography].map((p) => normalized(textRuns(p)))
  const listed = new Map<number, Witness>()
  for (const [i, expected] of proof.compiled.references.entries()) {
    const printed = normalized(expected)
    const ok = actual[i] === printed
    const content = printed.replace(/^\[\d+\]\s*/, '')
    listed.set(i + 1, {
      state: !content ? 'manual' : ok ? 'match' : 'difference',
      place: '文后第 ' + (i + 1) + ' 条',
      actual: ok ? undefined : memo(actual[i] ?? ''),
    })
  }

  const full = new Map<string, number>()
  const byPrefix = new Map<string, Paragraph[]>()
  const add = (p: Element, place: string) => {
    const value = normalized(textRuns(p))
    if (!value) return
    const key = place + '\n' + value
    full.set(key, (full.get(key) ?? 0) + 1)
    if (place !== '正文') return
    const prefix = value.slice(0, 6),
      items = byPrefix.get(prefix)
    if (items) items.push({ value, place })
    else byPrefix.set(prefix, [{ value, place }])
  }
  for (const p of all(body, 'p')) {
    if (bibliography.has(p)) continue
    add(p, p.parentElement?.localName === 'tc' ? '表格' : '正文')
  }
  if (pkg.has('word/footnotes.xml')) {
    for (const p of all(pkg.xml('word/footnotes.xml'), 'p')) add(p, '脚注')
  }

  requireLive(signal)
  const projected = sourceBlocks(proof)
  const count = new Map<string, number>()
  for (const rows of projected.values())
    for (const p of rows) {
      const key = p.place + '\n' + p.value
      count.set(key, (count.get(key) ?? 0) + 1)
    }
  const positions = new Map<number, Witness>()
  let matched = 0,
    changed = 0,
    unclear = 0
  function witness(call: Call): Witness {
    const label = normalized(call.label)
    const possible = projected.get(call.line)?.filter((p) => p.value.includes(label)) ?? []
    for (const p of possible) {
      const key = p.place + '\n' + p.value
      if (count.get(key) === 1 && full.get(key) === 1) return { state: 'match', place: p.place }
    }
    if (possible.length === 1 && count.get(possible[0].place + '\n' + possible[0].value) === 1) {
      const actual = changedLabel(possible[0], label, byPrefix)
      if (actual !== undefined) return { state: 'difference', place: '正文', actual }
    }
    return { state: 'manual', place: '未能唯一比对' }
  }
  for (const hit of proof.calls) {
    const item = witness(hit)
    positions.set(hit.at, item)
    if (item.state === 'match') matched++
    else if (item.state === 'difference') changed++
    else unclear++
  }
  const written = new Map<number, Witness>()
  for (const item of proof.written)
    written.set(item.at, {
      state: full.get('正文\n' + clean(item.raw)) === 1 ? 'match' : 'manual',
      place: '手写书目',
    })
  return {
    bytes: bytes.byteLength,
    entries: actual.length,
    listed,
    positions,
    matched,
    changed,
    unclear,
    written,
  }
}

export function checkWord(title: string, paper: Paper, proof: Proof, signal: AbortSignal) {
  return queueExport(async () => {
    requireLive(signal)
    try {
      if (Object.values(paper.figures ?? {}).some((v) => !isFigure(v))) throw Error()
      const doc = await prepareWord(title, paper)
      requireLive(signal)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      return readCitations(doc.bytes, proof, signal)
    } catch (error) {
      requireLive(signal)
      throw Error(
        error instanceof TooLarge
          ? '本稿超出本机 Word 回读容量，请分章核对。'
          : '未能完整回读 Word。请先核对排版和本机插图，或用「导出 → 检查导出」查看保存版本。',
      )
    }
  })
}
