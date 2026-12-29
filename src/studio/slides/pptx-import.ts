import { unzipSync, strFromU8 } from 'fflate'
import type { Deck, Slide, SlideLayout, SlideTheme, Figure } from '../model'
import { budget, readFigure } from '../media'
import { themes, layouts } from './outline'
import { chartGrid } from './read-chart'
import { formulaSource } from '../documents/read-math'
import { math } from '../documents/word-xml'
import { gridText } from './data'

const nodes = (element: Document | Element, name: string) =>
  Array.from(element.getElementsByTagNameNS('*', name))
function separator(raw: string | undefined, fallback: string) {
  if (!raw || raw.length > 128) return fallback
  try {
    const value = decodeURIComponent(raw)
    return /^[ \t　]{0,12}[:：｜|][ \t　]{0,12}$/.test(value) ? value : fallback
  } catch {
    return fallback
  }
}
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

function restoreEquations(doc: Document) {
  const native = 'http://schemas.microsoft.com/office/drawing/2010/main'
  const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main'
  for (const alternate of nodes(doc, 'AlternateContent')) {
    const active = nodes(alternate, 'Choice').find(
      (part) => part.getElementsByTagNameNS(native, 'm').length,
    )
    if (active) alternate.replaceWith(...Array.from(active.childNodes))
  }
  for (const region of Array.from(doc.getElementsByTagNameNS(native, 'm'))) {
    const display = region.getElementsByTagNameNS(math, 'oMathPara').length > 0
    const delimiter = display ? '$$' : '$'
    const raw = Array.from(region.getElementsByTagNameNS(math, 'oMath')).map(formulaSource).join(' ')
    const run = doc.createElementNS(drawing, 'a:r')
    const text = doc.createElementNS(drawing, 'a:t')
    text.textContent = delimiter + raw + delimiter
    run.append(text)
    region.replaceWith(run)
  }
}

export async function readDeck(bytes: Uint8Array): Promise<Deck> {
  const data = unzipSync(bytes, {
    filter: (entry) =>
      /^ppt\/(?:charts\/chart\d+\.xml|media\/[^/]+\.(?:png|jpeg|jpg|gif|webp)|presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:slide\d+\.xml|_rels\/slide\d+\.xml\.rels)|notesSlides\/notesSlide\d+\.xml)$/i.test(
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
    restoreEquations(slideDoc)
    const shapes = nodes(slideDoc, 'sp')
    const lines: string[] = []
    let title = '',
      subtitle = '',
      lastColumn = '',
      kicker = '',
      source = '',
      lastRole = ''
    let pageTheme: SlideTheme | undefined, build: Slide['build']
    let coverArt: Slide['coverArt']
    let structured: string | undefined
    let layout: SlideLayout = slides.length === 0 ? 'cover' : 'bullets'
    for (const shape of shapes) {
      const name = nodes(shape, 'cNvPr')[0]?.getAttribute('name') ?? ''
      const [brand, role, design, palette, , sequence, base, , column, encoded, picture, split] =
        name.split('|')
      const value = shapeText(shape)
      if (brand === 'Lingyuan') {
        if (Object.hasOwn(themes, base)) {
          theme = base as SlideTheme
          if (base !== palette && Object.hasOwn(themes, palette)) pageTheme = palette as SlideTheme
        } else if (Object.hasOwn(themes, palette)) theme = palette as SlideTheme
        if (sequence === 'each' || sequence === 'pairs') build = sequence
        if (picture === 'fit' || picture === 'split' || picture === 'backdrop') coverArt = picture
        if (Object.hasOwn(layouts, design)) layout = design as SlideLayout
        if (!value || role === 'art') continue
        if (column === '2' && lastColumn === '1' && split === 'two') lines.push('')
        if (column === '1' || column === '2') lastColumn = column
        if (role === 'title') title = value
        else if (role === 'subtitle') subtitle = value
        else if (role === 'kicker') kicker = value
        else if (role === 'source') source = value
        else if (role === 'value' && lastRole === 'metric' && lines.length)
          lines[lines.length - 1] += separator(encoded, '：') + value
        else if (role === 'detail' && lines.length) {
          lines[lines.length - 1] += separator(encoded, '｜') + value
        } else lines.push(value)
        lastRole = role
      } else if (value) {
        const placeholder = nodes(shape, 'ph')[0]?.getAttribute('type')
        if (['dt', 'sldNum', 'ftr', 'hdr'].includes(placeholder ?? '')) continue
        if (!title && (placeholder === 'title' || placeholder === 'ctrTitle')) title = value
        else if (!subtitle && placeholder === 'subTitle') subtitle = value
        else lines.push(value)
      }
    }
    const original = shapes.some((shape) =>
      nodes(shape, 'cNvPr')[0]?.getAttribute('name')?.startsWith('Lingyuan|'),
    )
    if (!title && !original) title = lines.shift() ?? ''
    const rel = references(xml(data['ppt/slides/_rels/slide' + id + '.xml.rels']))
    const frame = nodes(slideDoc, 'graphicFrame')
    for (const group of frame) {
      const grid = nodes(group, 'tbl')[0]
      const chart = nodes(group, 'chart')[0]
      if (grid) {
        const rows = nodes(grid, 'tr')
          .map((tr) => nodes(tr, 'tc').map(shapeText))
          .filter((r) => r.length)
        if (rows.length > 1 && rows[0].length > 1 && frame.length === 1 && !lines.length) {
          structured = gridText({ header: rows[0], rows: rows.slice(1) })
          layout = 'table'
        } else lines.push(...rows.map((r) => r.join(' · ')))
      } else if (chart) {
        const rid =
          chart.getAttribute('r:id') ||
          Array.from(chart.attributes).find((a) => a.localName === 'id')?.value ||
          ''
        const name = rel.get(rid)?.match(/(?:^|\/)(chart\d+\.xml)$/i)?.[1]
        const doc = name ? xml(data['ppt/charts/' + name]) : undefined
        const objectName = nodes(group, 'cNvPr')[0]?.getAttribute('name') || ''
        let label = ''
        if (objectName.startsWith('Lingyuan|')) {
          try {
            label = decodeURIComponent(objectName.split('|')[7] || '')
          } catch {
            label = ''
          }
        }
        const model = doc ? chartGrid(doc, label) : undefined
        if (model && frame.length === 1 && !lines.length) {
          structured = model.body
          layout = model.layout
        } else if (model) lines.push(model.body)
        else lines.push('〔此图表没有可导入的标准数据缓存，请核对原件。〕')
      }
    }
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
        if (!structured && !(original && layout === 'cover')) layout = 'image'
      } catch {
        /* Unsupported image data must not discard the text of this slide. */
      }
    }
    slides.push({
      title,
      subtitle: subtitle || undefined,
      coverArt: layout === 'cover' && image ? coverArt : undefined,
      body: structured ?? lines.join('\n'),
      layout,
      notes,
      image,
      theme: pageTheme,
      build,
      source: source || undefined,
      kicker: kicker || undefined,
    })
  }
  if (!slides.length) throw new Error('文件没有可编辑的幻灯片。')
  return { kind: 'slides', slides, theme, active: 0 }
}
