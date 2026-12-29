import type { Deck, Limits, Sheet } from '../assemble/pages'
import type { Proposal } from './retain'
import { compilePlan, manifest, segments } from './plan'

/** A part can use only a subset of the original files. The isolated desk
 * may reuse a free letter for a new source. Remap by File identity before
 * rebuilding the proposal so the other parts keep their original aliases. */
export function revised(proposal: Proposal, index: number, copy: Deck, room: Limits): Proposal {
  if (!copy.pages.length || !proposal.plan.parts[index]) throw Error('这份副本没有可用页面。')
  const sources = proposal.sources.slice()
  const aliases = new Map<string, string>()
  for (const source of copy.sources) {
    if (!copy.pages.some((p) => p.source === source.id)) continue
    const known = sources.find((s) => s.file === source.file)
    if (known) {
      aliases.set(source.id, known.id)
      continue
    }
    const free = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((letter) => !sources.some((s) => s.id === letter))
    if (!free || sources.length >= room.sources)
      throw Error('合并方案后的原件过多，可在当前副本内直接导出。')
    aliases.set(source.id, free)
    sources.push({ ...source, id: free, marked: source.marked.slice() })
  }
  if (
    sources.reduce((sum, s) => sum + s.file.size, 0) > room.bytes ||
    sources.reduce((sum, s) => sum + s.count, 0) > room.pages
  )
    throw Error('连同其他份的原件会超过容量。请在组卷台内直接导出副本，或减少新增的原件。')
  const edited: Sheet[] = copy.pages.map((page) => {
    const source = aliases.get(page.source)
    if (!source) throw Error('找不到对应的原件。')
    return { ...page, source, id: source + ':' + page.n }
  })
  const blocks = proposal.plan.parts.flatMap((part, i) =>
    segments(i === index ? edited : part).map((block, j) => ({ ...block, newPart: i > 0 && j === 0 })),
  )
  const plan = compilePlan({ blocks }, manifest(sources), room.pages, room.pages)
  return { ...proposal, plan, sources, edited: true }
}
