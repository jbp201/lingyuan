import type { Piece } from './typography'
import { containsEquation } from './math-text'

const p = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const a = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const children = (parent: Element, local: string) =>
  Array.from(parent.children).filter((el) => el.localName === local)
const one = (parent: Element | Document, tag: string) => parent.getElementsByTagNameNS('*', tag)[0]
function make(doc: Document, kind: 'p' | 'a', name: string, attrs: Record<string, string | number> = {}) {
  const node = doc.createElementNS(kind === 'a' ? a : p, kind + ':' + name)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
  return node
}
function setText(node: Element, value: string) {
  node.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
  node.textContent = value
}

export interface PageSpec {
  theme?: string
  deckTheme?: string
  font?: string
  items: Piece[]
  ink: string
  number: number
}

/** Map the preview's soft line breaks back onto the *original* paragraph.
 * Keeping spaces in a:t and using a:br means the outline reader can recover
 * the original body, while edits in PowerPoint still operate on one object. */
function lineRuns(doc: Document, body: Element, piece: Piece) {
  const rows = piece.rows
  if (!rows?.length || piece.clipped || !piece.value || containsEquation(piece.value)) return
  const paragraphs = children(body, 'p')
  if (rows.length <= paragraphs.length) return
  let row = 0
  const plan: { run: Element; text: string[] }[] = []
  for (const para of paragraphs) {
    const runs = children(para, 'r')
    if (runs.length !== 1) return
    const raw = one(runs[0], 't')?.textContent ?? ''
    const blocks: string[] = []
    let offset = 0
    if (!raw.trim()) {
      row++
      continue
    }
    while (offset < raw.length) {
      const line = rows[row++]
      if (!line) return
      const index = raw.indexOf(line, offset)
      if (index < 0 || raw.slice(offset, index).trim()) return
      let end = index + line.length
      while (end < raw.length && /\s/.test(raw[end])) end++
      blocks.push(raw.slice(offset, end))
      offset = end
    }
    if (blocks.length > 1) plan.push({ run: runs[0], text: blocks })
  }
  if (row !== rows.length) return
  for (const { run, text } of plan) {
    const block = doc.createDocumentFragment()
    text.forEach((line, i) => {
      if (i) {
        const wrap = make(doc, 'a', 'br')
        const style = one(run, 'rPr')
        if (style) wrap.append(style.cloneNode(true))
        block.append(wrap)
      }
      const next = run.cloneNode(true) as Element
      setText(one(next, 't'), line)
      block.append(next)
    })
    run.replaceWith(block)
  }
}

function addBullet(doc: Document, para: Element, color: string, font = 'Microsoft YaHei') {
  let prop = children(para, 'pPr')[0]
  if (!prop) {
    prop = make(doc, 'a', 'pPr')
    para.prepend(prop)
  }
  prop.setAttribute('marL', String(38 * 9525))
  prop.setAttribute('indent', String(-32 * 9525))
  for (const child of Array.from(prop.children)) if (child.localName.startsWith('bu')) child.remove()
  const paint = make(doc, 'a', 'buClr')
  paint.append(make(doc, 'a', 'srgbClr', { val: color.slice(1) }))
  const tail = Array.from(prop.children).find((el) => ['tabLst', 'defRPr', 'extLst'].includes(el.localName))
  for (const element of [
    paint,
    make(doc, 'a', 'buSzPct', { val: 110000 }),
    make(doc, 'a', 'buFont', { typeface: font }),
    make(doc, 'a', 'buChar', { char: '•' }),
  ])
    prop.insertBefore(element, tail ?? null)
}

function folio(doc: Document, shape: Element, page: number) {
  const run = one(shape, 'r')
  if (!run) return
  const field = make(doc, 'a', 'fld', {
    id: '{00000000-0000-4000-A000-' + String(page).padStart(12, '0') + '}',
    type: 'slidenum',
  })
  const properties = one(run, 'rPr')
  if (properties) field.append(properties.cloneNode(true))
  const value = make(doc, 'a', 't')
  value.textContent = String(page)
  field.append(value)
  run.replaceWith(field)
}

