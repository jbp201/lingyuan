import { Component, memo, useRef, type ReactNode } from 'react'
import { Copy } from 'lucide-react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { copyText } from '../core/clipboard'
import { toast, warn } from '../core/app'
import { IconButton } from '../ui/primitives'
import 'katex/dist/katex.min.css'

export function copy(text: string) {
  if (!text) return
  void copyText(text)
    .then(() => toast('已复制。'))
    .catch(warn)
}
function Code({ children }: { children: ReactNode }) {
  const source = useRef<HTMLPreElement>(null)
  return (
    <div className="lyscx-code">
      <IconButton
        icon={Copy}
        size={14}
        label="复制代码"
        onClick={() => copy(source.current?.textContent?.replace(/\n$/, '') ?? '')}
      />
      <pre ref={source}>{children}</pre>
    </div>
  )
}
const parts: Components = {
  // Model text must never load an image, follow a URL or create a runnable action.
  a: ({ children }) => <span className="lyscx-link">{children}</span>,
  img: ({ alt }) => <span className="lyscx-alt">{alt ? '〔图片 · ' + alt + '〕' : '〔图片〕'}</span>,
  pre: ({ children }) => <Code>{children}</Code>,
  input: ({ checked }) => <span>{checked ? '☑' : '☐'} </span>,
  table: ({ children }) => (
    <div className="lyscx-grid">
      <table>{children}</table>
    </div>
  ),
}
class Fallback extends Component<{ text: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <p className="lyscx-plain">{this.props.text}</p> : this.props.children
  }
}
export const Answer = memo(function Answer({ text }: { text: string }) {
  if (text.length > 120000) return <p className="lyscx-plain">{text}</p>
  return (
    <Fallback text={text}>
      <ReactMarkdown
        components={parts}
        remarkPlugins={[remarkGfm, remarkMath]}
        skipHtml
        urlTransform={() => ''}
        rehypePlugins={[
          [rehypeKatex, { throwOnError: false, trust: false, strict: false, maxExpand: 400, maxSize: 48 }],
        ]}
      >
        {text}
      </ReactMarkdown>
    </Fallback>
  )
})

export type SelectionText = { id: string; text: string; dock: 'top' | 'bottom'; top?: number }
export function selectedText(list: HTMLElement | null): SelectionText | undefined {
  const selection = window.getSelection()
  if (!list || !selection || selection.isCollapsed || selection.rangeCount !== 1) return
  const range = selection.getRangeAt(0)
  const reply = (node: Node) => {
    if (!list.contains(node)) return
    const el = node instanceof Element ? node : node.parentElement
    return el?.closest<HTMLElement>('[data-side-reply]')
  }
  const first = reply(range.startContainer),
    last = reply(range.endContainer)
  const id = first?.dataset.sideReply
  if (!first || first !== last || !id) return
  const text = selection.toString().trim()
  if (!text) return
  // Stay inside the side pane and away from the selection. Long answers
  // can put the ordinary message buttons several screens below the reader.
  const box = list.getBoundingClientRect()
  const area = range.getBoundingClientRect()
  // On a large panel keep the action close to the pointer. On touch-sized
  // panes leave room for the native selection handles and system copy bar.
  const under = Math.round(area.bottom - box.top) + 8
  const above = Math.round(area.top - box.top) - 54
  const top = box.width > 410 ? [under, above].find((n) => n >= 3 && n + 49 <= box.height) : undefined
  return { id, text, top, dock: area.top + area.bottom < box.top + box.bottom ? 'bottom' : 'top' }
}
