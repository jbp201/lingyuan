import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { attr, word, words } from '../../documents/word-xml'
import { exactBuffer } from '../../ingest'
import { errorText } from '../../model'
import { fillText, type WordTemplate } from '../word-merge'
import type { Entry } from './roster'

const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const child = (node: Element | undefined, key: string) =>
  node && Array.from(node.children).find((el) => el.namespaceURI === word && el.localName === key)
const val = (el?: Element, key = 'val') => (el ? attr(el, key) : '')
const flag = (node: Element | undefined) => node && !/^(?:false|0|off|none)$/.test(val(node))
const hex = (s: string) => (/^[0-9a-f]{6}$/i.test(s) ? '#' + s : undefined)

// Only preview small embedded raster images of known dimensions. Never
// insert XML into the DOM, use a document URL, or fetch linked images.
function raster(data?: Uint8Array) {
  if (!data || data.length < 24 || data.length > 3_000_000) return
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const ok = (w: number, h: number) => w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= 9_000_000
  if (
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(12) === 0x49484452
  )
    return ok(view.getUint32(16), view.getUint32(20)) ? 'image/png' : undefined
  if (view.getUint16(0) !== 0xffd8) return
  for (let i = 2; i + 9 < data.length && data[i] === 255;) {
    const size = view.getUint16(i + 2)
    if (size < 2 || i + size + 2 > data.length) return
    if ([0xc0, 0xc1, 0xc2].includes(data[i + 1]))
      return ok(view.getUint16(i + 7), view.getUint16(i + 5)) ? 'image/jpeg' : undefined
    i += 2 + size
  }
}
function Picture({ data, width }: { data?: Uint8Array; width: number }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const type = raster(data)
    if (!type || !data) return
    const local = URL.createObjectURL(new Blob([exactBuffer(data)], { type }))
    setUrl(local)
    return () => URL.revokeObjectURL(local)
  }, [data])
  return url ? (
    <img
      src={url}
      alt="模板内嵌图片"
      style={{ width: width ? Math.min(100, Math.max(4, (width * 100) / 5943600)) + '%' : undefined }}
    />
  ) : (
    <span>〔图片〕</span>
  )
}

function runStyle(run: Element): CSSProperties {
  const props = child(run, 'rPr')
  if (!props) return {}
  const size = Number(val(child(props, 'sz')))
  return {
    fontWeight: flag(child(props, 'b')) ? 'bold' : undefined,
    fontStyle: flag(child(props, 'i')) ? 'italic' : undefined,
    textDecoration: flag(child(props, 'u')) ? 'underline' : undefined,
    color: hex(val(child(props, 'color'))),
    fontSize: size > 0 ? Math.max(0.78, Math.min(2, size / 24)) + 'em' : undefined,
  }
}

