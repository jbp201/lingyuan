import { ArrowUpRight } from 'lucide-react'
import { openThread, threadById, toast } from '../core/app'
import type { Thread } from '../core/types'
import { scoped } from './policy'
import { pairs } from '../conversation-context/policy'
import './panel.css'

function links(value: string) {
  try {
    if (!value.startsWith('history:') || value.length > 512) return []
    const list = JSON.parse(value.slice('history:'.length))
    if (!Array.isArray(list) || list.length > 4) return []
    return list.map((v: unknown) => {
      if (
        !Array.isArray(v) ||
        v.length !== 4 ||
        typeof v[0] !== 'string' ||
        typeof v[2] !== 'string' ||
        !Number.isSafeInteger(v[1]) ||
        !Number.isSafeInteger(v[3])
      )
        throw Error()
      return { thread: v[0] as string, created: v[1] as number, entry: v[2] as string, at: v[3] as number }
    })
  } catch {
    return []
  }
}

export default function HistoryLinks({ thread, value }: { thread: Thread; value: string }) {
  if (thread.origin) return null
  const markers = links(value)
  if (!markers.length) return null
  return (
    <div className="ly-history-links">
      {markers.map(({ thread: id, created, entry, at }, i) => (
        <button
          key={i}
          type="button"
          className="text-btn"
          onClick={() => {
            const source = threadById(id)
            const current = threadById(thread.id)
            const ix = source?.entries.findIndex((m) => m.id === entry && m.at === at) ?? -1
            if (
              !current ||
              !source ||
              source.created !== created ||
              current.created !== thread.created ||
              !scoped(source, current) ||
              ix < 0 ||
              !pairs(source.entries).some((p) => !p.reason && (p.user === ix || p.answer === ix))
            )
              return toast('这段原文已不可用。', 'alert')
            openThread(id, entry)
          }}
        >
          <ArrowUpRight size={14} />
          查看原文 H{i + 1}
        </button>
      ))}
    </div>
  )
}
