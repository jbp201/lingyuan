import { memo, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { Copy, Check, Code2 } from 'lucide-react'
import 'katex/dist/katex.min.css'
import { platform } from '../platform'
import { go, id, warn } from '../core/app'
import { getWorkspace } from '../core/workspace'

import { copyText } from '../core/clipboard'
function Code({ language, text, children }: { language: string; text: string; children: ReactNode }) {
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
    const extension: Record<string, string> = {
      html: 'index.html',
      css: 'style.css',
      js: 'app.js',
      javascript: 'app.js',
      ts: 'main.ts',
      typescript: 'main.ts',
      py: 'main.py',
      python: 'main.py',
      json: 'data.json',
      md: 'README.md',
    }
    const file = extension[language] || 'snippet.txt'
    const ws = await getWorkspace()
    await ws.fromFiles('对话代码', { [file]: text }, file)
    go('code')
  }
  return (
    <div className="code-example">
      <div>
        <span>{language || '文本'}</span>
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
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          [rehypeKatex, { throwOnError: false, trust: false, strict: false, maxExpand: 400 }],
          [rehypeHighlight, { detect: false, ignoreMissing: true }],
        ]}
        components={{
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
          table: ({ children }) => (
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
            const original = a != null ? text.slice(a, b) : ''
            return (
              <Code
                language={language}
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
