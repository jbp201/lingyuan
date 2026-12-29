import { unzipSync } from 'fflate'
import { checkZip, fileLimit } from '../../ingest'
import type { ThesisHeading } from '../../model'
import { parseXml, word } from '../word-xml'
import { bodyFonts, standardMargins, validFormat, westernFonts, type Format } from './schema'

export interface Sample {
  format: Format
  fields: string[]
  warnings: string[]
}
const strictWord = 'http://purl.oclc.org/ooxml/wordprocessingml/main'
function part(bytes: Uint8Array, expected: string) {
  const xml = parseXml(bytes)
  const root = xml.documentElement
  if (root.localName !== expected || (root.namespaceURI !== word && root.namespaceURI !== strictWord))
    throw new Error('无法确认 Word 范例的部件类型，请核对文件。')
  return xml
}
function words(xml: Document, name: string) {
  return Array.from(xml.getElementsByTagNameNS(xml.documentElement.namespaceURI, name))
}
function child(node: Element | undefined, name: string) {
  if (!node) return
  return Array.from(node.children).find((e) => e.namespaceURI === node.namespaceURI && e.localName === name)
}
function val(node: Element | undefined, name = 'val') {
  return node?.getAttributeNS(node.namespaceURI, name) ?? ''
}
function numeric(value: string) {
  return /^\d+$/.test(value) ? Number(value) : NaN
}
function cm(value: string) {
  return Math.round((numeric(value) * 254) / 1440) / 100
}
const faces = new Map<string, ThesisHeading['font']>([
  ['宋体', '宋体'],
  ['simsun', '宋体'],
  ['黑体', '黑体'],
  ['simhei', '黑体'],
  ['楷体', '楷体'],
  ['kaiti', '楷体'],
  ['仿宋', '仿宋'],
  ['fangsong', '仿宋'],
  ['微软雅黑', '微软雅黑'],
  ['microsoft yahei', '微软雅黑'],
])
function flag(element: Element | undefined) {
  if (!element) return
  const value = val(element)
  if (['', '1', 'true', 'on'].includes(value)) return true
  if (['0', 'false', 'off'].includes(value)) return false
}

/** Collect only scalar formatting from explicitly named styles and section properties.
 * No text, relationship, field instruction, template identity or embedded part is retained. */
