import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus, Search, TextSelect } from 'lucide-react'
import { Button, Dialog, Tabs } from '../../shared'
import { useTask } from '../../reading/useTask'
import { ImageView, TextView, selectedText, type Span } from '../../reading/PageView'
import { errorText } from '../../model'
import { contentOf, excerptAt, locate, readSheet, recover, type Article, type Hit } from './original'
import type { Page } from '../../reading/documents'
import type { Link } from './model'
import { Progress } from './pieces'
import '../../reading/room.css'

type Result = Awaited<ReturnType<typeof locate>>
export interface Place {
  page: Page
  hit?: Hit
}
interface Props {
  article: Article
  current?: Link
  start: number
  ready: (place?: Place) => void
}
function Context({ hit }: { hit: Hit }) {
  return (
    <span>
      {hit.before}
      <mark>{hit.text}</mark>
      {hit.after}
    </span>
  )
}
function Finder({
  article,
  page,
  close,
  take,
}: {
  article: Article
  page: Page
  close: () => void
  take: (hit: Hit) => void
}) {
  const [query, write] = useState('')
  const [range, scope] = useState<'all' | 'here'>('all')
  const [result, view] = useState<Result>()
  const task = useTask()
  function search() {
    if (!query.trim() || task.busy) return
    view(undefined)
    void task.run('本机查找', async (signal, step) => {
      const response = await locate(article, page, query, range === 'all', signal, step)
      if (!signal.aborted) view(response)
    })
  }
  return (
    <Dialog wide title="在 PDF 查找" onClose={close}>
      <div className="lysc-stack">
        <div className="lysc-line">
          <input
            aria-label="全文关键词"
            className="lyx-flex"
            autoFocus
            type="search"
            disabled={task.busy}
            value={query}
            maxLength={120}
            placeholder="输入连续字词"
            onChange={(e) => {
              write(e.target.value)
              view(undefined)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) search()
            }}
          />
          <Button tone="primary" icon={Search} disabled={!query.trim() || task.busy} onClick={search}>
            查找
          </Button>
        </div>
        <Tabs<'all' | 'here'>
          label="查找范围"
          value={range}
          onChange={(next) => {
            if (!task.busy) {
              scope(next)
              view(undefined)
            }
          }}
          options={[
            ['all', '全部页面'],
            ['here', '仅本页'],
          ]}
        />
        <small>
          仅查找允许提取的本机文字。无文字层时使用已保存的 OCR
          文字，不会联网识别。请对照原页，空页或识别错误可能漏检。
        </small>
        <Progress task={task} cancel />
        {result && (
          <>
            <strong>
              {result.limited ? '命中较多，列出前 120 处' : '找到 ' + result.hits.length + ' 处'}
            </strong>
            {!!(result.empty || result.unreadable) && (
              <small>
                已检查页面中，{result.empty} 页无可用文字，{result.unreadable} 页未能读取。
              </small>
            )}
            <div className="lysc-hit-list">
              {result.hits.map((hit) => (
                <button key={hit.number + '/' + hit.at} onClick={() => take(hit)}>
                  <small>
                    第 {hit.number} 页 · {hit.layer === 'pdf' ? 'PDF' : 'OCR'} 第 {hit.at + 1} 字符
                  </small>
                  <Context hit={hit} />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}

export function FullText({ article, current, start, ready }: Props) {
  const [cursor, go] = useState<{ number: number; wanted?: Hit }>(() => ({
    number: Math.min(article.pdf.numPages, Math.max(1, start)),
  }))
  const n = cursor.number
  const [draft, write] = useState(String(n))
  const [shown, set] = useState<Place>()
  const [warning, warn] = useState('')
  const [error, fail] = useState('')
  const [view, change] = useState<'image' | 'text'>('image')
  const [zoom, scale] = useState(1)
  const [finder, search] = useState(false)
  const [waiting, select] = useState<Span>()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal
    write(String(n))
    set(undefined)
    ready(undefined)
    select(undefined)
    warn('')
    fail('')
    void (async () => {
      const page = await readSheet(article, n, signal)
      signal.throwIfAborted()
      let hit = cursor.wanted
      if (!hit) {
        try {
          hit = await recover(article, page, current)
        } catch (e) {
          if (!signal.aborted) warn(errorText(e))
        }
      }
      signal.throwIfAborted()
      if (hit && contentOf(page, hit.layer).slice(hit.at, hit.at + hit.text.length) !== hit.text) {
        hit = undefined
        warn('本页文字与查找时不一致，请重新选择。')
      }
      if (hit?.layer === 'ocr') change('text')
      else if (!page.original && !page.ocr) change('image')
      set({ page, hit })
    })().catch((e) => {
      if (!signal.aborted) fail(errorText(e))
    })
    return () => controller.abort()
  }, [cursor, article, current, ready, n])
  const { page, hit } = shown ?? {}
  const layer = hit?.layer ?? (page?.original ? 'pdf' : 'ocr')
  const body = page ? contentOf(page, layer) : ''
  useEffect(() => {
    const host = box.current
    if (!host || !shown) {
      ready(undefined)
      return
    }
    const update = () => {
      const rendered =
        view === 'text'
          ? !!body
          : !!host.querySelector('.lyrd-image[aria-busy=false] canvas') && !host.querySelector('.lyx-error')
      ready(rendered ? shown : undefined)
    }
    const observer = new MutationObserver(update)
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-busy'],
    })
    update()
    return () => observer.disconnect()
  }, [shown, view, zoom, ready, body])
  useEffect(() => {
    select(undefined)
    const host = box.current
    if (!host || !body || !article.copy || (layer === 'ocr' && view === 'image')) return
    const capture = () => {
      const span = selectedText(host, body)
      if (span && span.text.length <= 6000) select(span)
      else if (span) warn('所选原文超过 6,000 字符，请缩小范围。')
    }
    document.addEventListener('selectionchange', capture)
    return () => document.removeEventListener('selectionchange', capture)
  }, [page, body, view, layer, article])
  function visit(value: number, wanted?: Hit) {
    if (!Number.isInteger(value) || value < 1 || value > article.pdf.numPages) {
      write(String(n))
      return
    }
    if (value !== n || wanted) {
      set(undefined)
      write(String(value))
      ready(undefined)
      go({ number: value, wanted })
    } else write(String(value))
  }
  return (
    <>
      <div className="lysc-line lysc-pages">
        <Button label="上一页" icon={ChevronLeft} disabled={n <= 1} onClick={() => visit(n - 1)} />
        <input
          aria-label="原件页码"
          inputMode="numeric"
          value={draft}
          onChange={(e) => write(e.target.value)}
          onBlur={() => visit(+draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') visit(+draft)
          }}
        />
        <small>/ {article.pdf.numPages}</small>
        <Button
          label="下一页"
          icon={ChevronRight}
          disabled={n >= article.pdf.numPages}
          onClick={() => visit(n + 1)}
        />
        {view === 'image' && (
          <>
            <Button label="缩小 PDF" icon={Minus} disabled={zoom <= 1} onClick={() => scale(zoom - 0.5)} />
            <Button label="放大 PDF" icon={Plus} disabled={zoom >= 3} onClick={() => scale(zoom + 0.5)} />
          </>
        )}
        {article.copy && (
          <Button label="在 PDF 查找" icon={Search} disabled={!page} onClick={() => search(true)} />
        )}
      </div>
      {!article.copy && <small>此文件限制文字提取，仅查看原页，不提供文字查找或摘录。</small>}
      {warning && <p className="lysc-warn">{warning}</p>}
      {error && (
        <p className="lysc-alert" role="alert">
          {error}
        </p>
      )}
      {!page && !error && <small role="status">打开第 {n} 页…</small>}
      {page && (
        <>
          {!!body && (
            <div className="lysc-line">
              <Tabs<'image' | 'text'>
                label="全文视图"
                value={view}
                onChange={change}
                options={[
                  ['image', '原页'],
                  ['text', layer === 'ocr' ? 'OCR 文字' : '文字'],
                ]}
              />
              {waiting && (
                <Button
                  icon={TextSelect}
                  tone="soft"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    set({ page, hit: excerptAt(page, layer, waiting.at, waiting.text.length) })
                    select(undefined)
                    warn('')
                  }}
                >
                  标记所选原句
                </Button>
              )}
            </div>
          )}
          <div className="lysc-original" ref={box}>
            {view === 'image' ? (
              <ImageView
                reader={article}
                page={page}
                zoom={zoom}
                focus={layer === 'pdf' ? hit : undefined}
              />
            ) : (
              <TextView body={body} focus={hit} />
            )}
          </div>
          {hit ? (
            <div className="lysc-context">
              <div className="lysc-between">
                <small>
                  第 {n} 页 · {hit.layer === 'ocr' ? 'OCR' : 'PDF'} 第 {hit.at + 1} 字符起
                </small>
                <Button
                  onClick={() => {
                    set({ page })
                    select(undefined)
                  }}
                >
                  仅留页码
                </Button>
              </div>
              <p>
                <Context hit={hit} />
              </p>
              {hit.layer === 'ocr' && <small>OCR 文字需要回到原页核对，原图中不会标出坐标。</small>}
            </div>
          ) : (
            !!body && <small>可查找字词或直接选取原句。标记后仅保存文字位置，不另存原句。</small>
          )}
          {finder && (
            <Finder
              article={article}
              page={page}
              close={() => search(false)}
              take={(value) => {
                search(false)
                visit(value.number, value)
              }}
            />
          )}
        </>
      )}
    </>
  )
}
