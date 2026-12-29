import mammoth from 'mammoth'
import { exactBuffer, checkZip } from '../ingest'
import { prepareIncomingWord, reviewFromWord } from './review/read-comments'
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
  if (/^H[1-6]$/.test(name))
    return '#'.repeat(Number(name.slice(1))) + ' ' + text.replace(/^\*\*(.+)\*\*$/, '$1')
  if (name === 'BLOCKQUOTE') return '> ' + text
  if (name === 'PRE') return '```\n' + element.textContent + '\n```'
  return text
}

/** Import a working text copy. Mammoth HTML never enters the live DOM. */
export async function readWord(bytes: Uint8Array): Promise<Paper> {
  checkZip(bytes)
  const incoming = prepareIncomingWord(bytes)
  const figures: Record<string, Figure> = {}
  const result = await mammoth.convertToHtml(
    { arrayBuffer: exactBuffer(incoming.bytes) },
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
        'p.ThesisText => p:fresh',
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='标题'] => h1:fresh",
        ...[1, 2, 3, 4, 5].flatMap((n) => {
          const mapped = n + (incoming.hasTitle ? 1 : 0)
          return [
            'p.Heading' + n,
            "p[style-name='标题 " + n + "']",
            "p[style-name='Heading " + n + "']",
          ].map((style) => style + ' => h' + mapped + ':fresh')
        }),
      ],
    },
  )
  const dom = new DOMParser().parseFromString(result.value, 'text/html')
  const text = [...Array.from(dom.body.children, block), ...incoming.notes].filter(Boolean).join('\n\n')
  const review = reviewFromWord(incoming.threads, text)
  if (!text.trim() && !review) throw new Error('没有提取到正文。若是扫描件，请导入 PDF 阅读。')
  return { ...blankPaper(text), figures, review }
}
