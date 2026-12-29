import { sameRecord } from '../knowledge/review/model'
import type { Source } from '../studio/model'
import { canonicalDoi } from './doi'
import type { PaperRow } from './model'
import { changed } from './record'
import { usable } from './results'
import { sourceOf } from './selection'

export interface LibraryMatch {
  doi: string
  key: string
  exact: boolean
  title: string
  metadata: string
  different: boolean
}

/** Read-only comparison against a single explicitly chosen library.
 * Never copy personal annotations into either the check or a publication. */
export async function localMatches(selected: PaperRow[], records: Source[], signal: AbortSignal) {
  const known = new Map<string, Source | undefined>()
  const byYear = new Map<string, Source[]>()
  for (const row of selected) {
    const record = usable(row)
    const source = record ? sourceOf(record) : undefined
    known.set(row.doi, source)
    if (source?.year) {
      const group = byYear.get(source.year) ?? []
      group.push(source)
      byYear.set(source.year, group)
    }
  }
  const matches: LibraryMatch[] = []
  const exact = new Set<string>()
  function add(doi: string, other: Source, sameDoi: boolean) {
    const record = known.get(doi)
    const different =
      changed(record?.title, other.title) ||
      changed(record?.year, other.year) ||
      changed(record?.authors.join('、'), other.authors.join('、'))
    matches.push({
      doi,
      key: other.key,
      exact: sameDoi,
      title: other.title || '库中题录未填写标题',
      different,
      metadata: [other.authors.slice(0, 3).join('、'), other.year, other.publication]
        .filter(Boolean)
        .join(' · '),
    })
    if (sameDoi) exact.add(doi)
  }
  for (let i = 0; i < records.length; i++) {
    if (i && i % 100 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    signal.throwIfAborted()
    const item = records[i]
    if (item.doi?.trim()) {
      const doi = canonicalDoi(item.doi)
      if (doi && known.has(doi)) add(doi, item, true)
    } else if (item.year) {
      for (const source of byYear.get(item.year) ?? []) {
        if (sameRecord(source, item)) add(source.doi!, item, false)
      }
    }
  }
  return { matches, exact }
}
