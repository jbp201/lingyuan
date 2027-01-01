import { useMemo, useState, lazy, Suspense } from 'react'
import { BookOpenText, ChevronDown } from 'lucide-react'
import type { Thread, ChatEntry } from '../core/types'
import { priorRequest } from '../core/recovery'
import { usedSegments } from './segment-tool'
import './segment-log.css'

const Results = lazy(() => import('./segments/Results'))

export default function SegmentLog({ thread, entry }: { thread: Thread; entry: ChatEntry }) {
  const source = priorRequest(thread, entry)
  const read = useMemo(() => source && usedSegments(source, entry), [source, entry.steps])
  const [open, show] = useState(false)
  if (!read?.length || thread.origin || thread.sourceUnavailable || entry.role !== 'assistant') return null
  const count = read.reduce((n, [, item]) => n + item.ranges.length, 0)
  return (
    <details
      className="ly-segment-log"
      onToggle={(e) => {
        if (e.currentTarget === e.target) show(e.currentTarget.open)
      }}
    >
      <summary>
        <BookOpenText size={15} />
        查阅原文 · {count} 处<ChevronDown size={14} />
      </summary>
      {open && (
        <Suspense fallback={<small>正在打开材料…</small>}>
          {read.map(([n, item]) => (
            <section key={item.mark}>
              <strong>材料 D{n}</strong>
              <Results name={item.name} text={item.text} ranges={item.ranges} />
            </section>
          ))}
          <small>按工具实际返回的位置回看本机副本。行列以副本文字为准，送达情况以服务回执为准。</small>
        </Suspense>
      )}
    </details>
  )
}
