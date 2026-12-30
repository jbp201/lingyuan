import { chartDecimals, chartFormat, type ChartData } from './data'
import { hasDesign } from './themes/catalog'
import { officeTheme, darkSceneMapping } from './themes/native'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { nativeSlide, nativeLayout, type PageSpec, type ReusableSlots } from './pptx-native'

const chart = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
const direct = (parent: Element, name: string) =>
  Array.from(parent.children).filter((child) => child.localName === name)
function edit(raw: Uint8Array, change: (doc: Document) => void) {
  const doc = new DOMParser().parseFromString(strFromU8(raw), 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('演示页 XML 未能完整生成，请检查标题和图表文字。')
  change(doc)
  return strToU8(new XMLSerializer().serializeToString(doc))
}

function chartOrder(doc: Document) {
  for (const name of ['lineChart', 'barChart']) {
    for (const graph of Array.from(doc.getElementsByTagNameNS(chart, name))) {
      const line = name === 'lineChart'
      // These are 2D plots: a third, unreferenced series axis is only valid in 3D.
      for (const extra of direct(graph, 'axId').slice(2)) extra.remove()
      if (line && !direct(graph, 'grouping').length) {
        const grouping = doc.createElementNS(chart, 'c:grouping')
        grouping.setAttribute('val', 'standard')
        graph.prepend(grouping)
      }
      for (const series of direct(graph, 'ser')) {
        // Our charts have one category column. Use a single-level cached
        // string reference so spreadsheet and presentation readers agree.
        const category = direct(series, 'cat')[0]
        const ref = category && direct(category, 'multiLvlStrRef')[0]
        const cache = ref && direct(ref, 'multiLvlStrCache')[0]
        const levels = cache && direct(cache, 'lvl')
        if (ref && cache && levels?.length === 1) {
          const simple = doc.createElementNS(chart, 'c:strRef')
          const strings = doc.createElementNS(chart, 'c:strCache')
          simple.append(...direct(ref, 'f'))
          strings.append(...direct(cache, 'ptCount'), ...direct(levels[0], 'pt'))
          simple.append(strings)
          ref.replaceWith(simple)
        }
        if (line) for (const inverted of direct(series, 'invertIfNegative')) inverted.remove()
        const labels = direct(series, 'dLbls')[0]
        if (labels) {
          for (const key of ['marker', 'dPt'])
            for (const child of direct(series, key)) series.insertBefore(child, labels)
        }
      }
    }
  }
}

export type ChartSpec = ChartData & { font?: string }
function chartSheet(bytes: Uint8Array, chart: ChartSpec) {
  const files = unzipSync(bytes)
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const header = chart.category || '类别'
  const table = 'xl/tables/table1.xml',
    strings = 'xl/sharedStrings.xml'
  if (files[table])
    files[table] = edit(files[table], (doc) => {
      const root = doc.documentElement
      root.setAttribute(
        'ref',
        'A1:' + String.fromCharCode(65 + chart.series.length) + (chart.labels.length + 1),
      )
      doc.getElementsByTagNameNS(ns, 'tableColumn')[0]?.setAttribute('name', header)
    })
  if (files[strings])
    files[strings] = edit(files[strings], (doc) => {
      const first = doc.getElementsByTagNameNS(ns, 't')[0]
      if (first && !first.textContent) first.textContent = header
    })
  const style = 'xl/styles.xml',
    sheet = 'xl/worksheets/sheet1.xml'
  const incomplete = () => Error('图表和内嵌数据表无法逐格对应，请核对数据后再导出。')
  if (files[style] && files[sheet]) {
    let percent = 0
    files[style] = edit(files[style], (doc) => {
      for (const font of Array.from(doc.getElementsByTagNameNS(ns, 'font'))) {
        direct(font, 'name')[0]?.setAttribute('val', chart.font || 'Microsoft YaHei')
        const size = direct(font, 'sz')[0]
        if (size && Number(size.getAttribute('val')) < 11) size.setAttribute('val', '11')
      }
      // Embedded workbooks produced by PptxGenJS may omit both the named Normal
      // style and its base records. Keep existing style IDs stable when present.
      const order = ['cellStyleXfs', 'cellXfs', 'cellStyles', 'dxfs', 'tableStyles', 'colors', 'extLst']
      const ensure = (name: string) => {
        const existing = doc.getElementsByTagNameNS(ns, name)[0]
        if (existing) return existing
        const result = doc.createElementNS(ns, name)
        const after = Array.from(doc.documentElement.children).find(
          (node) => order.indexOf(node.localName) > order.indexOf(name),
        )
        doc.documentElement.insertBefore(result, after || null)
        return result
      }
      const make = (code: string, cell = true) => {
        const xf = doc.createElementNS(ns, 'xf')
        xf.setAttribute('numFmtId', code)
        for (const name of ['fontId', 'fillId', 'borderId']) xf.setAttribute(name, '0')
        if (cell) xf.setAttribute('xfId', '0')
        if (code !== '0') xf.setAttribute('applyNumberFormat', '1')
        return xf
      }
      const bases = ensure('cellStyleXfs')
      const formats = ensure('cellXfs')
      const styles = ensure('cellStyles')
      if (!bases.childElementCount) bases.append(make('0', false))
      if (!formats.childElementCount) formats.append(make('0'))
      if (
        !direct(styles, 'cellStyle').some(
          (item) => item.getAttribute('builtinId') === '0' || item.getAttribute('name') === 'Normal',
        )
      ) {
        const normal = doc.createElementNS(ns, 'cellStyle')
        normal.setAttribute('name', 'Normal')
        normal.setAttribute('builtinId', '0')
        normal.setAttribute('xfId', '0')
        styles.append(normal)
      }
      if (chart.percent) {
        percent = formats.childElementCount
        let code = '10'
        if (chartDecimals(chart) > 2) {
          let numberFormats = doc.getElementsByTagNameNS(ns, 'numFmts')[0]
          if (!numberFormats) {
            numberFormats = doc.createElementNS(ns, 'numFmts')
            doc.documentElement.prepend(numberFormats)
          }
          const custom = doc.createElementNS(ns, 'numFmt')
          code = String(
            Math.max(
              163,
              ...direct(numberFormats, 'numFmt').map((f) => Number(f.getAttribute('numFmtId')) || 0),
            ) + 1,
          )
          custom.setAttribute('numFmtId', code)
          custom.setAttribute('formatCode', chartFormat(chart))
          numberFormats.append(custom)
          numberFormats.setAttribute('count', String(numberFormats.childElementCount))
        }
        formats.append(make(code))
      }
      for (const node of [bases, formats, styles])
        node.setAttribute('count', String(node.childElementCount))
    })
    files[sheet] = edit(files[sheet], (doc) => {
      // PptxGenJS 4.0.1 can emit <v/> for zero in an embedded workbook
      // even though the chart's own cache says 0. Restore only known zeros
      // in generated value cells. A genuinely missing point stays missing.
      const values = new Map<string, number>()
      for (const [i, s] of chart.series.entries()) {
        if (s.values.length !== chart.labels.length) throw incomplete()
        for (const [j, v] of s.values.entries()) values.set(String.fromCharCode(66 + i) + (j + 2), v)
      }
      for (const c of doc.getElementsByTagNameNS(ns, 'c')) {
        const ref = c.getAttribute('r') || ''
        const expected = values.get(ref)
        if (expected === undefined) continue
        const node = direct(c, 'v')[0]
        if (
          !node ||
          !Number.isFinite(expected) ||
          direct(c, 'f').length ||
          (c.hasAttribute('t') && c.getAttribute('t') !== 'n')
        )
          throw incomplete()
        if (!node.textContent?.trim() && expected === 0) node.textContent = '0'
        if (!node.textContent?.trim() || Number(node.textContent) !== expected) throw incomplete()
        if (chart.percent) c.setAttribute('s', String(percent))
        values.delete(ref)
      }
      if (values.size) throw incomplete()
      const data = doc.getElementsByTagNameNS(ns, 'sheetData')[0]
      if (!data) return
      const el = (name: string, attrs: Record<string, string | number> = {}) => {
        const node = doc.createElementNS(ns, name)
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
        return node
      }
      if (!doc.getElementsByTagNameNS(ns, 'cols').length) {
        const cols = el('cols')
        const cells = [
          [header, ...chart.labels],
          ...chart.series.map((s) => [s.name, ...s.values.map((v) => String(v))]),
        ]
        for (const [i, values] of cells.entries()) {
          const width = Math.min(
            63,
            Math.max(
              i ? 16 : 20,
              ...values.map((value) => value.replace(/[^\x00-\x7f]/g, 'xx').length + 3),
            ),
          )
          cols.append(el('col', { min: i + 1, max: i + 1, width, customWidth: 1 }))
        }
        data.before(cols)
      }
      // Keep provenance outside the referenced table and all plotted ranges.
      // Treat even formula-looking source strings as literal text.
      const r = chart.labels.length + 3
      const row = el('row', { r }),
        cell = el('c', { r: 'A' + r, t: 'inlineStr' }),
        literal = el('is'),
        text = el('t')
      text.textContent = chart.source?.trim()
        ? '数据来源　' + chart.source.trim()
        : '数据来自本页输入，原始来源未注明。'
      literal.append(text)
      cell.append(literal)
      row.append(cell)
      data.append(row)
      doc
        .getElementsByTagNameNS(ns, 'dimension')[0]
        ?.setAttribute('ref', 'A1:' + String.fromCharCode(65 + chart.series.length) + r)
    })
  } else throw incomplete()
  return zipSync(files, { level: 3 })
}

/** PptxGenJS 4.0.1 emits the notes master after the slide list and some series elements out of
 * schema order. Normalise just those generated parts, preserving every workbook and native shape. */
export async function officeOrder(
  bytes: Uint8Array,
  formulas = false,
  charts: ChartSpec[] = [],
  specs: PageSpec[] = [],
) {
  const files = unzipSync(bytes)
  const name = 'ppt/presentation.xml'
  const palette = specs[0]?.deckTheme
  const themePath = 'ppt/theme/theme1.xml'
  if (palette && hasDesign(palette) && files[themePath])
    files[themePath] = edit(files[themePath], (doc) => officeTheme(doc, palette))
  files[name] = edit(files[name], (doc) => {
    const root = doc.documentElement
    const notes = direct(root, 'notesMasterIdLst')[0]
    const pages = direct(root, 'sldIdLst')[0]
    if (notes && pages) root.insertBefore(notes, pages)
  })
  const reusable = new Map<string, ReusableSlots>()
  specs.forEach((spec, i) => {
    const file = 'slide' + (i + 1) + '.xml'
    const rel = files['ppt/slides/_rels/' + file + '.rels']
    const layout = rel && strFromU8(rel).match(/slideLayouts\/(slideLayout\d+\.xml)/)?.[1]
    const key = 'ppt/slides/' + file
    if (!layout || !files[key] || !files['ppt/slideLayouts/' + layout])
      throw new Error('第 ' + (i + 1) + ' 页缺少对应的演示版式。')
    const slots: ReusableSlots = reusable.get(layout) ?? new Map()
    reusable.set(layout, slots)
    files[key] = edit(files[key], (doc) => {
      nativeSlide(doc, spec, slots)
      if (spec.theme) darkSceneMapping(doc, spec.theme, spec.items)
    })
  })
  for (const [layout, slots] of reusable) {
    const key = 'ppt/slideLayouts/' + layout
    files[key] = edit(files[key], (doc) => nativeLayout(doc, slots))
  }
  const types = '[Content_Types].xml'
  files[types] = edit(files[types], (doc) => {
    for (const item of direct(doc.documentElement, 'Override')) {
      const path = item.getAttribute('PartName')?.replace(/^\//, '')
      if (path && !files[path]) item.remove()
    }
  })
  for (const key of Object.keys(files))
    if (/^ppt\/charts\/chart\d+\.xml$/.test(key)) files[key] = edit(files[key], chartOrder)
  const sheets = Object.keys(files)
    .filter((k) => /^ppt\/embeddings\/Microsoft_Excel_Worksheet\d+\.xlsx$/.test(k))
    .sort((a, b) => Number(a.match(/(\d+)\.xlsx$/)?.[1]) - Number(b.match(/(\d+)\.xlsx$/)?.[1]))
  if (charts.length && sheets.length !== charts.length)
    throw Error('演示中的图表与内嵌工作簿数量不符，未生成文件。')
  if (charts.length)
    sheets.forEach((key, i) => {
      files[key] = chartSheet(files[key], charts[i])
    })
  if (formulas) {
    const { insertMath } = await import('./pptx-math')
    for (const key of Object.keys(files))
      if (/^ppt\/slides\/slide\d+\.xml$/.test(key)) files[key] = edit(files[key], insertMath)
  }
  return zipSync(files, { level: 3 })
}
