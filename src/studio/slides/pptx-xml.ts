import type { ChartData } from './data'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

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

function chartSheet(bytes: Uint8Array, chart: ChartData) {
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
  if (files[style] && files[sheet]) {
    let percent = 0
    files[style] = edit(files[style], (doc) => {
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
        formats.append(make('10'))
      }
      for (const node of [bases, formats, styles])
        node.setAttribute('count', String(node.childElementCount))
    })
    if (chart.percent)
      files[sheet] = edit(files[sheet], (doc) => {
        for (const c of Array.from(doc.getElementsByTagNameNS(ns, 'c'))) {
          if (!c.hasAttribute('t') && /^[B-E]\d+$/.test(c.getAttribute('r') || ''))
            c.setAttribute('s', String(percent))
        }
      })
  }
  return zipSync(files, { level: 3 })
}

/** PptxGenJS 4.0.1 emits the notes master after the slide list and some series elements out of
 * schema order. Normalise just those generated parts, preserving every workbook and native shape. */
export async function officeOrder(bytes: Uint8Array, formulas = false, charts: ChartData[] = []) {
  const files = unzipSync(bytes)
  const name = 'ppt/presentation.xml'
  files[name] = edit(files[name], (doc) => {
    const root = doc.documentElement
    const notes = direct(root, 'notesMasterIdLst')[0]
    const pages = direct(root, 'sldIdLst')[0]
    if (notes && pages) root.insertBefore(notes, pages)
  })
  for (const key of Object.keys(files))
    if (/^ppt\/charts\/chart\d+\.xml$/.test(key)) files[key] = edit(files[key], chartOrder)
  const sheets = Object.keys(files)
    .filter((k) => /^ppt\/embeddings\/Microsoft_Excel_Worksheet\d+\.xlsx$/.test(k))
    .sort((a, b) => Number(a.match(/(\d+)\.xlsx$/)?.[1]) - Number(b.match(/(\d+)\.xlsx$/)?.[1]))
  if (sheets.length === charts.length)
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
