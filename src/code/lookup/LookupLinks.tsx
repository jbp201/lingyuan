import { useState } from 'react'
import { ChevronDown, ChevronRight, FileCode2 } from 'lucide-react'
import { warn } from '../../core/app'
import type { ChatEntry, Thread } from '../../core/types'
import { locations, type SavedLocation } from './locations'
import './lookup.css'

export function LookupLinks({ thread, entry }: { thread: Thread; entry: ChatEntry }) {
  const [busy, wait] = useState(false)
  const folder = thread.workspace
  if (!folder || thread.origin || !entry.steps?.length) return null
  const items = new Map<string, SavedLocation>()
  for (const step of entry.steps) {
    const page = locations(step, folder.id)
    if (page)
      for (const item of page.rows) {
        const key = [item.path, item.version, item.line, item.column, item.code].join(':')
        const prior = items.get(key)
        // Prefer a resolved occurrence over an outline entry or a candidate
        // when the same location was queried several times in a turn.
        if (!prior || prior.label === '候选' || (prior.label === '声明' && item.label !== '候选'))
          items.set(key, item)
      }
  }
  if (!items.size) return null
  const open = async (item: SavedLocation) => {
    if (busy) return
    wait(true)
    try {
      const { jump } = await import('./jump')
      await jump(thread, entry.id, item)
    } catch (error) {
      warn(error)
    } finally {
      wait(false)
    }
  }
  const links = [...items].map(([key, item]) => {
    const { path, label, line, column } = item
    const detail = item.code ? 'TS' + item.code : item.symbol
    const title =
      '在编程台打开' +
      label +
      (detail ? ' ' + detail : '') +
      ' · ' +
      path +
      ' · 第 ' +
      line +
      ' 行，第 ' +
      column +
      ' 列'
    return (
      <button
        type="button"
        key={key}
        title={title}
        aria-label={title}
        disabled={busy}
        onClick={() => void open(item)}
      >
        <span>{label}</span>
        <div>
          {detail && (
            <strong>
              <bdi>{detail}</bdi>
            </strong>
          )}
          <bdi dir="ltr">{path}</bdi>
        </div>
        <code>
          {line}:{column}
        </code>
        <ChevronRight size={14} />
      </button>
    )
  })
  return (
    <div className="ly-code-positions" aria-busy={busy}>
      {links.length === 1 ? (
        links
      ) : (
        <details>
          <summary>
            <FileCode2 size={15} />
            代码位置<span>{links.length} 处</span>
            <ChevronDown size={14} />
          </summary>
          <div>{links}</div>
        </details>
      )}
    </div>
  )
}
