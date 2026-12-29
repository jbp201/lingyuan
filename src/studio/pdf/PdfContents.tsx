import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { Button } from '../shared'

type Item = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number]
type Row = { title: string; level: number; dest: Item['dest'] }

function rowsOf(items: Item[]) {
  const rows: Row[] = []
  const pending = (items ?? []).map((item) => ({ item, level: 0 })).reverse()
  const drawn = new Set<Item>()
  while (pending.length) {
    const { item, level } = pending.pop()!
    if (!item || drawn.has(item)) continue
    drawn.add(item)
    const title = item.title?.trim() || '未命名章节'
    // Only PDF-internal page destinations are supported. Never execute an outline action.
    const dest = item.url || item.unsafeUrl ? null : item.dest
    rows.push({ title, level, dest })
    for (let i = (item.items?.length ?? 0) - 1; i >= 0; i--)
      pending.push({ item: item.items[i], level: level + 1 })
  }
  return rows
}
async function targetPage(doc: PDFDocumentProxy, dest: Item['dest']) {
  const position = typeof dest === 'string' ? await doc.getDestination(dest) : dest
  const first = Array.isArray(position) ? position[0] : undefined
  const index = Number.isInteger(first)
    ? first
    : first && Number.isInteger(first.num) && Number.isInteger(first.gen)
      ? await doc.getPageIndex({ num: first.num, gen: first.gen })
      : -1
  return index >= 0 && index < doc.numPages ? index + 1 : undefined
}

/** Resolve the page reference only on request, including named destinations. */
export function PdfContents({ doc, go }: { doc: PDFDocumentProxy; go: (n: number) => void }) {
  const [rows, list] = useState<Row[]>()
  const [query, search] = useState('')
  const [limit, more] = useState(60)
  const [error, fail] = useState('')
  const [pending, wait] = useState(false)
  const request = useRef(0)
  useEffect(() => {
    let live = true
    list(undefined)
    fail('')
    wait(false)
    void doc
      .getOutline()
      .then((items) => {
        if (live) list(rowsOf(items))
      })
      .catch(() => {
        if (live) {
          fail('暂时无法读取 PDF 目录，可用全文检索查找章节。')
          list([])
        }
      })
    return () => {
      live = false
      request.current++
    }
  }, [doc])
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? rows?.filter((r) => r.title.toLowerCase().includes(q)) : rows
  }, [rows, query])
  async function navigate(row: Row) {
    const current = ++request.current
    wait(true)
    fail('')
    const page = await targetPage(doc, row.dest).catch(() => undefined)
    if (current !== request.current) return
    wait(false)
    if (page) go(page)
    else fail('目录没有对应的有效页码。请使用全文检索或手动翻页。')
  }
  return (
    <div className="lyx-stack lyx-pdf-toc">
      {rows?.length ? (
        <>
          <input
            type="search"
            aria-label="筛选 PDF 目录"
            placeholder="查找目录中的章节"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              more(60)
            }}
          />
          <small>共 {rows.length} 项，仅跳转到本文件内的页面。</small>
          <div className="lyx-pdf-toc-list">
            {matches?.slice(0, limit).map((row, index) => (
              <button
                type="button"
                key={index}
                style={{ paddingInlineStart: 10 + Math.min(6, row.level) * 14 }}
                disabled={pending || !row.dest}
                onClick={() => void navigate(row)}
              >
                <span>{row.title}</span>
                {row.dest ? <ChevronRight size={15} /> : <small>无页码</small>}
              </button>
            ))}
            {!matches?.length && <p className="lyx-muted">没有匹配的章节。</p>}
          </div>
          {!!matches && matches.length > limit && (
            <Button onClick={() => more(limit + 60)}>显示更多章节</Button>
          )}
        </>
      ) : (
        !error && (
          <p className="lyx-muted">{rows ? '这份 PDF 未附目录，可用全文检索查找章节。' : '读取目录…'}</p>
        )
      )}
      {error && (
        <p className="lyx-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
