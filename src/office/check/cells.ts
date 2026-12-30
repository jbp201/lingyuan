import { all, child, children, first, Invalid, Package, textRuns } from './parts'
import { isPercentFormat } from '../../studio/sheets/percent'

export interface ExportCell {
  formula?: string
  value?: string | number | boolean
  error: boolean
  format?: string
}
export const sameValue = (a: ExportCell['value'], b: ExportCell['value']) =>
  typeof a === 'string' && typeof b === 'string'
    ? a.replace(/\r\n?/g, '\n') === b.replace(/\r\n?/g, '\n')
    : a === b

const builtins: Record<number, string> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  14: 'mm-dd-yy',
  22: 'm/d/yy h:mm',
  49: '@',
}
function formats(pkg: Package) {
  if (!pkg.has('xl/styles.xml')) return []
  const doc = pkg.xml('xl/styles.xml')
  const lookup = new Map(
    all(doc, 'numFmt').map((n) => [n.getAttribute('numFmtId'), n.getAttribute('formatCode') ?? '']),
  )
  const xf = first(doc, 'cellXfs')
  return xf
    ? children(xf, 'xf').map((f) => {
        const id = f.getAttribute('numFmtId') ?? '0'
        return lookup.get(id) ?? builtins[Number(id)]
      })
    : []
}

/** Read native cell types, formulas and cached results directly. Loading a
 * spreadsheet through an editor may recalculate or coerce the missing cells
 * this check is meant to find, especially zeros and leading-zero text. */
export class BookCells {
  readonly names: string[]
  private readonly paths: string[]
  private readonly strings: string[]
  private readonly codes: (string | undefined)[]
  constructor(private readonly pkg: Package) {
    const part = 'xl/workbook.xml'
    const root = pkg.main(part)
    const sheets = all(root, 'sheet')
    const links = pkg.links(part)
    this.names = sheets.map((node) => node.getAttribute('name') ?? '')
    this.paths = sheets.map((node) => {
      const id = Array.from(node.attributes).find((attr) => attr.localName === 'id')?.value
      const path = id && links.get(id)
      if (!path || !path.startsWith('xl/worksheets/')) throw new Invalid()
      return path
    })
    this.strings = pkg.has('xl/sharedStrings.xml')
      ? all(pkg.xml('xl/sharedStrings.xml'), 'si').map(textRuns)
      : []
    this.codes = formats(pkg)
  }
  sheet(index: number) {
    const doc = this.pkg.xml(this.paths[index])
    const cells = new Map<string, ExportCell>()
    for (const cell of all(doc, 'c')) {
      const key = cell.getAttribute('r') || ''
      if (!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(key) || cells.has(key)) throw new Invalid()
      const type = cell.getAttribute('t') || 'n'
      const raw = child(cell, 'v')?.textContent
      let value: ExportCell['value']
      if (type === 'inlineStr') value = textRuns(cell)
      else if (raw != null) {
        if (type === 's') {
          if (!/^\d+$/.test(raw) || Number(raw) >= this.strings.length) throw new Invalid()
          value = this.strings[Number(raw)]
        } else if (type === 'str' || type === 'd') value = raw
        else if (type === 'b' && /^[01]$/.test(raw)) value = raw === '1'
        else if (type === 'n' && raw.trim() && Number.isFinite(Number(raw))) value = Number(raw)
      }
      const format = this.codes[Number(cell.getAttribute('s') ?? 0)]
      const formula = child(cell, 'f')?.textContent ?? undefined
      cells.set(key, { value, formula, error: type === 'e', format })
    }
    const pane = first(doc, 'pane')
    const frozen = pane?.getAttribute('state') === 'frozen' && Number(pane.getAttribute('ySplit')) >= 1
    const tall = all(doc, 'row')
      .filter((row) => Number(row.getAttribute('ht')) >= 409)
      .map((row) => Number(row.getAttribute('r')) - 1)
    return { cells, frozen, tall }
  }
}
export const percentCell = (cell: ExportCell) => isPercentFormat(cell.format)
