import { renderToString } from 'katex'
import { formulaTree, type MathPart } from '../documents/office-math'
import { formulaMessage, type Equation } from '../documents/typesetting'
import { math, xmlSpace } from '../documents/word-xml'
import { formulaFragments } from './math-text'
import type { Deck } from '../model'
import { slideLayout } from './layout'

const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const office2010 = 'http://schemas.microsoft.com/office/drawing/2010/main'
const compatibility = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const xmlns = 'http://www.w3.org/2000/xmlns/'

function expression(doc: Document, eq: Equation, format: Element | undefined) {
  const parts = formulaTree(eq, renderToString)
  const tag = (name: string) => doc.createElementNS(math, 'm:' + name)
  const setting = (name: string, value: string | number) => {
    const node = tag(name)
    node.setAttributeNS(math, 'm:val', String(value))
    return node
  }
  function convert(part: MathPart): Element {
    if (part.kind === 'prop') return setting(part.tag, part.value)
    if (part.kind === 'box') {
      const parent = tag(part.tag)
      parent.append(...part.children.map(convert))
      return parent
    }
    const run = tag('r')
    const { text, normalText, script, style } = part.options
    const properties = tag('rPr')
    if (normalText) properties.append(setting('nor', 1))
    if (script)
      properties.append(
        setting(
          'scr',
          script === 'doubleStruck' ? 'double-struck' : script === 'sansSerif' ? 'sans-serif' : script,
        ),
      )
    if (style)
      properties.append(setting('sty', { plain: 'p', italic: 'i', bold: 'b', boldItalic: 'bi' }[style]))
    if (properties.children.length) run.append(properties)
    const font = format?.cloneNode(true) as Element | undefined
    if (font) {
      for (const latin of Array.from(font.getElementsByTagNameNS(drawing, 'latin')))
        latin.setAttribute('typeface', 'Cambria Math')
      run.append(font)
    }
    const t = tag('t')
    t.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
    t.textContent = text
    run.append(t)
    return run
  }
  const content = tag('oMath')
  content.append(...parts.map(convert))
  const zone = doc.createElementNS(office2010, 'a14:m')
  if (eq.display) {
    const group = tag('oMathPara')
    const opts = tag('oMathParaPr')
    opts.append(setting('jc', 'centerGroup'))
    group.append(opts, content)
    zone.append(group)
  } else zone.append(content)
  return zone
}

// Following Office Drawing Extensions, the primary shape is an Office 2010+ math zone.
// Readers without this extension receive a second editable text shape with the source.
export function insertMath(doc: Document) {
  for (const original of Array.from(doc.getElementsByTagNameNS(presentation, 'sp'))) {
    const shape = original.cloneNode(true) as Element
    let changed = false
    for (const node of Array.from(shape.getElementsByTagNameNS(drawing, 'r'))) {
      const text = node.getElementsByTagNameNS(drawing, 't')[0]
      if (!text?.textContent) continue
      const atoms = formulaFragments(text.textContent)
      if (atoms.length === 1 && typeof atoms[0] === 'string') continue
      const pieces = atoms.map((part) => {
        if (typeof part !== 'string') {
          try {
            const native = expression(doc, part, node.getElementsByTagNameNS(drawing, 'rPr')[0])
            changed = true
            return native
          } catch {
            /* The export dialog lists these exact expressions. Retain the full editable source. */
          }
        }
        const plain = node.cloneNode(true) as Element
        plain.getElementsByTagNameNS(drawing, 't')[0].textContent =
          typeof part === 'string' ? part : part.raw
        return plain
      })
      node.replaceWith(...pieces)
    }
    if (!changed) continue
    const alternate = doc.createElementNS(compatibility, 'mc:AlternateContent')
    const choice = doc.createElementNS(compatibility, 'mc:Choice')
    choice.setAttributeNS(xmlns, 'xmlns:a14', office2010)
    choice.setAttribute('Requires', 'a14')
    choice.append(shape)
    const fallback = doc.createElementNS(compatibility, 'mc:Fallback')
    alternate.append(choice, fallback)
    original.replaceWith(alternate)
    fallback.append(original)
  }
}

export function mathReport(deck: Deck) {
  let count = 0
  const warnings: { page: number; source: string; reason: string }[] = []
  deck.slides.forEach((slide, i) => {
    for (const piece of slideLayout(slide, deck.theme, i + 1, deck.slides.length)) {
      const content = piece.table
        ? piece.table.grid.rows.flat().concat(piece.table.grid.header)
        : piece.shape === 'text'
          ? [piece.value || '']
          : []
      for (const value of content)
        for (const eq of formulaFragments(value)) {
          if (typeof eq === 'string') continue
          try {
            if (piece.table) throw new Error('表格单元格保留公式源码。')
            formulaTree(eq, renderToString)
            count++
          } catch (error) {
            const message = formulaMessage(error)
            warnings.push({ page: i, source: eq.raw, reason: message })
          }
        }
    }
  })
  return { count, warnings }
}
