import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Square } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { Button, Dialog } from '../shared'
import { errorText } from '../model'
import { pageMapping } from './pdf'
import './reader.css'

export interface PageHit {
  page: number
  excerpt: string
  at: number
  text: string
  ocr: boolean
}

type Layer = { body: string; ocr: boolean }
type Result = PageHit & { more: boolean }

async function layers(doc: PDFDocumentProxy, page: number, recognized: string, nativeFirst?: boolean) {
  let text = '',
    failed = false
  const sheet = await doc.getPage(page).catch(() => undefined)
  try {
    if (sheet) text = pageMapping(await sheet.getTextContent(), false).text
    else failed = true
  } catch {
    failed = true
  } finally {
    sheet?.cleanup()
  }
  const sources: Layer[] = []
  if (text) sources.push({ body: text, ocr: false })
  if (recognized && recognized !== text) sources.push({ body: recognized, ocr: true })
  return { values: nativeFirst ? sources : sources.reverse(), failed }
}
function* matches(values: Layer[], term: string, page: number): Generator<PageHit> {
  const regex = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'giu')
  for (const { body, ocr } of values)
    for (const match of body.matchAll(regex)) {
      const at = match.index
      const excerpt = body.slice(Math.max(0, at - 35), at + match[0].length + 48).replace(/\s+/g, ' ')
      yield { page, excerpt, at, text: match[0], ocr }
    }
}

/** Keep one context per matching page, and materialize more hits on just the opened page. */
function Occurrences({
  doc,
  term,
  page,
  recognized,
  nativeFirst,
  go,
}: {
  doc: PDFDocumentProxy
  term: string
  page: number
  recognized: string
  nativeFirst?: boolean
  go: (page: number, hit: PageHit) => void
}) {
  const [values, set] = useState<Layer[]>()
  const [limit, more] = useState(20)
  useEffect(() => {
    let live = true
    void layers(doc, page, recognized, nativeFirst)
      .then(({ values }) => {
        if (live) set(values)
      })
      .catch(() => {
        if (live) set([])
      })
    return () => {
      live = false
    }
  }, [doc, page, recognized, nativeFirst])
  const list = useMemo(() => {
    const result: PageHit[] = []
    if (values && term)
      for (const hit of matches(values, term, page)) {
        result.push(hit)
        if (result.length > limit) break
      }
    return result
  }, [term, page, values, limit])
  return (
    <div className="lyx-pdf-others">
      {!values ? (
        <small>正在定位本页…</small>
      ) : list.length < 2 ? (
        <small>本页文字暂不可用，请重新查找。</small>
      ) : null}
      {list.slice(1, limit).map((hit, index) => (
        <button key={index} onClick={() => go(hit.page, hit)}>
          <strong>
            第 {index + 2} 处{hit.ocr ? ' · OCR' : ''}
          </strong>
          <span>{hit.excerpt}</span>
        </button>
      ))}
      {list.length > limit && <button onClick={() => more(limit + 20)}>继续显示本页位置</button>}
    </div>
  )
}

export function SearchPdf({
  doc,
  close,
  go,
  ocr,
  nativeFirst,
}: {
  doc: PDFDocumentProxy
  close: () => void
  go: (page: number, hit: PageHit) => void
  ocr?: Record<number, string>
  nativeFirst?: boolean
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Result[]>([])
  const [expanded, expand] = useState<number>()
  const [limit, more] = useState(60)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      abort.current?.abort()
      abort.current = null
    },
    [],
  )
  async function search() {
    const term = query.trim()
    if (!term || busy) return
    const controller = new AbortController()
    abort.current = controller
    const hits: Result[] = []
    let failed = 0
    setResults([])
    expand(undefined)
    more(60)
    setBusy(true)
    try {
      for (let page = 1; page <= doc.numPages; page++) {
        controller.signal.throwIfAborted()
        setStatus('检索第 ' + page + ' / ' + doc.numPages + ' 页')
        const result = await layers(doc, page, ocr?.[page] ?? '', nativeFirst)
        controller.signal.throwIfAborted()
        if (result.failed) failed++
        const iterator = matches(result.values, term, page)
        const first = iterator.next()
        if (!first.done) hits.push({ ...first.value, more: !iterator.next().done })
        if (page % 8 === 0) {
          if (hits.length <= 68) setResults(hits.slice(0, 60))
          await new Promise((resolve) => setTimeout(resolve, 0))
        }
      }
      controller.signal.throwIfAborted()
      setStatus('共 ' + hits.length + ' 页匹配' + (failed ? `，${failed} 页未能完整读取文字层` : ''))
    } catch (e) {
      if (abort.current === controller) setStatus(controller.signal.aborted ? '检索已停止' : errorText(e))
    } finally {
      if (abort.current === controller) {
        setResults(hits)
        setBusy(false)
        abort.current = null
      }
    }
  }
  return (
    <Dialog title="PDF 全文检索" onClose={close}>
      <div className="lyx-stack">
        <form
          className="lyx-inline"
          onSubmit={(e) => {
            e.preventDefault()
            void search()
          }}
        >
          <input
            className="lyx-flex"
            autoFocus
            value={query}
            maxLength={240}
            aria-label="查找 PDF 文字"
            placeholder="输入要查找的字词"
            onChange={(e) => {
              abort.current?.abort()
              abort.current = null
              setBusy(false)
              setStatus('')
              setResults([])
              expand(undefined)
              setQuery(e.target.value)
            }}
          />
          {busy ? (
            <Button icon={Square} onClick={() => abort.current?.abort()}>
              停止
            </Button>
          ) : (
            <Button type="submit" tone="primary" icon={Search}>
              查找
            </Button>
          )}
        </form>
        <small role="status">{status}</small>
        <div className="lyx-pdf-hits">
          {results.slice(0, limit).map((hit) => (
            <div key={hit.page} className="lyx-pdf-hit-page">
              <button onClick={() => go(hit.page, hit)}>
                <strong>
                  第 {hit.page} 页{hit.ocr ? ' · OCR' : ''}
                </strong>
                <span>{hit.excerpt}</span>
              </button>
              {hit.more && (
                <button
                  className="lyx-pdf-more-hits"
                  aria-expanded={expanded === hit.page}
                  onClick={() => expand(expanded === hit.page ? undefined : hit.page)}
                >
                  {expanded === hit.page ? '收起同页位置' : '查看同页其他位置'}
                </button>
              )}
              {expanded === hit.page && (
                <Occurrences
                  doc={doc}
                  page={hit.page}
                  term={query.trim()}
                  recognized={ocr?.[hit.page] ?? ''}
                  nativeFirst={nativeFirst}
                  go={go}
                />
              )}
            </div>
          ))}
        </div>
        {results.length > limit && <Button onClick={() => more(limit + 60)}>显示更多</Button>}
      </div>
    </Dialog>
  )
}
