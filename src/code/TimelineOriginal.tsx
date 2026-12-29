import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { IconButton, Modal } from '../ui/primitives'
import { readWindow, type Comparison, type TextPage } from './timeline'

// Index pages rather than allocating a DOM node (or a copy) for every line.
// Very long lines are continued on the next page without splitting a surrogate.
function indexPages(text: string) {
  const pages: TextPage[] = [{ from: 0, line: 1 }]
  let line = 1,
    start = pages[0]
  for (let i = 0; i < text.length - 1; i++) {
    const code = text.charCodeAt(i)
    if (code === 10) line++
    if (
      line - start.line >= 80 ||
      (i - start.from >= 12000 && text[i + 1] !== '\n' && (code < 0xd800 || code > 0xdbff))
    ) {
      start = { from: i + 1, line }
      pages.push(start)
    }
  }
  return pages
}
function find(text: string, term: string) {
  const hits: number[] = []
  if (!term) return hits
  if (/^:\d+$/.test(term)) {
    const wanted = Number(term.slice(1))
    if (!wanted) return hits
    let offset = 0
    for (let n = 1; n < wanted; n++) {
      offset = text.indexOf('\n', offset) + 1
      if (!offset || offset >= text.length) return hits
    }
    return [offset]
  }
  for (let from = 0; from < text.length && hits.length < 1000;) {
    const at = text.indexOf(term, from)
    if (at < 0) break
    hits.push(at)
    from = at + term.length
  }
  return hits
}

export function TimelineOriginal({
  diff,
  title,
  heading = '历史原文',
  inspect,
  close,
}: {
  diff: Comparison
  title: string
  heading?: string
  inspect?: (id: number) => void
  close: () => void
}) {
  const text = diff.source
  const pages = useMemo(() => indexPages(text), [text])
  const [page, move] = useState(0)
  const [term, search] = useState('')
  const [index, choose] = useState(0)
  const hits = useMemo(() => find(text, term), [term, text])
  const hit = hits[index]
  const body = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLDivElement>(null)
  const selected = pages[page]
  const to = pages[page + 1]?.from ?? text.length
  const rows = readWindow(text, { ...selected, to, count: 0 }, 0, undefined, 82, 12010).rows
  useLayoutEffect(() => {
    if (hit === undefined) return
    let low = 0,
      high = pages.length
    while (low + 1 < high) {
      const mid = (low + high) >>> 1
      if (pages[mid].from <= hit) low = mid
      else high = mid
    }
    move(low)
  }, [pages, hit])
  useLayoutEffect(() => {
    if (body.current)
      body.current.scrollTop = current.current
        ? Math.max(0, current.current.offsetTop - body.current.clientHeight / 3)
        : 0
  }, [page, hit])
  function step(delta: number) {
    if (hits.length) choose((index + delta + hits.length) % hits.length)
  }
  return (
    <Modal
      title={heading}
      hint={title}
      wide
      close={close}
      extra="lyc-modal lyc-time-original"
      foot={
        <>
          {pages.length > 1 && (
            <div className="lyc-time-pages">
              <IconButton
                icon={ChevronLeft}
                size={15}
                label="上页原文"
                disabled={!page}
                onClick={() => move(page - 1)}
              />
              <span>
                {page + 1} / {pages.length}
              </span>
              <IconButton
                icon={ChevronRight}
                size={15}
                label="下页原文"
                disabled={page + 1 >= pages.length}
                onClick={() => move(page + 1)}
              />
            </div>
          )}
          <button type="button" className="btn" onClick={close}>
            {inspect ? '返回片段' : '返回审阅'}
          </button>
        </>
      }
    >
      <div className="lyc-time-find">
        <div className="search-box">
          <Search size={14} />
          <input
            aria-label={'搜索' + heading}
            placeholder="查找代码或输入 :行号"
            value={term}
            maxLength={200}
            autoCapitalize="off"
            spellCheck={false}
            onChange={(event) => {
              search(event.currentTarget.value)
              choose(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                step(event.shiftKey ? -1 : 1)
              }
            }}
          />
          {!!term && (
            <small>
              {hits.length ? index + 1 + '/' + hits.length + (hits.length === 1000 ? '+' : '') : '无匹配'}
            </small>
          )}
        </div>
        <IconButton
          icon={ArrowUp}
          label="上一匹配"
          size={15}
          disabled={hits.length < 2}
          onClick={() => step(-1)}
        />
        <IconButton
          icon={ArrowDown}
          label="下一匹配"
          size={15}
          disabled={hits.length < 2}
          onClick={() => step(1)}
        />
      </div>
      <div className="lyc-time-raw" dir="ltr" ref={body}>
        {!rows.length && <p className="lyc-inset">这是空文件。</p>}
        {rows.map((row, i) => {
          const active =
            hit !== undefined && hit >= row.from && hit < row.from + Math.max(1, row.text.length)
          const block = diff.blocks.find(({ after }) =>
            after.count ? row.from >= after.from && row.from < after.to : row.from === after.from,
          )
          const mark = active && !/^:\d+$/.test(term)
          const start = hit - row.from
          return (
            <div
              key={row.from}
              data-change={!!block}
              data-current={active}
              ref={active ? current : undefined}
            >
              <small>{row.partial ? '↪' : row.line}</small>
              <code>
                {mark ? (
                  <>
                    {row.text.slice(0, start)}
                    <mark>{row.text.slice(start, start + term.length)}</mark>
                    {row.text.slice(start + term.length)}
                  </>
                ) : (
                  row.text
                )}
                {row.continues && '…'}
              </code>
              {inspect && block && (!i || block.after.from === row.from) && (
                <button
                  type="button"
                  className="text-btn"
                  aria-label={'从原文对照片段 ' + (block.id + 1)}
                  onClick={() => inspect(block.id)}
                >
                  对照
                </button>
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
