import type { Artifact, Thread } from '../core/types'
import type { StudioLocator } from '../studio/contract'

export type Excerpt = { label: string; text: string }
export type Position = { page?: number; sheet?: number; range?: string }
export type ViewActions = {
  initial?: Position
  open: (where: StudioLocator) => void
  remember: (where: Position) => void
  quote: (source: Excerpt) => void
  revise: (selection: import('../office/selection').WorkSelection) => void
}
export function previews(thread: Thread) {
  const items: Artifact[] = []
  const seen = new Set<string>()
  if (thread.origin) return items
  for (const entry of [...thread.entries].reverse()) {
    if (entry.role !== 'assistant') continue
    for (const item of entry.artifacts ?? []) {
      if (seen.has(item.id) || !['pdf', 'sheet', 'slides'].includes(item.kind)) continue
      seen.add(item.id)
      items.push(item)
    }
  }
  return items
}
export const sameWork = (thread: Thread | undefined, item: Artifact) =>
  !!thread &&
  !thread.origin &&
  thread.entries.some(
    (m) => m.role === 'assistant' && m.artifacts?.some((f) => f.id === item.id && f.kind === item.kind),
  )
export function pageTextOnly(slide: import('../studio/model').Slide) {
  return [slide.kicker, slide.title, slide.subtitle, slide.body, slide.source && '来源　' + slide.source]
    .filter(Boolean)
    .join('\n\n')
}
