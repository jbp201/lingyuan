import { lazy, Suspense, useMemo, useState } from 'react'
import { BookOpenCheck } from 'lucide-react'
import type { Paper } from '../model'
import { linkedSources } from './citation-pages'

const Preview = lazy(() => import('./CitationPreview'))

export default function CitationPages({ paper }: { paper: Paper }) {
  const links = useMemo(() => linkedSources(paper), [paper])
  const [visible, show] = useState(false)
  const [picked, select] = useState(0)
  const [page, go] = useState(0)
  if (!links.length) return null
  const current = links[picked] ?? links[0]
  const item = current.pages[page] ?? current.pages[0]
  return (
    <details className="lyx-details" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>
        <BookOpenCheck size={16} /> 回查本稿 PDF 原页 · {links.length} 条题录
      </summary>
      {visible && (
        <div className="lyx-stack">
          <label className="lyx-field">
            本稿已引用的题录
            <select
              value={picked}
              onChange={(e) => {
                select(Number(e.target.value))
                go(0)
              }}
            >
              {links.map(({ source }, i) => (
                <option key={source.key} value={i}>
                  [{source.key}] {source.title || source.doi}
                </option>
              ))}
            </select>
          </label>
          <label className="lyx-field">
            关联的原页与摘录
            <select value={page} onChange={(e) => go(Number(e.target.value))}>
              {current.pages.map((entry, i) => (
                <option key={i} value={i}>
                  {i + 1} · PDF 第 {entry.link.page} 页
                  {entry.anchor &&
                    ` · ${entry.anchor.layer === 'ocr' ? 'OCR ' : ''}第 ${entry.anchor.offset + 1} 字符`}
                  {' · ' + entry.link.title}
                </option>
              ))}
            </select>
          </label>
          <Suspense fallback={<small>读取原页…</small>}>
            <Preview key={picked + '_' + page} item={item} text={paper.text} />
          </Suspense>
        </div>
      )}
    </details>
  )
}