function content(template: WordTemplate, stories: ReturnType<WordTemplate['filled']>) {
  let images = 0,
    bytes = 0
  function inline(el: Element, path: string, i: number): ReactNode {
    if (el.namespaceURI !== word) return null
    switch (el.localName) {
      case 't':
        return el.textContent
      case 'br':
      case 'cr':
        return <br key={i} />
      case 'tab':
        return '\t'
      case 'drawing':
      case 'pict': {
        const id = el.getElementsByTagNameNS('*', 'blip')[0]?.getAttributeNS(rel, 'embed')
        const width = Number(el.getElementsByTagNameNS('*', 'extent')[0]?.getAttribute('cx'))
        const data = id ? template.image(path, id) : undefined
        bytes += data?.length ?? 0
        if (++images > 12 || bytes > 6_000_000) return '〔图片〕'
        return <Picture key={i} data={data} width={width} />
      }
      case 'r':
        return (
          <span key={i} style={runStyle(el)}>
            {Array.from(el.children, (e, j) => inline(e, path, j))}
          </span>
        )
      case 'hyperlink':
      case 'fldSimple':
      case 'sdtContent':
      case 'sdt':
      case 'smartTag':
        return Array.from(el.children, (e, j) => inline(e, path, j))
      default:
        return null
    }
  }
  function blocks(node: Element, path: string, depth = 0): ReactNode {
    if (depth > 8) return '〔嵌套内容请看 Word〕'
    return Array.from(node.children, (el, i) => {
      if (el.namespaceURI !== word) return null
      if (el.localName === 'p') {
        const props = child(el, 'pPr'),
          alignment = val(child(props, 'jc'))
        const title = /^(?:Title|Heading1|标题1)$/i.test(val(child(props, 'pStyle')))
        const align =
          alignment === 'center' ? 'center' : /^(?:right|end)$/.test(alignment) ? 'right' : 'left'
        return (
          <p key={i} style={{ textAlign: align, fontWeight: title ? 700 : undefined }}>
            {Array.from(el.children, (e, j) => inline(e, path, j))}
          </p>
        )
      }
      if (el.localName === 'tbl') {
        const rows = Array.from(el.children).filter((e) => e.namespaceURI === word && e.localName === 'tr')
        const grid = child(el, 'tblGrid')
        const widths = grid ? Array.from(grid.children, (e) => Number(val(e, 'w'))) : []
        const sum = widths.reduce((s, x) => s + x, 0)
        return (
          <table key={i}>
            {sum > 0 && widths.every((n) => n > 0) && (
              <colgroup>
                {widths.map((w, j) => (
                  <col key={j} style={{ width: (w * 100) / sum + '%' }} />
                ))}
              </colgroup>
            )}
            <tbody>
              {rows.map((tr, j) => (
                <tr key={j}>
                  {Array.from(tr.children, (cell, k) => {
                    if (cell.namespaceURI !== word || cell.localName !== 'tc') return null
                    const pr = child(cell, 'tcPr')
                    const span = Number(val(child(pr, 'gridSpan')))
                    return (
                      <td
                        key={k}
                        colSpan={span > 0 && span <= 100 ? span : 1}
                        style={{ background: hex(val(child(pr, 'shd'), 'fill')) }}
                      >
                        {blocks(cell, path, depth + 1)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )
      }
      if (/^(?:sdt|sdtContent|footnote|endnote)$/.test(el.localName)) return blocks(el, path, depth + 1)
      return null
    })
  }
  return stories.map(({ xml, label, path }) => {
    const root = words(xml, 'body')[0] ?? xml.documentElement
    if (!root.textContent?.trim() && !words(root, 'drawing').length) return null
    return (
      <section key={path}>
        {label !== '正文' && <small>{label}</small>}
        {blocks(root, path)}
      </section>
    )
  })
}

export function Proof({ template, entry, text }: { template: WordTemplate; entry: Entry; text: boolean }) {
  const result = useMemo(() => {
    const values = new Map(template.keys.map((k) => [k, entry.record.get(k) ?? '〔待核对·' + k + '〕']))
    try {
      if (!text) {
        const stories = template.filled(values)
        if (stories.reduce((n, item) => n + item.xml.getElementsByTagName('*').length, 0) <= 12000)
          return { view: content(template, stories) }
      }
      template.check(values)
      const plain = fillText(template.preview, values)
      return {
        message: text ? '' : '模板结构较多，改用文字预览。',
        view: (
          <div className="wm-plain">
            {plain.slice(0, 24000)}
            {plain.length > 24000 ? '…（仅显示前 24,000 字符）' : ''}
          </div>
        ),
      }
    } catch (e) {
      return { message: errorText(e) }
    }
  }, [template, entry, text])
  return (
    <div className="wm-proof" tabIndex={0} aria-label={'第 ' + (entry.row + 1) + ' 行套用预览'}>
      {result.message && <p className="lyx-muted">{result.message}</p>}
      {result.view && <article className="wm-paper">{result.view}</article>}
    </div>
  )
}
