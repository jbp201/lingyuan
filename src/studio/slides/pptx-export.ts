import PptxGenJS from 'pptxgenjs'
import type { Deck } from '../model'
import { slideLayout } from './layout'

export async function writeDeck(title: string, deck: Deck): Promise<Uint8Array> {
  const ppt = new PptxGenJS()
  ppt.layout = 'LAYOUT_WIDE'
  ppt.title = title
  ppt.author = '灵元'
  ppt.theme = { headFontFace: 'Microsoft YaHei', bodyFontFace: 'Microsoft YaHei' }
  deck.slides.forEach((slide, index) => {
    const page = ppt.addSlide()
    const items = slideLayout(slide, deck.theme, index + 1, deck.slides.length)
    items.forEach((piece, item) => {
      const color = piece.color.slice(1)
      const pos = { x: piece.x / 96, y: piece.y / 96, w: piece.w / 96, h: piece.h / 96 }
      const objectName = ['Lingyuan', piece.role ?? 'art', slide.layout, deck.theme, item].join('|')
      if (piece.shape === 'image') {
        page.addImage({ ...pos, objectName, data: piece.value })
      } else if (piece.shape === 'text') {
        page.addText(piece.value ?? '', {
          ...pos,
          objectName,
          bold: !!piece.bold,
          fontFace: 'Microsoft YaHei',
          color,
          fontSize: (piece.size ?? 28) * 0.75,
          margin: 0,
          valign: 'middle',
          fit: 'shrink',
          paraSpaceAfter: 0,
        })
      } else {
        page.addShape(piece.shape === 'ellipse' ? ppt.ShapeType.ellipse : ppt.ShapeType.rect, {
          ...pos,
          objectName,
          line: { transparency: 100 },
          fill: { color },
        })
      }
    })
    if (slide.notes) page.addNotes(slide.notes)
  })
  const result = await ppt.write({ outputType: 'uint8array', compression: true })
  if (result instanceof Uint8Array) return result
  if (result instanceof ArrayBuffer) return new Uint8Array(result)
  if (result instanceof Blob) return new Uint8Array(await result.arrayBuffer())
  throw new Error('演示文件打包失败，请重试。')
}
