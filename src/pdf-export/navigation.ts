import { PDFHexString, PDFName, type PDFRef } from 'pdf-lib'
import type { Book, Surface } from './paper'

export type Target = { page: Surface; top: number }
export type Bookmark = Target & { title: string; level: number }
type Item = Bookmark & { ref: PDFRef; children: Item[] }
const destination = ({ page, top }: Target) => [
  page.page.ref,
  'XYZ',
  null,
  Math.min(page.height, page.height - top + 10),
  null,
]

/** Link only to pages in this file. Source Markdown links stay visible as text. */
export function linkTo(from: Target & { height: number }, left: number, width: number, to: Target) {
  const page = from.page.page
  const ctx = page.doc.context
  const y = from.page.height - from.top
  page.node.addAnnot(
    ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [left, y - from.height, left + width, y],
        Border: [0, 0, 0],
        Dest: destination(to),
      }),
    ),
  )
}

export function outline(book: Book, entries: Bookmark[]) {
  if (!entries.length) return
  const { context: ctx, catalog } = book.pdf
  const root = ctx.nextRef()
  const roots: Item[] = []
  const parents: Item[] = []
  for (const entry of entries) {
    const item = {
      ...entry,
      level: Math.min(6, Math.max(1, Math.floor(entry.level) || 1)),
      ref: ctx.nextRef(),
      children: [],
    }
    while (parents.length && parents.at(-1)!.level >= item.level) parents.pop()
    const siblings = parents.at(-1)?.children ?? roots
    siblings.push(item)
    parents.push(item)
  }
  function connect(items: Item[], parent: PDFRef): number {
    let count = 0
    for (const [i, item] of items.entries()) {
      const descendants = connect(item.children, item.ref)
      count += descendants + 1
      const title = item.title
        .replace(/<\/?su[bp]>|\*\*|__/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
      ctx.assign(
        item.ref,
        ctx.obj({
          Title: PDFHexString.fromText(title || String(i + 1)),
          Parent: parent,
          Dest: destination(item),
          Prev: items[i - 1]?.ref,
          Next: items[i + 1]?.ref,
          First: item.children[0]?.ref,
          Last: item.children.at(-1)?.ref,
          Count: descendants || undefined,
        }),
      )
    }
    return count
  }
  const count = connect(roots, root)
  ctx.assign(
    root,
    ctx.obj({ Type: 'Outlines', First: roots[0].ref, Last: roots.at(-1)!.ref, Count: count }),
  )
  catalog.set(PDFName.of('Outlines'), root)
}
