import type { Paper, ReadingLink, Source } from '../model'
import { citationTokens } from '../research/citations'
import { quoteBlock } from './markup'

export type Anchor = NonNullable<ReadingLink['anchors']>[number]
export interface LinkedPage {
  link: ReadingLink
  anchor?: Anchor
  /** Offsets of the manuscript's explicit PDF-page citation markers, not printed pages. */
  calls: number[]
}
export interface LinkedSource {
  source: Source
  pages: LinkedPage[]
}

export function citationPage(locator?: string) {
  const label = locator?.trim().match(/^PDF\s*第\s*(\d+)\s*页(?:\s*·.*)?$/i)
  return label ? Number(label[1]) : undefined
}

export function linkedSources(paper: Paper): LinkedSource[] {
  const refs = new Map(paper.references.map((entry) => [entry.key, entry]))
  const used = new Map<string, { page?: number; at: number }[]>()
  for (const match of paper.text.matchAll(citationTokens())) {
    const key = match[1]
    if (!key || !refs.get(key)?.readings?.length) continue
    if (!used.has(key)) used.set(key, [])
    used.get(key)!.push({ at: match.index, page: citationPage(match[2]) })
  }
  const result: LinkedSource[] = []
  for (const [key, markers] of used) {
    const source = refs.get(key)!
    const pages: LinkedPage[] = []
    const explicit = new Map<number, number[]>()
    let free = false
    for (const mark of markers) {
      if (mark.page === undefined) {
        free = true
        continue
      }
      if (!explicit.has(mark.page)) explicit.set(mark.page, [])
      explicit.get(mark.page)!.push(mark.at)
    }
    for (const link of source.readings ?? []) {
      const calls = explicit.get(link.page) ?? []
      if (!free && !calls.length) continue
      if (link.anchors?.length) for (const anchor of link.anchors) pages.push({ link, anchor, calls })
      else pages.push({ link, calls })
    }
    if (pages.length) result.push({ source, pages })
  }
  return result
}

/** A link may outlive a later edit to the text. Only label a literal quote block as
 * matching if the saved words are still immediately followed by its own marker. */
export function hasOriginalBlock(body: string, calls: number[], text: string) {
  const block = quoteBlock(text) + '\n\n原句出处　'
  return calls.some((at) => at >= block.length && body.slice(at - block.length, at) === block)
}
