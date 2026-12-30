import { Children, memo, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { languageOf, type Snippet } from './snippet'
import { Copy, Check, Code2, Play, Download } from 'lucide-react'
import { snippetName } from '../delivery/files'
import { downloadable } from '../delivery/FileSetCard'
import 'katex/dist/katex.min.css'
import { platform } from '../platform'
import { go, id, warn } from '../core/app'
import { getWorkspace } from '../core/workspace'

import { copyText } from '../core/clipboard'
import { ReplyTable } from './ReplyTable'
function Code({
  language,
  text,
  children,
  trial,
}: {
  language: string
  text: string
  children: ReactNode
  trial?: (text: string) => void
}) {
  const [copied, set] = useState(false)
  const open = async () => {
    if (['python', 'py', 'python3'].includes(language.toLowerCase())) {
      go('python', { pythonRequest: { id: id(), code: text, title: '对话里的脚本' } })
      return
    }
    if (language === 'json' && /["']parts["']\s*:/.test(text)) {
      go('creative', { creativeRequest: { id: id(), json: text } })
      return
    }
    const file = snippetName(language, text)
    const ws = await getWorkspace()
    await ws.fromFiles('对话代码', { [file]: text }, file)
    go('code')
  }
  return (
    <div className="code-example">
      <div>
        <span>{language || '文本'}</span>
        {trial && text.trim() && text.length <= 120000 && (
          <button className="ly-trial-button" title="在本机核对并运行代码" onClick={() => trial(text)}>
            <Play size={13} />
            试运行
          </button>
        )}
        <button
          title="将代码另存为文件"
          onClick={() => {
            const output = downloadable({ path: snippetName(language, text), text })
            void platform.saveFile(output.name, output.mime, output.bytes).catch(warn)
          }}
        >
          <Download size={14} />
          保存
        </button>
        <button onClick={() => void open().catch(warn)}>
          <Code2 size={14} />
          {['python', 'py', 'python3'].includes(language.toLowerCase()) ? '带入 Python' : '打开'}
        </button>
        <button
          onClick={() =>
            void copyText(text)
              .then(() => {
                set(true)
                setTimeout(() => set(false), 1400)
              })
              .catch(warn)
          }
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}
type MarkdownProps = {
  prose?: string
  tableThread?: string
  text: string
  sources?: number[]
  openSource?: (index: number) => void
  onTrial?: (source: Snippet) => void
}
export const Markdown = memo(function Markdown({
  text,
  sources,
  openSource,
  onTrial,
  prose,
  tableThread,
}: MarkdownProps) {
  const marks = (children: ReactNode) => {
    if (!openSource || !sources?.length) return children
    // Only decorate plain text in prose. Code examples, links and formulae are untouched.
    return Children.map(children, (child) =>
      typeof child !== 'string'
        ? child
        : child.split(/(\[D(?:10|[1-9])\])/g).map((part, i) => {
            if (i % 2 === 0) return part
            const n = Number(part.slice(2, -1))
            return sources.includes(n) ? (
              <button
                key={i}
                className="ly-source-jump"
                title={'查看资料 D' + n}
                onClick={() => openSource(n)}
              >
                {part}
              </button>
            ) : (
              part
            )
          }),
    )
  }
  return (
    <div className="markdown" data-ly-prose={prose}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          [rehypeKatex, { throwOnError: false, trust: false, strict: false, maxExpand: 400 }],
          [rehypeHighlight, { detect: false, ignoreMissing: true }],
        ]}
        components={{
          p: ({ children }) => <p>{marks(children)}</p>,
          li: ({ children, className }) => <li className={className}>{marks(children)}</li>,
          td: ({ children, style }) => <td style={style}>{marks(children)}</td>,
          strong: ({ children }) => <strong>{marks(children)}</strong>,
          em: ({ children }) => <em>{marks(children)}</em>,
          a: ({ href, children }) =>
            href && /^https?:\/\//i.test(href) ? (
              <a
                href={href}
                onClick={(e) => {
                  e.preventDefault()
                  void platform.openUrl(href).catch(warn)
                }}
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          img: ({ alt }) => <em>{alt || '外部图片'}</em>,
          table: ({ children }) =>
            tableThread && prose ? (
              <ReplyTable thread={tableThread} entry={prose}>
                {children}
              </ReplyTable>
            ) : (
              <div className="table-scroll">
                <table>{children}</table>
              </div>
            ),
          pre: ({ node, children }) => {
            const child = node?.children[0]
            const language =
              child?.type === 'element'
                ? String(child.properties.className || '').match(/language-([\w+-]+)/)?.[1] || ''
                : ''
            const a = node?.position?.start.offset,
              b = node?.position?.end.offset
            const original = a != null ? text.slice(a, b).replace(/\r\n?/g, '\n') : ''
            const kind = onTrial && languageOf(language, original)
            return (
              <Code
                language={language}
                trial={kind && onTrial ? (content) => onTrial({ kind, text: content }) : undefined}
                text={original
                  .replace(/^([ \t]*)(```+|~~~+)[^\n]*\n/, '')
                  .replace(/\n\s*(?:```+|~~~+)\s*$/, '')}
              >
                {children}
              </Code>
            )
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
})
