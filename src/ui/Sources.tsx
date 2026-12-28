import { useMemo, useState } from 'react'
import { ArrowUpRight, Bookmark, Copy, Globe2, SquareArrowOutUpRight } from 'lucide-react'
import type { WebSource } from '../engine'
import type { ChatEntry } from '../core/types'
import { openStudio, update, id, toast, short, warn } from '../core/app'
import { copyText } from '../core/clipboard'
import { platform } from '../platform'
import { IconButton, Modal } from './primitives'
function uniqueSources(m: ChatEntry) {
  const map = new Map<string, WebSource>()
  for (const item of m.sharedSources || []) map.set(item.url, item)
  for (const round of m.rounds || []) {
    for (const item of round.web?.sources || []) {
      const old = map.get(item.url)
      if (!old || item.cited) map.set(item.url, item)
    }
  }
  return [...map.values()].sort((a, b) => Number(b.cited) - Number(a.cited))
}
export function sourceList(entry: ChatEntry) {
  const list = uniqueSources(entry)
  if (!list.length) return ''
  const cited = list.filter((s) => s.cited)
  return (
    '\n\n## ' +
    (cited.length ? '引用来源' : '检索材料') +
    '\n\n' +
    (cited.length ? cited : list)
      .map(
        (v, i) =>
          i + 1 + '. [' + v.title.replace(/[\\[\]\r\n]/g, ' ') + '](' + v.url.replaceAll(')', '%29') + ')',
      )
      .join('\n')
  )
}
function contextText(entry: ChatEntry, source: WebSource) {
  const first = source.at[0]
  if (!first || first.from >= entry.text.length || first.to > entry.text.length) return ''
  let fragment = entry.text.slice(first.from, first.to).trim()
  if (fragment.length < 10)
    fragment = entry.text.slice(Math.max(0, first.from - 52), Math.min(entry.text.length, first.to + 8))
  return short(fragment, 260)
}
export function Sources({ entry }: { entry: ChatEntry }) {
  const [open, setOpen] = useState(false)
  const [full, all] = useState(false)
  const sources = useMemo(() => uniqueSources(entry), [entry.rounds, entry.sharedSources])
  const chosen = sources.filter((s) => s.cited)
  const reads = entry.rounds?.reduce((count, r) => count + (r.web?.calls || 0), 0) || 0
  if (!sources.length) {
    if (!entry.web || entry.web === 'off' || entry.state !== 'done') return null
    return <p className="footnote">已开启联网选项，服务没有返回可核对的网页引用。</p>
  }
  const summary = sourceList(entry)
  const note = () => {
    const title = '网页资料 · ' + short(entry.text || sources[0].title, 30)
    const item = {
      title,
      id: id(),
      tags: ['联网查证'],
      created: Date.now(),
      updated: Date.now(),
      content: entry.text + summary,
    }
    update((s) => ({ notes: [item, ...s.notes] }))
    setOpen(false)
    toast('已将回复和来源保存到资料笔记')
  }
  const list = chosen.length && !full ? chosen : sources
  return (
    <>
      <div className="source-links">
        <button onClick={() => setOpen(true)} className="text-btn">
          <Globe2 size={15} />
          {chosen.length ? '引用 ' + chosen.length + ' 个来源' : '查阅 ' + sources.length + ' 个网页'}
        </button>
        {(chosen.length ? chosen : sources).slice(0, 3).map((s, i) => (
          <a
            href={s.url}
            key={s.url}
            title={s.title}
            onClick={(e) => {
              e.preventDefault()
              void platform.openUrl(s.url).catch(warn)
            }}
          >
            {i + 1} · {new URL(s.url).hostname.replace(/^www\./, '')}
            <ArrowUpRight size={13} />
          </a>
        ))}
      </div>
      {open && (
        <Modal
          title="网页来源"
          close={() => setOpen(false)}
          hint={
            '模型返回 ' +
            sources.length +
            ' 个网页' +
            (reads ? '，进行了 ' + reads + ' 次联网操作' : '') +
            '。请打开原文核对。'
          }
          foot={
            <>
              <IconButton label="复制来源" icon={Copy} onClick={() => void copyText(summary).catch(warn)} />
              <button className="btn" onClick={note}>
                <Bookmark size={14} />
                保存笔记
              </button>
              <button
                className="btn primary"
                onClick={() =>
                  openStudio({ kind: 'document', title: '资料整理', text: entry.text + summary })
                }
              >
                转为文稿
              </button>
            </>
          }
        >
          {chosen.length > 0 && chosen.length < sources.length && (
            <div className="switch-tabs">
              <button data-active={!full} onClick={() => all(false)}>
                已引用 {chosen.length}
              </button>
              <button data-active={full} onClick={() => all(true)}>
                全部检索 {sources.length}
              </button>
            </div>
          )}
          {list.map((s, index) => {
            const fragment = contextText(entry, s)
            return (
              <article key={s.url} className="source-preview">
                <small>
                  {index + 1} · {new URL(s.url).hostname}
                  {s.date ? ' · ' + s.date.slice(0, 10) : ''}
                </small>
                <a
                  href={s.url}
                  onClick={(e) => {
                    e.preventDefault()
                    void platform.openUrl(s.url).catch(warn)
                  }}
                >
                  {s.title} <SquareArrowOutUpRight size={14} />
                </a>
                {s.snippet && <p>{s.snippet}</p>}
                {fragment && <blockquote>对应的回答片段　{fragment}</blockquote>}
              </article>
            )
          })}
        </Modal>
      )}
    </>
  )
}
