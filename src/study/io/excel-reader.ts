import { unzipSync } from 'fflate'
import { checkZip } from '../../studio/ingest'
import { checkDimensions, maxCells, maxCols, parseAddress } from '../../studio/sheets/delimited'
import { grid, type Line, type SheetReader } from './tables'

const children = (node: Element | undefined, name: string) =>
  node ? Array.from(node.children).filter((item) => item.localName === name) : []
const one = (node: Element | undefined, name: string) => children(node, name)[0]
const hidden = (node: Element) => ['1', 'true'].includes(node.getAttribute('hidden') || '')
const invalid = () => new Error('工作簿内容不完整或格式不受支持，请另存为标准 XLSX 或 TSV 后再试。')

function xml(bytes: Uint8Array | undefined, root: string) {
  if (!bytes) throw invalid()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw invalid()
  }
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) throw invalid()
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.documentElement.localName !== root || doc.getElementsByTagNameNS('*', 'parsererror').length)
    throw invalid()
  return doc.documentElement
}

// Read only the XML parts used by visible worksheet cells. No drawing, object, link,
// macro, calculation chain or embedded document is opened.
function partsOf(bytes: Uint8Array) {
  checkZip(bytes)
  let expanded = 0
  const seen = new Set<string>()
  const keep =
    /^(?:\[Content_Types\]\.xml|xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[\w.-]+\.xml))$/
  try {
    return unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (/(?:^|\/)\.\.(?:\/|$)|[\\\0]|^(?:\/|[a-z]:)|vbaProject\.bin$/i.test(name) || seen.has(name))
          throw invalid()
        seen.add(name)
        if (!keep.test(name)) return false
        expanded += originalSize
        if (originalSize > 24 * 1024 * 1024 || expanded > 48 * 1024 * 1024)
          throw new Error('工作表文字较多，请将所需的列另存为 TSV 或分成多份。')
        return true
      },
    })
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('工作表文字')) throw error
    throw invalid()
  }
}

function plainText(node?: Element) {
  if (!node) return ''
  return Array.from(node.children)
    .map((child) => {
      if (child.localName === 't') return child.textContent || ''
      return child.localName === 'r' ? one(child, 't')?.textContent || '' : ''
    })
    .join('')
}

function widths(bytes?: Uint8Array) {
  if (!bytes) return []
  const styles = xml(bytes, 'styleSheet')
  const formats = new Map<string, number>()
  for (const item of children(one(styles, 'numFmts'), 'numFmt')) {
    const code = item.getAttribute('formatCode') || ''
    const number = item.getAttribute('numFmtId')
    if (number && /^0{2,32}$/.test(code)) formats.set(number, code.length)
  }
  return children(one(styles, 'cellXfs'), 'xf').map(
    (xf) => formats.get(xf.getAttribute('numFmtId') || '') || 0,
  )
}

