import mammoth from 'mammoth'
import { exactBuffer } from '../ingest'
import { budget, figureKey, readFigure } from '../media'
import { blankPaper, type Figure, type Paper } from '../model'

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof Element)) return ''
  const text = Array.from(node.childNodes, inline).join('')
  switch (node.tagName) {
    case 'BR':
      return '\n'
    case 'STRONG':
    case 'B':
      return '**' + text + '**'
    case 'EM':
    case 'I':
      return '*' + text + '*'
    case 'DEL':
    case 'S':
      return '~~' + text + '~~'
    case 'CODE':
      return '`' + text + '`'
    case 'A': {
      const url = node.getAttribute('href') ?? ''
      return /^https?:\/\//i.test(url) ? '[' + text + '](' + url + ')' : text
    }
    case 'IMG': {
      const caption = (node.getAttribute('alt') || '原文图片').replace(/[\[\]\n]/g, '')
      const key = node.getAttribute('src')?.replace(/^about:blank#/, '')
      return key?.startsWith('lyfig-') ? '\n\n![' + caption + '](' + key + ')\n\n' : '〔' + caption + '〕'
    }
    case 'SCRIPT':
    case 'STYLE':
    case 'IFRAME':
      return ''
    default:
      return text
  }
}

function tableText(table: Element): string {
  const rows = Array.from(table.querySelectorAll('tr'), (row) =>
    Array.from(row.children, (c) => inline(c).replace(/\|/g, '\\|').replaceAll('\n', '<br>')),
  )
  if (!rows.length || !rows[0]?.length) return ''
  rows.splice(
    1,
    0,
    rows[0].map(() => '---'),
  )
  return rows.map((line) => '| ' + line.join(' | ') + ' |').join('\n')
}

function block(element: Element): string {
  const name = element.tagName
  if (name === 'TABLE') return tableText(element)
  if (name === 'OL' || name === 'UL') {
    return Array.from(element.children, (li, i) => (name === 'UL' ? '- ' : i + 1 + '. ') + inline(li)).join(
      '\n',
    )
  }
  const text = inline(element)
  if (/^H[1-6]$/.test(name)) return '#'.repeat(Number(name.slice(1))) + ' ' + text
  if (name === 'BLOCKQUOTE') return '> ' + text
  if (name === 'PRE') return '```\n' + element.textContent + '\n```'
  return text
}

/** Import a working text copy. Mammoth HTML never enters the live DOM. */
export async function readWord(bytes: Uint8Array): Promise<Paper> {
  const figures: Record<string, Figure> = {}
  const result = await mammoth.convertToHtml(
    { arrayBuffer: exactBuffer(bytes) },
    {
      externalFileAccess: false,
      includeEmbeddedStyleMap: false,
      convertImage: mammoth.images.imgElement(async (image) => {
        try {
          const picture = await readFigure(
            new Uint8Array(await image.readAsArrayBuffer()),
            image.contentType,
          )
          budget(Object.values(figures), picture)
          const key = figureKey()
          figures[key] = picture
          return { src: 'about:blank#' + key }
        } catch {
          return { src: 'about:blank' }
        }
      }),
      styleMap: [
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='标题'] => h1:fresh",
        ...[1, 2, 3, 4].map((n) => "p[style-name='标题 " + n + "'] => h" + n + ':fresh'),
      ],
    },
  )
  const dom = new DOMParser().parseFromString(result.value, 'text/html')
  const text = Array.from(dom.body.children, block).filter(Boolean).join('\n\n')
  if (!text.trim()) throw new Error('没有提取到正文。若是扫描件，请导入 PDF 阅读。')
  return { ...blankPaper(text), figures }
}
