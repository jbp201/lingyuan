import type { Paper } from '../model'
import { gridText } from '../slides/data'
import {
  lineRange,
  placeOf,
  textOf,
  textPosition,
  type PaperItem,
  type PaperParts,
  type Excerpt,
  type SheetItem,
  type Plot,
} from '../slides/defense/model'
import { Catalog, omittedMarkers, readable } from '../slides/defense/references'
import { projectGrid } from '../slides/defense/sources'
import { block, limits, type Block } from './model'

export type Selection = { item: PaperItem; excerpt?: Excerpt; plot?: Plot }
export function fromSheet(item: SheetItem, plot: Plot) {
  const { shown, omitted } = projectGrid(item.grid, plot)
  const origin = `工作表 ${item.spec.sheet + 1} · ${item.spec.area} · 展示 ${shown.header.length} 列${omitted ? ' · 已略合计行' : ''}`
  return block(plot.layout, { body: gridText(shown), origin })
}

function visibleText(value: string) {
  return readable(value.replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, (_full, alt) => '〔插图 ' + alt + '〕'))
}
export function fromPaper(paper: Paper, parts: PaperParts, selected: Selection[], includeNotes: boolean) {
  const notices = new Set<string>()
  const catalog = new Catalog()
  if (selected.length > 80) throw new Error('一张海报最多一次取 80 项，请缩小范围。')
  const picked = selected.map(({ item, excerpt, plot }) => {
    if (item.problem) throw new Error(item.problem)
    if (item.kind === 'speaker') throw new Error('原稿讲稿不用于展板。')
    const heading = item.heading.split(' › ').at(-1) || ''
    const title = item.chapter === 'intro' ? '' : heading
    const origin = excerpt ? textPosition(excerpt) : placeOf(item)
    const original = excerpt ? textOf(excerpt) : item.text
    if (excerpt && omittedMarkers(excerpt)) notices.add('部分引文或脚注在摘取范围以外，请核对出处。')
    if (item.kind === 'formula' || /\$\$|\\(?:begin|frac|sqrt)\b|\$[^\n$]+\$/.test(original))
      notices.add('公式以原始文字导入。需要数学排版时可更换为本机插图。')
    if (item.kind === 'text' && original.includes('![')) notices.add('段内图片仅保留描述，请另加本机图片。')
    const grid = item.grid && plot ? projectGrid(item.grid, plot).shown : item.grid
    const body = grid ? gridText(grid) : item.kind === 'figure' ? '' : original
    const caption = item.caption ?? ''
    if (body.length > limits.body || title.length > limits.heading || caption.length > limits.caption)
      throw new Error(`${placeOf(item)} 内容过长，请截取片段或缩小范围。`)
    catalog.add(body)
    catalog.add(caption)
    catalog.add(title)
    return { item, title, origin, body, caption, grid, plot, excerpt }
  })
  // Self-contained author-year labels remain meaningful when sections from several
  // drafts are combined or reordered. Only selected, visible markers enter the catalog.
  catalog.finish({ ...paper, citationStyle: 'apa' }, includeNotes ? parts.footnotes : new Map())
  for (const warning of catalog.warnings)
    if (includeNotes || !warning.startsWith('脚注 ')) notices.add(warning)
  const render = (v: string) => visibleText(catalog.render(v))
  const blocks: Block[] = []
  let prior: PaperItem | undefined,
    first = 0
  for (const { item, title, origin, body, caption, grid, plot, excerpt } of picked) {
    const kind = item.kind === 'figure' ? 'image' : grid ? (plot?.layout ?? 'table') : 'text'
    const previous = blocks.at(-1)
    const text = grid
      ? gridText({ header: grid.header.map(render), rows: grid.rows.map((row) => row.map(render)) })
      : render(body)
    if (
      previous &&
      prior &&
      !excerpt &&
      item.kind === 'text' &&
      prior.chapter === item.chapter &&
      item.line - prior.end <= 2 &&
      previous.body.length + 1 + text.length <= limits.body
    ) {
      previous.body += '\n' + text
      previous.origin = lineRange(first, item.end)
    } else {
      first = item.line
      blocks.push(
        block(kind, {
          heading: render(title),
          caption: render(caption),
          body: text,
          image: item.figure,
          origin,
        }),
      )
    }
    prior = !excerpt && item.kind === 'text' ? item : undefined
  }
  const sources = [...catalog.notes.map(render), ...catalog.references]
  if (includeNotes && sources.length)
    blocks.push(
      block('text', {
        heading: catalog.notes.length
          ? catalog.references.length
            ? '注释与参考文献'
            : '注释'
          : '参考文献',
        body: sources.join('\n'),
        scale: 'small',
        placement: 'full',
        referenceSection: true,
        origin: '本次所选材料的注释与题录',
      }),
    )
  return {
    blocks,
    notices: [...notices],
    references: sources,
    characters: blocks.reduce((n, b) => n + b.body.length + b.caption.length, 0),
  }
}
