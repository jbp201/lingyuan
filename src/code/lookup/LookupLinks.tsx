import { Fragment, useState } from 'react'
import type { TypeHint } from '../compiler/protocol'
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
  const hints = new Map<string, TypeHint>()
  for (const step of entry.steps) {
    const page = locations(step, folder.id)
    if (page)
      for (const item of page.rows) {
        const key = [item.path, item.version, item.line, item.column, item.code].join(':')
        const prior = items.get(key)
        if (item === page.rows[0] && page.hover) hints.set(key, page.hover)
        // Prefer a resolved occurrence over an outline entry or a candidate
        // when the same location was queried several times in a turn.
        if (
          !prior ||
          prior.label === '候选' ||
          (prior.label === '声明' && item.label !== '候选') ||
          item.label === '实现' ||
          item.label === '类型'
        )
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
    const hint = hints.get(key)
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
      <Fragment key={key}>
        <button
          type="button"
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
            {item.extent && <small className="ly-code-extent">{item.extent}</small>}
          </div>
          <code>
            {line}:{column}
          </code>
          <ChevronRight size={14} />
        </button>
        {hint && (
          <details className="ly-lookup-hint">
            <summary>
              <code dir="ltr">{hint.signature}</code>
              <ChevronDown size={14} />
            </summary>
            <div>
              <small>查询时的保存版{hint.limited ? ' · 摘要有省略' : ''}</small>
              {hint.documentation && <p>{hint.documentation}</p>}
              {hint.tags?.map((tag, i) => (
                <p key={i}>{tag}</p>
              ))}
            </div>
          </details>
        )}
      </Fragment>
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
