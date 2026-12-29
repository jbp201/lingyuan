import { useMemo, type ReactNode } from 'react'
import type { Source } from '../files'
import { range, type PageFocus } from './focus'

// Keep every character in the original order, even if a style attribute
// overlaps a highlighted start tag. The marks are UI only.
export function SelectedText({ file, focus }: { file: Source; focus?: PageFocus }) {
  const { path, text } = file
  const view = useMemo(() => {
    const points = focus?.anchors.filter((a) => a.path === path)
    if (!points?.length) return
    const spans = points.map((a) => range(text, a)).sort((a, b) => a.from - b.from)
    const nodes: ReactNode[] = []
    let cursor = 0
    for (const { from, to } of spans) {
      if (cursor >= to) continue
      if (cursor < from) nodes.push(text.slice(cursor, from))
      nodes.push(<mark key={from}>{text.slice(Math.max(cursor, from), to)}</mark>)
      cursor = to
    }
    nodes.push(text.slice(cursor))
    return { nodes, count: spans.length }
  }, [path, text, focus])
  return (
    <details
      onToggle={(event) => {
        if (!event.currentTarget.open || !view) return
        const mark = event.currentTarget.querySelector('mark')
        requestAnimationFrame(() => mark?.scrollIntoView({ block: 'center', inline: 'nearest' }))
      }}
    >
      <summary>查看内容{view && ' · ' + view.count + ' 处定位'}</summary>
      <pre>{view?.nodes ?? text}</pre>
    </details>
  )
}
