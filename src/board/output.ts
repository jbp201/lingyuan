import type { BoardData, BoardProps, Bounds, DiagramNode } from './contracts'
import { palettes } from './palette'
import { units } from './model'

export type Format = 'svg' | 'png' | 'json' | 'markdown' | 'document' | 'slides'
export const formats: Record<Format, string> = {
  svg: 'SVG 矢量图',
  png: 'PNG 图片',
  json: '可编辑白板',
  markdown: 'Markdown 大纲',
  document: '插入新文稿',
  slides: '插入新演示',
}
const svgNS = 'http://www.w3.org/2000/svg'

/** Only serialise elements constructed by our renderer. Imported markup is never parsed or inserted. */
export function sceneSvg(art: SVGGElement, bounds: Bounds, data: BoardData, transparent: boolean) {
  const canvas = document.createElementNS(svgNS, 'svg')
  const { x, y, w, h } = bounds
  canvas.setAttribute('viewBox', [x, y, w, h].join(' '))
  canvas.setAttribute('width', String(Math.ceil(w)))
  canvas.setAttribute('height', String(Math.ceil(h)))
  const title = document.createElementNS(svgNS, 'title')
  title.textContent = data.title
  canvas.append(title)
  if (!transparent) {
    const paper = document.createElementNS(svgNS, 'rect')
    for (const [name, value] of Object.entries({
      x,
      y,
      width: w,
      height: h,
      fill: palettes[data.theme].paper,
    }))
      paper.setAttribute(name, String(value))
    canvas.append(paper)
  }
  const group = art.cloneNode(true) as SVGGElement
  group.removeAttribute('style')
  for (const control of group.querySelectorAll('[data-interaction]')) control.remove()
  for (const element of group.querySelectorAll('*')) {
    if (!['g', 'text', 'rect', 'path', 'polygon', 'ellipse', 'circle'].includes(element.localName))
      throw new Error('图形包含未支持的元素。')
    for (const attr of [...element.attributes]) {
      if (attr.name.startsWith('data-')) element.removeAttribute(attr.name)
      else if (/^(?:on|style$|href$|xlink:href)/i.test(attr.name) || /url\s*\(/i.test(attr.value))
        throw new Error('图形元素不允许附带脚本或外链。')
    }
  }
  canvas.append(group)
  return new XMLSerializer().serializeToString(canvas)
}

export async function raster(svg: string, b: Bounds, density: number) {
  const scale = Math.min(density, 6800 / b.w, 6800 / b.h, Math.sqrt(12_000_000 / (b.w * b.h)))
  const canvas = document.createElement('canvas')
  const width = (canvas.width = Math.max(1, Math.round(b.w * scale)))
  const height = (canvas.height = Math.max(1, Math.round(b.h * scale)))
  const image = new Image()
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('此图在本机无法转换为图片，请改用 SVG。'))
      image.src = url
    })
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('没有可用的图片画布。')
    ctx.drawImage(image, 0, 0, width, height)
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!png) throw new Error('无法生成图片，请降低分辨率。')
    return new Uint8Array(await png.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = 0
    canvas.height = 0
  }
}

