import { memo, useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ArrowLeft, ArrowUpRight, BookOpenText, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { go, show, ui, warn } from '../core/app'
import { platform } from '../platform'
import { Modal, IconButton } from '../ui/primitives'
import { pages } from '../ui/navigation'
import { chapters, chapterFor, findTopics, type ChapterInfo } from './chapters'
import './manual.css'

const close = () => show({ activeDialog: undefined })
function launch(chapter: ChapterInfo) {
  const here = ui().page
  if (here === chapter.page || (chapter.page === 'home' && here === 'thread')) close()
  else go(chapter.page)
}

const Text = memo(function Text({ value, jump }: { value: string; jump: (ch: ChapterInfo) => void }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ href, children }) => {
          const ch = chapters.find((c) => href?.replace(/^\.\//, '').split('#')[0] === c.name + '.md')
          if (ch)
            return (
              <button className="ly-guide-inline" onClick={() => jump(ch)}>
                {children}
              </button>
            )
          if (!href?.startsWith('https://')) return <span>{children}</span>
          return (
            <a
              href={href}
              onClick={(e) => {
                e.preventDefault()
                void platform.openUrl(href).catch(warn)
              }}
            >
              {children}
              <ArrowUpRight size={12} />
            </a>
          )
        },
        img: ({ alt }) => <em>{alt}</em>,
        table: ({ children }) => (
          <div className="ly-guide-data">
            <table>{children}</table>
          </div>
        ),
      }}
    >
      {value}
    </ReactMarkdown>
  )
})
export default function Manual() {
  const [initial] = useState(() => chapterFor(ui().page))
  const [chapter, select] = useState(initial)
  const [part, setPart] = useState(0)
  const [active, focus] = useState(0)
  const [reading, read] = useState(() => !['home', 'settings', 'tools'].includes(ui().page))
  const [query, search] = useState('')
  const [stamp, change] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const nav = useRef<HTMLDivElement>(null)
  const term = useDeferredValue(query)
  const results = useMemo(() => findTopics(term), [term])
  const position = chapters.indexOf(chapter)
  const open = useCallback((item: ChapterInfo, index = 0) => {
    select(item)
    setPart(index)
    focus(index)
    change((n) => n + 1)
    read(true)
    input.current?.blur()
  }, [])
  useLayoutEffect(() => {
    const panel = body.current
    const target = panel?.querySelector<HTMLElement>('[data-part="' + part + '"]')
    if (panel && target) panel.scrollTop = part === 0 ? 0 : target.offsetTop - 8
    if (!term) nav.current?.querySelector('button[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [stamp, chapter, part, reading])
  const Icon = pages[chapter.page][1]
  return (
    <Modal title="灵元使用手册" extra="ly-guide" close={close} wide>
      <div className="ly-guide-split" data-reading={reading}>
        <aside>
          <div className="search-box">
            <Search size={15} />
            <input
              ref={input}
              type="search"
              aria-label="查找手册"
              placeholder="查找功能与用法"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
                if (e.key === 'Enter') {
                  const first = (term === query ? results : findTopics(query))[0]
                  if (first) open(first.chapter, first.section)
                }
                if (e.key === 'Escape' && query) {
                  e.preventDefault()
                  search('')
                }
              }}
            />
            {query && (
              <IconButton
                icon={X}
                size={13}
                label="清空手册搜索"
                onClick={() => {
                  search('')
                  input.current?.focus()
                }}
              />
            )}
          </div>
          <div className="ly-guide-index" ref={nav}>
            <div className="ly-guide-count">
              {term.trim() ? '找到 ' + results.length + ' 处' : '离线目录 · ' + chapters.length + ' 章'}
            </div>
            {term.trim() ? (
              results.length ? (
                results.map((r) => (
                  <button
                    key={r.chapter.name + '/' + r.section}
                    aria-current={chapter === r.chapter && active === r.section}
                    onClick={() => open(r.chapter, r.section)}
                  >
                    <span>
                      <strong>{r.title}</strong>
                      <small>
                        {r.chapter.title} · {r.excerpt}
                      </small>
                    </span>
                  </button>
                ))
              ) : (
                <p className="footnote">可以试试「恢复」「分组」「引用」或「配对」。</p>
              )
            ) : (
              chapters.map((ch) => {
                const Icon = pages[ch.page][1]
                return (
                  <button key={ch.name} aria-current={chapter === ch} onClick={() => open(ch)}>
                    <Icon size={17} />
                    <span>
                      <strong>{ch.title}</strong>
                      <small>{ch.examples}</small>
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </aside>
        <section className="ly-guide-panel">
          <header>
            <button className="ly-book-back" onClick={() => read(false)}>
              <ArrowLeft size={16} />
              目录
            </button>
            <label>
              <BookOpenText size={16} />
              <select
                aria-label="跳到章节"
                value={active}
                onChange={(e) => open(chapter, Number(e.currentTarget.value))}
              >
                {chapter.sections.map((s, i) => (
                  <option value={i} key={i}>
                    {i === 0 ? chapter.title : s.heading}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn sm" onClick={() => launch(chapter)}>
              <Icon size={15} />
              {chapter.action}
            </button>
          </header>
          <div
            ref={body}
            className="ly-guide-reader"
            onScroll={(e) => {
              const p = e.currentTarget
              if (!p.clientHeight) return
              const items = Array.from(p.querySelectorAll<HTMLElement>('article[data-part]'))
              const at =
                items.filter((item) => item.offsetTop <= p.scrollTop + Math.min(100, p.clientHeight * 0.22))
                  .length - 1
              focus(Math.max(0, at))
            }}
          >
            {chapter.sections.map((s, i) => (
              <article key={chapter.name + '/' + i} data-part={i}>
                {i === 0 ? (
                  <>
                    <small>第 {String(position + 1).padStart(2, '0')} 章</small>
                    <h1>{s.heading}</h1>
                  </>
                ) : (
                  <h2>{s.heading}</h2>
                )}
                <Text value={s.body} jump={open} />
              </article>
            ))}
            <footer>
              {position > 0 && (
                <button onClick={() => open(chapters[position - 1])}>
                  <ChevronLeft size={14} />
                  {chapters[position - 1].title}
                </button>
              )}
              <span className="flex-1" />
              {position < chapters.length - 1 && (
                <button onClick={() => open(chapters[position + 1])}>
                  {chapters[position + 1].title}
                  <ChevronRight size={14} />
                </button>
              )}
            </footer>
          </div>
        </section>
      </div>
    </Modal>
  )
}
