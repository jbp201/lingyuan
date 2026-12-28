import { parsePages } from '../scan/ranges'

export const MB = 1024 * 1024
export const maxFile = 50 * MB
export const maxSources = 26
export const maxParts = 300
export function limits(mobile: boolean) {
  return { bytes: (mobile ? 64 : 100) * MB, pages: mobile ? 1000 : 2000, sources: maxSources }
}
export type Limits = ReturnType<typeof limits>
export type Inspection = {
  count: number
  // Link-only pages have no visible notes. Other annotations require review.
  marked: number[]
  layers: boolean
}
export type Source = Inspection & { id: string; file: File }
export type Sheet = { id: string; source: string; n: number; turn: number }
export type Deck = { sources: Source[]; pages: Sheet[]; picked: Set<string> }
export const blank = (): Deck => ({ sources: [], pages: [], picked: new Set() })
export const keys = (pages: Sheet[]) => new Set(pages.map((p) => p.id))

export function append(deck: Deck, file: File, info: Inspection): Deck {
  const id = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((v) => !deck.sources.some((s) => s.id === v))
  if (!id) throw new Error(`最多添加 ${maxSources} 份 PDF。`)
  const pages = Array.from({ length: info.count }, (_, i) => ({
    id: `${id}:${i + 1}`,
    source: id,
    n: i + 1,
    turn: 0,
  }))
  return {
    sources: [...deck.sources, { ...info, file, id }],
    pages: [...deck.pages, ...pages],
    picked: deck.picked,
  }
}

export function remove(deck: Deck, ids: Set<string>) {
  const pages = deck.pages.filter((p) => !ids.has(p.id))
  const used = new Set(pages.map((p) => p.source))
  const sources = deck.sources.filter((s) => used.has(s.id))
  return { sources, pages, picked: new Set([...deck.picked].filter((id) => !ids.has(id))) }
}

/** Keep the current relative order within each file, including any manual edits. */
export function byFile(deck: Deck, index: number, delta: number): Deck {
  const sources = deck.sources.slice()
  const [source] = sources.splice(index, 1)
  sources.splice(index + delta, 0, source)
  return { ...deck, sources, pages: sources.flatMap((s) => deck.pages.filter((p) => p.source === s.id)) }
}

export function rotate(deck: Deck, delta: number): Deck {
  return {
    ...deck,
    pages: deck.pages.map((p) =>
      deck.picked.has(p.id) ? { ...p, turn: (p.turn + delta + 360) % 360 } : p,
    ),
  }
}

/** Move every selected run by one position without reversing it at a boundary. */
export function shift(deck: Deck, step: 1 | -1): Deck {
  const pages = deck.pages.slice()
  for (let i = step < 0 ? 1 : pages.length - 2; pages[i]; i -= step) {
    if (deck.picked.has(pages[i].id) && !deck.picked.has(pages[i + step].id)) {
      const next = pages[i + step]
      pages[i + step] = pages[i]
      pages[i] = next
    }
  }
  return { ...deck, pages }
}

/** Position is the zero-based final index of the first page in the block. */
export function move(deck: Deck, block: Sheet[], position: number): Deck {
  const picked = keys(block)
  const pages = deck.pages.filter((p) => !picked.has(p.id))
  pages.splice(position, 0, ...block)
  return { ...deck, pages, picked }
}

export function reverse(deck: Deck): Deck {
  const picked = deck.pages.filter((p) => deck.picked.has(p.id))
  return { ...deck, pages: deck.pages.map((p) => (deck.picked.has(p.id) ? picked.pop()! : p)) }
}

export function resolveRange(deck: Deck, source: Source | undefined, text: string) {
  const count = source?.count ?? deck.pages.length
  const { pages: numbers, error } = parsePages(text, count, count)
  const origin = new Map(deck.pages.filter((p) => p.source === source?.id).map((p) => [p.n, p]))
  const pages = numbers.flatMap((n) => (source ? origin.get(n) : deck.pages[n - 1]) ?? [])
  return { pages, error, missing: numbers.length - pages.length }
}

export type SplitMode = 'one' | 'every' | 'cuts' | 'source'

/** Split points always refer to the numbered sequence after filtering. */
export function partition(
  pages: Sheet[],
  mode: SplitMode,
  value: string,
): { parts: Sheet[][]; error?: string } {
  const error = (message: string) => ({ parts: [], error: message })
  const n = pages.length
  if (!n) return error('请先选择要导出的页面。')
  if (mode === 'one') return { parts: [pages] }
  const parts: Sheet[][] = []
  const input = value.normalize('NFKC').trim()
  if (mode === 'source') {
    const bySource = new Map<string, Sheet[]>()
    for (const p of pages) {
      if (!bySource.has(p.source)) bySource.set(p.source, [])
      bySource.get(p.source)!.push(p)
    }
    parts.push(...bySource.values())
  } else if (mode === 'every') {
    const size = Number(input)
    if (!/^\d+$/.test(input) || size < 1 || size >= n)
      return error(`每份页数请填 1 到 ${n - 1} 之间的整数。`)
    for (let i = 0; i < n; i += size) parts.push(pages.slice(i, i + size))
  } else {
    const cuts = input.split(/[,、;]+/u).map((s) => s.trim())
    let start = 0
    for (const token of cuts) {
      const end = Number(token)
      if (!/^\d+$/.test(token) || end <= start || end >= n)
        return error(`请从小到大填写 1 至 ${n - 1} 的分隔页码，用逗号分隔。`)
      parts.push(pages.slice(start, end))
      start = end
    }
    parts.push(pages.slice(start))
  }
  if (parts.length < 2) return error('只有一份结果，请更换拆分方式或导出单份 PDF。')
  if (parts.length > maxParts) return error(`一次最多拆成 ${maxParts} 份，请增加每份页数或分批提取。`)
  return { parts }
}

export function fileStem(value: string) {
  const clean = value
    .normalize('NFC')
    .trim()
    .replace(/[﹒．]/gu, '.')
    .replace(/\.(?:pdf|zip)$/i, '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>:"/\\|?*＼／﹨]/gu, '_')
  const short = [...clean]
    .slice(0, 48)
    .join('')
    .replace(/^[. ]+|[. ]+$/g, '')
  return /^(?:con|prn|aux|nul|clock\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(short) ? '_' + short : short
}

export const partName = (stem: string, index: number) => `${stem}-${String(index + 1).padStart(3, '0')}.pdf`
