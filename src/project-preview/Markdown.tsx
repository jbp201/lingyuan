import {
  Component,
  createElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Lines } from '../materials/mentions/project'
import type { ReadingPlace } from './tabs'

type Positioned = {
  node?: { position?: { start: { line: number }; end: { line: number } } }
  children?: ReactNode
}
function block(tag: string) {
  return function Part({ node, children }: Positioned) {
    const loc = node?.position
    return createElement(tag, { 'data-first': loc?.start.line, 'data-last': loc?.end.line }, children)
  }
}
// A project document is untrusted input. Render inert, local semantics only.
// Neither remote URLs, file: targets, nor data URIs become active elements.
const parts: Components = {
  h1: block('h1'),
  h2: block('h2'),
  h3: block('h3'),
  h4: block('h4'),
  h5: block('h5'),
  h6: block('h6'),
  li: block('li'),
  p: block('p'),
  tr: block('tr'),
  blockquote: block('blockquote'),
  pre: block('pre'),
  a: ({ children }) => (
    <span className="lypf-link" title="仅显示链接文字，可在原文中检查地址。">
      {children}
    </span>
  ),
  img: ({ alt }) => <span className="lypf-image">{alt ? '〔图 · ' + alt + '〕' : '〔图〕'}</span>,
  input: ({ checked }) => <span aria-label={checked ? '已完成' : '待办'}>{checked ? '☑' : '☐'} </span>,
  table: ({ children }) => (
    <div className="lypf-table">
      <table>{children}</table>
    </div>
  ),
}
function containing(node: Node | null, host: HTMLElement) {
  if (!node || !host.contains(node)) return
  const element = node instanceof Element ? node : node.parentElement
  const block = element?.closest<HTMLElement>('[data-first][data-last]')
  if (!block || !host.contains(block)) return
  return { from: Number(block.dataset.first), to: Number(block.dataset.last) }
}
class Boundary extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false }
  static getDerivedStateFromError() {
    return { error: true }
  }
  render() {
    return this.state.error ? <p role="status">无法显示排版，请切换到原文。</p> : this.props.children
  }
}
export default function Markdown({
  text,
  onSelect,
  place,
}: {
  text: string
  place: ReadingPlace
  onSelect: (lines: Lines, visible: string) => void
}) {
  const root = useRef<HTMLElement>(null)
  const listener = useRef(onSelect)
  listener.current = onSelect
  const content = useMemo(
    () => (
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={parts} skipHtml urlTransform={() => ''}>
        {text}
      </ReactMarkdown>
    ),
    [text],
  )
  useLayoutEffect(() => {
    const host = root.current!
    const prior = place.article
    const blocks = Array.from(host.querySelectorAll<HTMLElement>('[data-first]'))
    const y = (block: HTMLElement) => block.getBoundingClientRect().top - host.getBoundingClientRect().top
    let ready = false
    function resume() {
      if (ready || !host.clientHeight) return
      ready = true
      if (!prior) return
      const block = blocks[prior.index]
      host.scrollTop =
        block && Number(block.dataset.first) === prior.line
          ? host.scrollTop + y(block) - prior.offset
          : prior.top
    }
    // Anchor to a rendered source block so reflowing between phone
    // and split views keeps the same passage near the top.
    function remember() {
      if (!ready || !host.clientHeight) return
      let lo = 0,
        hi = blocks.length
      while (lo + 1 < hi) {
        const mid = (lo + hi) >>> 1
        if (y(blocks[mid]) <= 16) lo = mid
        else hi = mid
      }
      const block = blocks[lo]
      place.article = {
        index: lo,
        line: Number(block?.dataset.first) || 0,
        offset: block ? y(block) : 0,
        top: host.scrollTop,
      }
    }
    resume()
    const watcher = new ResizeObserver(resume)
    watcher.observe(host)
    host.addEventListener('scroll', remember, { passive: true })
    return () => {
      host.removeEventListener('scroll', remember)
      watcher.disconnect()
      remember()
    }
  }, [place, text])
  useEffect(() => {
    const host = root.current!
    let frame = 0
    function change() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const selected = window.getSelection()
        if (!selected || selected.isCollapsed || selected.rangeCount !== 1) return
        const range = selected.getRangeAt(0)
        const a = containing(range.startContainer, host),
          b = containing(range.endContainer, host)
        if (a && b && a.from <= b.to) listener.current({ from: a.from, to: b.to }, selected.toString())
      })
    }
    document.addEventListener('selectionchange', change)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', change)
    }
  }, [])
  return (
    <article
      ref={root}
      tabIndex={0}
      className="lypf-md"
      aria-label="Markdown 阅读"
      onClick={(e) => {
        if (!window.getSelection()?.isCollapsed) return
        const portion = containing(e.target as Node, e.currentTarget)
        if (portion) listener.current(portion, '')
      }}
    >
      <Boundary>{content}</Boundary>
    </article>
  )
}
