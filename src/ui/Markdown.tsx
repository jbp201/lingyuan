import { Children, lazy, memo, Suspense, useRef, useState, type ReactNode } from 'react'
import type { ElementContent } from 'hast'
import type { AuditEntry } from '../engine/contracts'
import { inlinePositions } from '../code/reply-links/inline'
import type { CodeTarget } from '../delivery/SnippetWrite'
import './answer-reading.css'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { languageOf, type Snippet } from './snippet'
import {
  Copy,
  Check,
  Code2,
  Play,
  Download,
  FolderInput,
  WrapText,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'
import { snippetName } from '../delivery/files'
import { downloadable } from '../delivery/FileSetCard'
import 'katex/dist/katex.min.css'
import { platform } from '../platform'
import { go, id, warn } from '../core/app'
import { getWorkspace } from '../core/workspace'

import { copyText } from '../core/clipboard'
import { ReplyTable } from './ReplyTable'
import { BoardAction, diagramFence, type Origin as DiagramOrigin } from '../board/import'
const SnippetWrite = lazy(() => import('../delivery/SnippetWrite'))

// Read the parsed code node. This keeps literal fence characters and
// removes a list or blockquote prefix even for nested Markdown.
function codeText(node: ElementContent): string {
  if (node.type === 'text') return node.value
  return node.type === 'element' ? node.children.map(codeText).join('') : ''
}
function Code({
  language,
  text,
  children,
  trial,
  target,
  diagram,
}: {
  language: string
  text: string
  children: ReactNode
  trial?: (text: string) => void
  target?: CodeTarget
  diagram?: DiagramOrigin
}) {
  const [copied, set] = useState(false)
  const [write, openWrite] = useState(false)
  const [wrap, breakLines] = useState(false)
  const [expanded, expand] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const lines = text ? text.split('\n').length : 0
  const long = lines > 18 || text.length > 2000
  const wide = long || /[^\n]{32}/u.test(text) || /[^\x00-\x7f]{16}/u.test(text)
  const file = snippetName(language, text)
  const open = async () => {
    if (['python', 'py', 'python3'].includes(language.toLowerCase())) {
      go('python', { pythonRequest: { id: id(), code: text, title: '对话里的脚本' } })
      return
    }
    if (language === 'json' && /["']parts["']\s*:/.test(text)) {
      go('creative', { creativeRequest: { id: id(), json: text } })
      return
    }
    const ws = await getWorkspace()
    if (ws.getContext().dirty) throw Error('编程台有未保存的修改。请先保存，或把这段代码另存为文件。')
    await ws.fromFiles('对话代码', { [file]: text }, file)
    go('code')
  }
  return (
    <div className="code-example" data-scroll={long && !expanded} data-wrap={wrap} ref={box}>
      <div className="ly-code-bar">
        <span>{language || '文本'}</span>
        {wide && (
          <button
            type="button"
            aria-label="代码自动换行"
            aria-pressed={wrap}
            title={wrap ? '取消自动换行' : '自动换行'}
            onClick={() => breakLines(!wrap)}
          >
            <WrapText size={15} />
          </button>
        )}
        {trial && text.trim() && text.length <= 120000 && (
          <button className="ly-trial-button" title="在本机核对并运行代码" onClick={() => trial(text)}>
            <Play size={13} />
            试运行
          </button>
        )}
        {diagram && <BoardAction target={diagram} text={text} />}
        {target && !!text.trim() && (
          <button
            type="button"
            className="ly-code-project"
            aria-label="写入项目"
            title="写入项目"
            onClick={() => openWrite(true)}
          >
            <FolderInput size={14} />
            写入项目
          </button>
        )}
        <button
          className="ly-code-save"
          aria-label="将代码另存为文件"
          title="将代码另存为文件"
          onClick={() => {
            const output = downloadable({ path: file, text })
            void platform.saveFile(output.name, output.mime, output.bytes).catch(warn)
          }}
        >
          <Download size={14} />
          <bdi>保存</bdi>
        </button>
        <button
          className="ly-code-open"
          title="打开代码副本"
          aria-label={
            ['python', 'py', 'python3'].includes(language.toLowerCase()) ? '带入 Python' : '打开代码副本'
          }
          onClick={() => void open().catch(warn)}
        >
          <Code2 size={14} />
          <bdi>{['python', 'py', 'python3'].includes(language.toLowerCase()) ? '带入 Python' : '打开'}</bdi>
        </button>
        <button
          className="ly-code-copy"
          title={copied ? '已复制' : '复制代码'}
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
      <pre tabIndex={0}>{children}</pre>
      {long && (
        <button
          type="button"
          className="ly-code-size"
          aria-expanded={expanded}
          onClick={() => {
            expand(!expanded)
            if (expanded && (box.current?.getBoundingClientRect().top ?? 0) < 0)
              requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'start' }))
          }}
        >
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {expanded ? '收起代码' : '展开完整代码'} · {lines} 行
        </button>
      )}
      {target && write && (
        <Suspense fallback={null}>
          <SnippetWrite target={target} initial={file} text={text} close={() => openWrite(false)} />
        </Suspense>
      )}
    </div>
  )
}
type MarkdownProps = {
  prose?: string
  localThread?: string
  folder?: string
  projectSteps?: AuditEntry[]
  text: string
  sources?: number[]
  openSource?: (index: number) => void
  onTrial?: (source: Snippet) => void
}
export const Markdown = memo(
  function Markdown({
    text,
    sources,
    openSource,
    onTrial,
    prose,
    localThread,
    folder,
    projectSteps,
  }: MarkdownProps) {
    const positions =
      localThread && prose && folder && projectSteps && /(?::|#L)[1-9]/.test(text)
        ? inlinePositions(localThread, prose, folder, text, projectSteps)
        : undefined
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
            ...(positions ? [positions.annotate] : []),
          ]}
          components={{
            p: ({ children }) => <p>{marks(children)}</p>,
            li: ({ children, className }) => <li className={className}>{marks(children)}</li>,
            td: ({ children, style }) => <td style={style}>{marks(children)}</td>,
            strong: ({ children }) => <strong>{marks(children)}</strong>,
            em: ({ children }) => <em>{marks(children)}</em>,
            code: ({ node, children, ...props }) => {
              const code = <code {...props}>{children}</code>
              return positions?.render(node, code) ?? code
            },
            a: ({ node, href, children }) =>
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
                (positions?.render(node, children) ?? <span>{children}</span>)
              ),
            img: ({ alt }) => <em>{alt || '外部图片'}</em>,
            table: ({ children }) =>
              localThread && prose ? (
                <ReplyTable thread={localThread} entry={prose}>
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
              const prefix = a !== undefined ? text.slice(text.lastIndexOf('\n', a - 1) + 1, a) : ''
              const fence =
                prefix.includes('>') && /^[ \t>]+$/.test(prefix)
                  ? original
                      .split('\n')
                      .map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : line))
                      .join('\n')
                  : original
              const kind = onTrial && languageOf(language, fence)
              return (
                <Code
                  language={language}
                  diagram={
                    localThread && prose && diagramFence(language, fence)
                      ? { thread: localThread, entry: prose }
                      : undefined
                  }
                  trial={kind && onTrial ? (content) => onTrial({ kind, text: content }) : undefined}
                  target={
                    localThread && prose && folder
                      ? { thread: localThread, entry: prose, folder }
                      : undefined
                  }
                  text={
                    child?.type === 'element' && child.tagName === 'code'
                      ? codeText(child).replace(/\n$/, '')
                      : original
                  }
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
  },
  (before, after) =>
    before.text === after.text &&
    before.prose === after.prose &&
    before.localThread === after.localThread &&
    before.folder === after.folder &&
    before.projectSteps === after.projectSteps &&
    before.openSource === after.openSource &&
    before.onTrial === after.onTrial &&
    before.sources?.join(',') === after.sources?.join(','),
)
