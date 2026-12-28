import { unzipSync, strFromU8 } from 'fflate'
import type { Deck, Slide, SlideLayout, SlideTheme, Figure } from '../model'
import { budget, readFigure } from '../media'
import { themes, layouts } from './outline'

const nodes = (element: Document | Element, name: string) =>
  Array.from(element.getElementsByTagNameNS('*', name))
function shapeText(shape: Element): string {
  return nodes(shape, 'p')
    .map((p) =>
      nodes(p, 't')
        .map((t) => t.textContent)
        .join(''),
    )
    .join('\n')
    .trim()
}
function xml(raw?: Uint8Array) {
  if (!raw) return undefined
  const text = strFromU8(raw)
  if (/<!DOCTYPE/i.test(text)) throw new Error('演示文档含不支持的外部实体声明。')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('演示页数据损坏。')
  return doc
}
function references(doc: Document | undefined) {
  const map = new Map<string, string>()
  if (doc)
    for (const rel of nodes(doc, 'Relationship')) {
      map.set(rel.getAttribute('Id') || '', rel.getAttribute('Target') || '')
    }
  return map
}

export async function readDeck(bytes: Uint8Array): Promise<Deck> {
  const data = unzipSync(bytes, {
    filter: (entry) =>
      /^ppt\/(?:media\/[^/]+\.(?:png|jpeg|jpg|gif|webp)|presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:slide\d+\.xml|_rels\/slide\d+\.xml\.rels)|notesSlides\/notesSlide\d+\.xml)$/i.test(
        entry.name,
      ),
  })
  const presentation = xml(data['ppt/presentation.xml'])
  const links = references(xml(data['ppt/_rels/presentation.xml.rels']))
  if (!presentation) throw new Error('文件缺少演示文稿索引。')
  const ids = nodes(presentation, 'sldId')
    .map((node) => links.get(node.getAttribute('r:id') || '')?.match(/slide(\d+)\.xml$/)?.[1])
    .filter(Boolean)
  if (!ids.length || ids.length > 300) throw new Error('未找到演示页，或页数超过 300 页。')
  const slides: Slide[] = []
  let theme: SlideTheme = 'iris'
  for (const id of ids) {
    const slideDoc = xml(data['ppt/slides/slide' + id + '.xml'])
    if (!slideDoc) continue
    const shapes = nodes(slideDoc, 'sp')
    const lines: string[] = []
    let title = ''
    let layout: SlideLayout = slides.length === 0 ? 'cover' : 'bullets'
    for (const shape of shapes) {
      const name = nodes(shape, 'cNvPr')[0]?.getAttribute('name') ?? ''
      const [brand, role, design, palette] = name.split('|')
      const value = shapeText(shape)
      if (brand === 'Lingyuan') {
        if (Object.hasOwn(themes, palette)) theme = palette as SlideTheme
        if (Object.hasOwn(layouts, design)) layout = design as SlideLayout
        if (!value || role === 'art') continue
        if (role === 'title') title = value
        else if (role === 'value' && lines.length) lines[lines.length - 1] += '：' + value
        else lines.push(value)
      } else if (value) {
        const placeholder = nodes(shape, 'ph')[0]?.getAttribute('type')
        if (['dt', 'sldNum', 'ftr', 'hdr'].includes(placeholder ?? '')) continue
        if (!title && (placeholder === 'title' || placeholder === 'ctrTitle')) title = value
        else lines.push(value)
      }
    }
    const original = shapes.some((shape) =>
      nodes(shape, 'cNvPr')[0]?.getAttribute('name')?.startsWith('Lingyuan|'),
    )
    if (!title && !original) title = lines.shift() ?? ''
    for (const row of nodes(slideDoc, 'tr')) {
      const parts = nodes(row, 'tc').map(shapeText)
      if (parts.length) lines.push(parts.join(' · '))
    }
    const rel = references(xml(data['ppt/slides/_rels/slide' + id + '.xml.rels']))
    const noteId = [...rel.values()]
      .find((value) => /notesSlide\d+\.xml$/.test(value))
      ?.match(/notesSlide(\d+)\.xml$/)?.[1]
    const noteDoc = noteId ? xml(data['ppt/notesSlides/notesSlide' + noteId + '.xml']) : undefined
    const notes = noteDoc
      ? nodes(noteDoc, 'sp')
          .filter((sp) => nodes(sp, 'ph')[0]?.getAttribute('type') === 'body')
          .map(shapeText)
          .join('\n')
      : ''
    let image: Figure | undefined
    const pictures = nodes(slideDoc, 'pic')
      .map((node) => {
        const box = nodes(node, 'ext').find((ext) => ext.hasAttribute('cx'))
        const key = nodes(node, 'blip')[0]?.getAttribute('r:embed') || ''
        return {
          size: Number(box?.getAttribute('cx')) * Number(box?.getAttribute('cy')),
          name: rel.get(key)?.split('/').at(-1),
        }
      })
      .sort((a, b) => b.size - a.size)
    const filename = pictures[0]?.name
    const picture = filename ? data['ppt/media/' + filename] : undefined
    if (filename && picture) {
      try {
        const next = await readFigure(picture, 'image/' + filename.split('.').at(-1))
        budget(
          slides.map((s) => s.image),
          next,
        )
        image = next
        layout = 'image'
      } catch {
        /* Unsupported image data must not discard the text of this slide. */
      }
    }
    slides.push({ title, body: lines.join('\n'), layout, notes, image })
  }
  if (!slides.length) throw new Error('文件没有可编辑的幻灯片。')
  return { kind: 'slides', slides, theme, active: 0 }
}