function worksheet(bytes: Uint8Array, strings: string[], padding: number[]) {
  const sheet = xml(bytes, 'worksheet')
  const rows: Line[] = []
  const skip = new Set<number>()
  for (const col of children(one(sheet, 'cols'), 'col')) {
    if (!hidden(col)) continue
    const first = Math.max(1, Number(col.getAttribute('min')))
    const last = Math.min(maxCols, Number(col.getAttribute('max')))
    for (let i = first; i <= last; i++) skip.add(i - 1)
  }
  let previous = 0,
    formulas = 0,
    missing = 0,
    total = 0,
    hiddenRows = 0
  for (const source of children(one(sheet, 'sheetData'), 'row')) {
    const row = source.hasAttribute('r') ? Number(source.getAttribute('r')) : previous + 1
    if (!Number.isSafeInteger(row) || row <= previous) throw invalid()
    previous = row
    checkDimensions(row, 0, total)
    if (hidden(source)) {
      hiddenRows++
      continue
    }
    const line: Line = { row, values: [] }
    let next = 0
    for (const cell of children(source, 'c')) {
      const location = cell.getAttribute('r')
      const addr = location ? parseAddress(location) : [row - 1, next]
      if (!addr || addr[0] + 1 !== row || addr[1] < next) throw invalid()
      const i = addr[1]
      next = i + 1
      checkDimensions(row, next, ++total)
      if (skip.has(i)) continue
      const type = cell.getAttribute('t')
      const cached = one(cell, 'v')?.textContent
      const formula = !!one(cell, 'f')
      if (formula) formulas++
      if ((formula && !cached) || type === 'e') {
        if (!line.problems) line.problems = new Map()
        line.problems.set(
          i,
          type === 'e' ? '是错误值，请先在表格软件中修正。' : '没有公式结果，请先重新计算并保存。',
        )
        missing++
        continue
      }
      const raw = cached ?? ''
      let value: string
      if (type === 's') {
        if (!/^\d+$/u.test(raw) || Number(raw) >= strings.length) throw invalid()
        value = strings[Number(raw)]
      } else if (type === 'inlineStr' && !formula) value = plainText(one(cell, 'is'))
      else if (type === 'b') value = raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : raw
      else {
        const pad = padding[Number(cell.getAttribute('s') || '0')]
        value = pad && (!type || type === 'n') && /^\d+$/.test(raw) ? raw.padStart(pad, '0') : raw
      }
      line.values[i] = value
    }
    rows.push(line)
  }
  const notes = ['数值按存储值读取，简单补零格式会保留。请核对日期和百分比。']
  if (formulas) notes.push(formulas + ' 个公式仅读已保存的结果。')
  if (missing) notes.push(missing + ' 个单元格缺少结果或有错误，使用这些列时请先修正。')
  if (hiddenRows || skip.size) notes.push('已跳过隐藏行和隐藏列。')
  return grid(rows, notes)
}

export function excelReader(bytes: Uint8Array): SheetReader {
  const files = partsOf(bytes)
  const types = xml(files['[Content_Types].xml'], 'Types')
  if (
    !children(types, 'Override').some(
      (item) =>
        item.getAttribute('PartName') === '/xl/workbook.xml' &&
        item.getAttribute('ContentType') ===
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
    )
  )
    throw invalid()
  const book = xml(files['xl/workbook.xml'], 'workbook')
  const rels = xml(files['xl/_rels/workbook.xml.rels'], 'Relationships')
  const links = new Map<string, string>()
  for (const rel of children(rels, 'Relationship')) {
    if (!rel.getAttribute('Type')?.endsWith('/worksheet') || rel.getAttribute('TargetMode') === 'External')
      continue
    const id = rel.getAttribute('Id')
    const target = (rel.getAttribute('Target') || '').replace(/^(?:\/xl\/|\.\/)/, '')
    if (!id || links.has(id) || !/^worksheets\/[\w.-]+\.xml$/.test(target)) throw invalid()
    links.set(id, 'xl/' + target)
  }
  const visible = children(one(book, 'sheets'), 'sheet').filter(
    (s) => !s.getAttribute('state') || s.getAttribute('state') === 'visible',
  )
  if (!visible.length) throw new Error('没有找到可读取的可见工作表。')
  if (visible.length > 48) throw new Error('可见工作表超过 48 张，请先拆分工作簿。')
  const sheets = visible.map((sheet, i) => {
    const id = Array.from(sheet.attributes).find((attr) => attr.localName === 'id')?.value
    const part = id && links.get(id)
    if (!part || !files[part]) throw invalid()
    return { name: sheet.getAttribute('name') || '工作表 ' + (i + 1), part }
  })
  const collection = files['xl/sharedStrings.xml']
  const shared = collection ? children(xml(collection, 'sst'), 'si') : []
  if (shared.length > maxCells) throw invalid()
  const strings = shared.map(plainText)
  const padding = widths(files['xl/styles.xml'])
  return {
    names: sheets.map((sheet) => sheet.name),
    load(index) {
      if (!sheets[index]) throw invalid()
      return worksheet(files[sheets[index].part], strings, padding)
    },
  }
}