const singleLine = (text: string) =>
  text
    .replace(/[\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
export function asMarkdown(data: BoardData): string {
  const lines = ['# ' + singleLine(data.title), '']
  const children = new Map<string, DiagramNode[]>(),
    map = new Map(data.nodes.map((n) => [n.id, n]))
  const visited = new Set<string>(),
    hasParent = new Set<string>()
  for (const edge of data.edges) {
    if (!children.has(edge.from)) children.set(edge.from, [])
    children.get(edge.from)!.push(map.get(edge.to)!)
    hasParent.add(edge.to)
  }
  function append(item: DiagramNode, depth: number) {
    if (visited.has(item.id)) return
    visited.add(item.id)
    const detail = item.detail ? ' | ' + singleLine(item.detail) : ''
    const task =
      item.span && data.layout === 'gantt'
        ? ' | 第 ' +
          item.span.start +
          ' ' +
          units[data.calendar.unit] +
          '起 · ' +
          item.span.duration +
          ' ' +
          units[data.calendar.unit] +
          ' · ' +
          item.span.progress +
          '%'
        : ''
    lines.push('  '.repeat(depth) + '- ' + singleLine(item.label) + detail + task)
    for (const child of children.get(item.id) || []) append(child, depth + 1)
  }
  for (const item of data.nodes) if (!hasParent.has(item.id)) append(item, 0)
  for (const item of data.nodes) append(item, 0)
  if (data.edges.length || data.groups.length || data.layout === 'gantt')
    lines.push('', '<!-- lingyuan-connections -->')
  if (data.layout === 'gantt') lines.push('', '项目起点　' + data.calendar.origin)
  if (data.groups.length) {
    lines.push('', '## 分组', '')
    for (const group of data.groups)
      lines.push(
        '- ' +
          singleLine(group.label) +
          '　' +
          data.nodes
            .filter((n) => n.group === group.id)
            .map((n) => singleLine(n.label))
            .join('、'),
      )
  }
  if (data.edges.length) {
    lines.push('', '## 连接关系', '')
    for (const e of data.edges) {
      const arrow = e.arrow === 'both' ? ' ↔ ' : e.arrow === 'none' ? ' — ' : ' → '
      lines.push(
        '- ' +
          singleLine(map.get(e.from)!.label) +
          arrow +
          singleLine(map.get(e.to)!.label) +
          (e.label ? '　' + singleLine(e.label) : ''),
      )
    }
  }
  return lines.join('\n') + '\n'
}

interface Options {
  api: BoardProps
  data: BoardData
  art: SVGGElement
  bounds: Bounds
  format: Format
  transparent: boolean
  density: number
}
export async function exportBoard({ api, data, art, bounds, format, transparent, density }: Options) {
  const filename =
    data.title
      .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '-')
      .trim()
      .slice(0, 115)
      .replace(/[. ]+$/, '') || '灵元图解'
  const encode = (text: string) => new TextEncoder().encode(text)
  const save = async (ext: string, mime: string, bytes: Uint8Array) => {
    if (!api.saveFile) throw new Error('当前平台没有可用的保存入口。')
    await api.saveFile(filename + '.' + ext, mime, bytes)
  }
  if (format === 'json') return save('lyboard', 'application/json', encode(JSON.stringify(data, null, 2)))
  if (format === 'markdown') return save('md', 'text/markdown;charset=utf-8', encode(asMarkdown(data)))
  const external = format === 'svg' || format === 'png'
  const svg = sceneSvg(art, bounds, data, external && transparent)
  if (format === 'svg') return save('svg', 'image/svg+xml', encode(svg))
  const png = await raster(svg, bounds, external ? density : 2)
  if (format === 'png') return save('png', 'image/png', png)
  if (!api.openStudio) throw new Error('未连接办公区。')
  const [{ createWork }, { readFigure, figureKey }, { blankPaper }] = await Promise.all([
    import('../studio/library'),
    import('../studio/media'),
    import('../studio/model'),
  ])
  const image = await readFigure(png, 'image/png')
  const title = data.title
  const key = figureKey()
  const cleanTitle = singleLine(title).replace(/[\[\]]/g, '')
  const notes = asMarkdown(data).replace('<!-- lingyuan-connections -->', '')
  const item =
    format === 'document'
      ? await createWork(
          title,
          {
            ...blankPaper(
              '# ' +
                cleanTitle +
                '\n\n![' +
                cleanTitle +
                '](' +
                key +
                ')\n\n图 1　' +
                cleanTitle +
                '\n\n## 图示说明\n\n' +
                notes.split('\n').slice(2).join('\n'),
              'paper',
            ),
            figures: { [key]: image },
          },
          api.scope,
        )
      : await createWork(
          title,
          {
            kind: 'slides',
            active: 0,
            theme:
              data.theme === 'midnight'
                ? 'night'
                : data.theme === 'forest'
                  ? 'forest'
                  : data.theme === 'ocean'
                    ? 'ocean'
                    : 'iris',
            slides: [{ title, body: '', layout: 'image', notes, image }],
          },
          api.scope,
        )
  api.openStudio({ kind: item.kind, itemId: item.id })
}