const slots = {
  title: ['title', 0],
  subtitle: ['subTitle', 1],
  source: ['ftr', 2],
  kicker: ['body', 3],
  folio: ['sldNum', 4],
} as const
type Slot = keyof typeof slots
export type ReusableSlots = Map<Slot, Element>
function placeholder(doc: Document, shape: Element, role: Slot, roles: ReusableSlots) {
  const options = one(shape, 'nvPr')
  if (!options) return
  const [type, idx] = slots[role]
  options.append(make(doc, 'p', 'ph', { type, idx }))
  if (!roles.has(role)) {
    const sample = shape.cloneNode(true) as Element
    const name = one(sample, 'cNvPr')
    name.setAttribute(
      'name',
      { title: '标题', subtitle: '副标题', source: '来源', kicker: '章节', folio: '页码' }[role],
    )
    name.setAttribute('id', String(idx + 2))
    const body = one(sample, 'txBody')
    const line = children(body, 'p')[0]
    for (const other of children(body, 'p').slice(1)) other.remove()
    if (line) {
      for (const node of Array.from(line.children))
        if (!['pPr', 'endParaRPr'].includes(node.localName)) node.remove()
    }
    roles.set(role, sample)
  }
}

export function nativeLayout(doc: Document, items: ReusableSlots) {
  const tree = one(doc, 'spTree')
  if (!tree) return
  for (const item of items.values()) tree.append(doc.importNode(item, true))
}

export function nativeSlide(doc: Document, { items, ink, number, font }: PageSpec, roles: ReusableSlots) {
  for (const kind of ['sp', 'pic']) {
    for (const shape of Array.from(doc.getElementsByTagNameNS(p, kind))) {
      const title = one(shape, 'cNvPr')?.getAttribute('name')?.split('|')
      if (!title || title[0] !== 'Lingyuan') continue
      const piece = items[Number(title[4])]
      if (!piece) continue
      if (piece.crop && kind === 'pic') {
        const fill = one(shape, 'blipFill')
        const x = Math.round(piece.crop.x * 100000),
          y = Math.round(piece.crop.y * 100000)
        const rect = make(doc, 'a', 'srcRect', { l: x, r: x, t: y, b: y })
        children(fill, 'srcRect').forEach((e) => e.remove())
        fill.insertBefore(rect, children(fill, 'stretch')[0] ?? null)
        continue
      }
      if (piece.fade !== undefined) {
        const fill = one(shape, 'solidFill')
        if (fill) {
          const shade = make(doc, 'a', 'gradFill', { rotWithShape: 0 })
          const list = make(doc, 'a', 'gsLst')
          for (const pos of [0, Math.round(piece.fade * 100000), 100000]) {
            const stop = make(doc, 'a', 'gs', { pos })
            const color = make(doc, 'a', 'srgbClr', { val: piece.color.slice(1) })
            color.append(
              make(doc, 'a', 'alpha', {
                val: pos === 100000 ? 0 : Math.round((piece.opacity ?? 1) * 100000),
              }),
            )
            stop.append(color)
            list.append(stop)
          }
          shade.append(list, make(doc, 'a', 'lin', { ang: 0, scaled: 0 }))
          fill.replaceWith(shade)
        }
      }
      if (piece.shape !== 'text') continue
      const body = one(shape, 'txBody')
      if (!body) continue
      if (piece.folio) folio(doc, shape, number)
      if (piece.bullet) for (const para of children(body, 'p')) addBullet(doc, para, ink, font)
      lineRuns(doc, body, piece)
      const slot = piece.folio ? 'folio' : piece.role
      if (slot && Object.hasOwn(slots, slot)) placeholder(doc, shape, slot as Slot, roles)
    }
  }
}