export function readSample(bytes: Uint8Array, base: Format): Sample {
  checkZip(bytes)
  const format: Format = structuredClone(base)
  const rules = format.rules
  const fields = new Map<string, string>()
  const warnings = new Set<string>()
  const seen = new Set<string>()
  const parts = unzipSync(bytes, {
    filter: (file) => {
      if (file.name !== 'word/styles.xml' && file.name !== 'word/document.xml') return false
      if (seen.has(file.name)) throw new Error('范例包含重复部件，请重新另存为 DOCX 后再试。')
      seen.add(file.name)
      if (file.originalSize > 12 * 1024 * 1024) {
        warnings.add(
          file.name.endsWith('styles.xml')
            ? '样式部件过大，已跳过样式。'
            : '正文部件过大，已跳过节和目录。',
        )
        return false
      }
      return true
    },
  })
  if (!seen.has('word/document.xml')) throw new Error('请选择含有 Word 正文的 DOCX 或 DOTX 范例。')
  function collect(label: string, run?: Element, paragraph?: Element, heading?: ThesisHeading) {
    const fonts = child(run, 'rFonts')
    const east = val(fonts, 'eastAsia').toLowerCase()
    const cn = faces.get(east)
    if (cn && (heading || cn !== '黑体')) {
      if (heading) heading.font = cn
      else if (cn !== '黑体' && bodyFonts.includes(cn)) format.font = cn
      fields.set(label + '中文字体', cn)
    } else if (east) warnings.add('部分字体不在可用范围，保留对应的当前设置。')
    const west = val(fonts, 'ascii') || val(fonts, 'hAnsi')
    const supported = westernFonts.find((f) => f.toLowerCase() === west.toLowerCase())
    if (!heading && supported) {
      rules.western = supported
      fields.set('西文字体', supported)
    }
    const points = numeric(val(child(run, 'sz'))) / 2
    if (points >= 8 && points <= (heading ? 36 : 30)) {
      if (heading) heading.points = points
      else format.points = points
      fields.set(label + '字号', points + ' 磅')
    }
    const space = child(paragraph, 'spacing')
    if (heading) {
      const bold = flag(child(run, 'b'))
      if (bold !== undefined) {
        heading.bold = bold
        fields.set(label + '字重', bold ? '加粗' : '常规')
      }
      const align = val(child(paragraph, 'jc'))
      if (['left', 'start', 'center'].includes(align)) {
        heading.align = align === 'center' ? 'center' : 'left'
        fields.set(label + '对齐', heading.align === 'center' ? '居中' : '左对齐')
      }
      for (const dir of ['before', 'after'] as const) {
        const number = numeric(val(space, dir)) / 20
        if (number >= 0 && number <= 72 && !val(space, dir + 'Lines')) {
          heading[dir] = number
          fields.set(label + (dir === 'before' ? '段前' : '段后'), number + ' 磅')
        }
      }
    } else {
      const mode = val(space, 'lineRule') || 'auto'
      for (const dir of ['before', 'after'] as const) {
        const number = numeric(val(space, dir)) / 20
        if (number >= 0 && number <= 72 && !val(space, dir + 'Lines')) {
          rules[dir === 'before' ? 'bodyBefore' : 'bodyAfter'] = number
          fields.set('正文' + (dir === 'before' ? '段前' : '段后'), number + ' 磅')
        }
      }
      const line = numeric(val(space, 'line'))
      if (mode === 'exact' && line / 20 >= 8 && line / 20 <= 80) {
        rules.fixedLine = line / 20
        fields.set('正文行距', '固定 ' + rules.fixedLine + ' 磅')
      } else if (mode === 'auto' && line / 240 >= 0.8 && line / 240 <= 4) {
        delete rules.fixedLine
        format.lineSpacing = Math.round((line / 240) * 1000) / 1000
        fields.set('正文行距', format.lineSpacing + ' 倍')
      }
      const indent = child(paragraph, 'ind')
      const chars = numeric(val(indent, 'firstLineChars'))
      const width = numeric(val(indent, 'firstLine'))
      if (
        chars === 0 ||
        chars === 200 ||
        (!Number.isFinite(chars) && (width === 0 || width === format.points * 40))
      ) {
        format.indent = Number.isFinite(chars) ? !!chars : !!width
        fields.set('正文首行', format.indent ? '缩进两字符' : '不缩进')
      }
    }
  }
  if (parts['word/styles.xml']) {
    const styles = part(parts['word/styles.xml'], 'styles')
    const defaults = words(styles, 'docDefaults')[0]
    collect(
      '正文',
      child(child(defaults, 'rPrDefault'), 'rPr'),
      child(child(defaults, 'pPrDefault'), 'pPr'),
    )
    for (const style of words(styles, 'style')) {
      if (val(style, 'type') !== 'paragraph') continue
      const name = val(child(style, 'name')).replace(/\s+/g, '').toLowerCase()
      const styleId = val(style, 'styleId').toLowerCase()
      const level = styleId.match(/^heading([123])$/)?.[1] ?? name.match(/^(?:heading|标题)([123])$/)?.[1]
      const body =
        styleId === 'normal' ||
        name === 'normal' ||
        name === '正文' ||
        val(style, 'default') === '1' ||
        styleId === 'thesistext'
      if (body || level)
        collect(
          level ? ['一级标题', '二级标题', '三级标题'][Number(level) - 1] : '正文',
          child(style, 'rPr'),
          child(style, 'pPr'),
          level ? rules.headings[Number(level) - 1] : undefined,
        )
    }
  }
  if (parts['word/document.xml']) {
    const document = part(parts['word/document.xml'], 'document')
    const sections = words(document, 'sectPr').filter((section) =>
      ['pPr', 'body'].includes(section.parentElement?.localName ?? ''),
    )
    const page = sections.at(-1)
    const size = child(page, 'pgSz')
    if (size && (Math.abs(cm(val(size, 'w')) - 21) > 0.1 || Math.abs(cm(val(size, 'h')) - 29.7) > 0.1))
      warnings.add('范例末节纸张非 A4 纵向。本方案仍使用 A4 纵向。')
    const margins = child(page, 'pgMar')
    if (margins) {
      const measured = standardMargins(format.margins)
      const sides = ['top', 'bottom', 'left', 'right'] as const
      const values = sides.map((k) => cm(val(margins, k)))
      if (values.every((n) => n >= 0.5 && n <= 8)) {
        sides.forEach((k, i) => (measured[k] = values[i]))
        for (const side of ['header', 'footer'] as const) {
          const distance = cm(val(margins, side))
          const limit = side === 'header' ? measured.top : measured.bottom
          measured[side] = distance >= 0 && distance <= limit ? distance : Math.min(measured[side], limit)
        }
        rules.margins = measured
        fields.set('末节上下左右边距', values.join(' / ') + ' 厘米')
      }
    }
    const numbers = sections.map((s) => child(s, 'pgNumType'))
    const roman = numbers
      .slice(0, -1)
      .map((n) => val(n, 'fmt'))
      .find((fmt) => fmt === 'upperRoman' || fmt === 'lowerRoman')
    if (roman) {
      rules.frontNumbers = roman
      fields.set('前置页码', roman === 'upperRoman' ? '大写罗马数字' : '小写罗马数字')
    }
    const first = numbers
      .slice()
      .reverse()
      .find((n) => ['', 'decimal'].includes(val(n, 'fmt')) && !!val(n, 'start'))
    const start = numeric(val(first, 'start'))
    if (start >= 1 && start <= 9999) {
      rules.mainStart = start
      fields.set('阿拉伯数字起始页', String(start))
    }
    const instructions = [
      ...words(document, 'instrText').map((node) => node.textContent || ''),
      ...words(document, 'fldSimple').map((node) => val(node, 'instr')),
    ]
    for (const instruction of instructions) {
      const range = instruction.match(/^\s*TOC\s+[\s\S]*?\\o\s+"?1-([1-3])(?:"|\s|$)/i)
      if (range) {
        rules.depth = Number(range[1]) as 1 | 2 | 3
        format.contents = true
        fields.set('自动目录', range[1] + ' 级')
        break
      }
    }
  }
  if (!fields.size) throw new Error('未识别到支持的样式或节设置。请按校方说明手动填写。')
  if (!validFormat(format)) throw new Error('范例格式超出可用范围，请检查当前方案。')
  return {
    format,
    fields: [...fields].map(([name, value]) => name + ' · ' + value),
    warnings: [...warnings],
  }
}
export async function fromFile(file: File, format: Format) {
  if (!/\.(docx|dotx)$/i.test(file.name) || file.size > fileLimit)
    throw new Error('请选取 50 MB 以内的 DOCX 或 DOTX 本机范例。')
  return readSample(new Uint8Array(await file.arrayBuffer()), format)
}
