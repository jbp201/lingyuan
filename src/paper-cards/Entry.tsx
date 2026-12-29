import { lazy, memo, Suspense, useMemo, useState } from 'react'
import { BookMarked, ChevronRight } from 'lucide-react'
import type { ChatEntry } from '../core/types'
import { Loading } from '../ui/primitives'
import { paperRows } from './results'
import './entry.css'

const Desk = lazy(() => import('./Desk'))

/** No parsing or network access while an answer is streaming. */
export const PaperCard = memo(function PaperCard({
  threadId,
  entry,
}: {
  threadId: string
  entry: ChatEntry
}) {
  const [opened, setOpened] = useState(false)
  const result = useMemo(() => {
    if (
      entry.role !== 'assistant' ||
      entry.sentBy ||
      entry.origin ||
      entry.windowTask ||
      entry.state === 'running' ||
      entry.state === 'queued' ||
      entry.state === 'review'
    )
      return
    if (!entry.paperHits?.length && !entry.text?.includes('10.')) return
    return paperRows(entry)
  }, [entry])
  if (!result || (!result.rows.length && !result.missing.length)) return null
  const available = result.rows.length - result.pending
  const pending = result.pending + result.missing.length
  return (
    <>
      <button
        type="button"
        className="pc-launch"
        aria-haspopup="dialog"
        aria-expanded={opened}
        onClick={() => setOpened(true)}
      >
        <BookMarked size={17} aria-hidden />
        <b>对话题录</b>
        <span>
          {[available && available + ' 可用', pending && pending + ' 待核'].filter(Boolean).join(' · ')}
        </span>
        <ChevronRight size={15} aria-hidden />
      </button>
      {opened && (
        <Suspense fallback={<Loading label="正在整理题录" />}>
          <Desk
            key={entry.id}
            entry={entry}
            result={result}
            threadId={threadId}
            close={() => setOpened(false)}
          />
        </Suspense>
      )}
    </>
  )
})
