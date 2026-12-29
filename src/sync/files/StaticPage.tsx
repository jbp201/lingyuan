import { useMemo } from 'react'
import { dependency } from '../../code/preview'
import type { Source } from '../../delivery/files'

// Project only inert text/layout nodes into a separate, scriptless frame.
// Never insert the supplied markup into the document or use the run-preview
// bridge. Linked CSS is resolved against the reviewed ZIP, never a folder.
const tags = new Set(
  (
    'address article aside b bdi bdo blockquote br button caption cite code col colgroup dd del details ' +
    'dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd label li main ' +
    'mark meter nav ol p pre progress q rp rt ruby s samp section small span strong sub summary sup ' +
    'table tbody td tfoot th thead time tr u ul var wbr'
  ).split(' '),
)
const omit = new Set(
  (
    'script noscript template meta base title iframe embed object audio video canvas svg ' +
    'frame frameset applet portal source track'
  ).split(' '),
)
const properties = new Set(
  (
    'class id lang dir style alt title colspan rowspan open width height ' + 'value min max start reversed'
  ).split(' '),
)
const policy =
  "default-src 'none'; script-src 'none'; connect-src 'none'; frame-src 'none'; " +
  "base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; img-src data:"

function staticView(page: Source, files: Source[]) {
  const input = document.createElement('template')
  const out = document.createElement('template')
  input.innerHTML = page.text
  const doc = out.content.ownerDocument
  const loaded = new Set<string>()
  let count = 0
  function append(from: Node, target: Node, depth: number) {
    if (++count > 14000 || depth > 100) throw Error('页面结构较复杂，请直接核对源码。')
    if (from.nodeType === Node.TEXT_NODE) {
      target.appendChild(doc.createTextNode(from.textContent || ''))
      return
    }
    if (from.nodeType !== Node.ELEMENT_NODE) return
    const source = from as Element
    const tag = source.localName.toLowerCase()
    if (omit.has(tag)) return
    if (tag === 'style' || tag === 'link') {
      let css = source.textContent || ''
      if (tag === 'link') {
        if (source.getAttribute('rel')?.toLowerCase() !== 'stylesheet') return
        const path = dependency(page.path, source.getAttribute('href') || '')
        if (!path || !/\.css$/i.test(path) || loaded.has(path)) return
        loaded.add(path)
        css = files.find((f) => f.path === path)?.text || ''
      }
      const style = doc.createElement('style')
      style.textContent = css.replaceAll('<', '\\3c ')
      target.appendChild(style)
      return
    }
    const node = doc.createElement(tags.has(tag) ? tag : tag === 'a' ? 'span' : 'div')
    for (const { name, value } of Array.from(source.attributes)) {
      if (properties.has(name)) node.setAttribute(name, value)
      if (
        tag === 'img' &&
        name === 'src' &&
        /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)
      )
        node.setAttribute(name, value)
    }
    if (tag === 'button') node.setAttribute('disabled', '')
    for (const child of Array.from(source.childNodes)) append(child, node, depth + 1)
    target.appendChild(node)
  }
  for (const child of Array.from(input.content.childNodes)) append(child, out.content, 0)
  return (
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="viewport" content="width=device-width"><style>' +
    'html{background:white;color:#222}body{overflow-wrap:anywhere}</style><body>' +
    out.innerHTML +
    '</body>'
  )
}

export default function StaticPage({ page, files }: { page: Source; files: Source[] }) {
  const html = useMemo(() => {
    try {
      return staticView(page, files)
    } catch {
      return ''
    }
  }, [page, files])
  return html ? (
    <>
      <iframe title="本机静态页面" sandbox="" referrerPolicy="no-referrer" srcDoc={html} />
      <small>仅展示静态布局和包内样式。脚本、链接、表单提交和网络资源已停用。</small>
    </>
  ) : (
    <p className="alert-panel">暂时无法绘制静态页面，仍可查看源码。</p>
  )
}
