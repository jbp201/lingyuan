import { preparePage } from '../../code/preview'
import { indexPage, type Location } from '../../code/preview-source'
import type { Observation } from '../../code/preview-protocol'
import type { Source } from '../files'
import { range, type Anchor } from './focus'

export async function tracePage(file: Source, files: Source[]) {
  const sources = new Map([[file.path, file.text]])
  const page = await preparePage(file, async (path) => {
    const source = files.find((item) => item.path === path)
    if (!source) throw Error('缺少本地依赖文件 ' + path)
    sources.set(path, source.text)
    return source.text
  })
  return { page, sources, index: indexPage(file.path, page, sources) }
}
export type Trace = Awaited<ReturnType<typeof tracePage>>

export function describeElement(trace: Trace, element: Observation) {
  const { index, sources } = trace
  const anchors: Anchor[] = []
  const dynamic = element.origin?.direct === false
  const html = index.element(element)
  let limited = index.limited || element.limited
  function add(kind: Anchor['kind'], at?: Location) {
    if (!at || anchors.some((p) => p.path === at.path && p.line === at.line && p.column === at.column))
      return
    if (anchors.length >= 10) {
      limited = true
      return
    }
    const text = sources.get(at.path)
    if (text === undefined) return
    const anchor: Anchor = { ...at, kind }
    if (kind === 'html' && at.exact && element.origin?.direct && element.origin.count > 1)
      anchor.instance = { number: element.origin.order + 1, total: element.origin.count }
    try {
      range(text, anchor)
      anchors.push(anchor)
    } catch {
      limited = true
    }
  }
  add(dynamic ? 'outer' : 'html', html)
  if (element.inline === 'original') add('inline', index.element(element, true))
  for (const rule of element.rules) {
    const at = index.rule(rule)
    if (!at) limited = true
    else add('rule', at)
  }
  const caution = dynamic
    ? '这是动态元素，HTML 只能参考静态外层。需要改交互时，请手动勾选相关脚本。'
    : !html
      ? '没有可靠的 HTML 位置。可以改选父级，或使用普通修订。'
      : !html.exact
        ? 'HTML 位置为估计值，请核对相邻源码。'
        : element.inline === 'runtime'
          ? '行内样式在运行时改变，请核对相关脚本。'
          : limited
            ? '部分样式或动态位置无法核实，仅列出能对应的源码。'
            : ''
  return { anchors, caution }
}

export function excerpt(text: string, anchor: Anchor) {
  const { from, to } = range(text, anchor)
  const left = Math.max(0, from - 38, text.lastIndexOf('\n', from - 1) + 1)
  const tail = text.slice(to, to + 160)
  const stop = anchor.kind === 'rule' ? tail.indexOf('}') : tail.indexOf('\n')
  const right = Math.min(text.length, to + (stop < 0 ? 160 : stop + (anchor.kind === 'rule' ? 1 : 0)))
  return {
    before: text.slice(left, from),
    active: text.slice(from, to),
    after: text.slice(to, right).trimEnd() + (stop < 0 && right < text.length ? '…' : ''),
  }
}
