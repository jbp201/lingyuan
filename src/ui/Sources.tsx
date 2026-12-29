import { useMemo, useState } from 'react'
import { ArrowUpRight, Bookmark, Copy, Globe2, Search, SquareArrowOutUpRight, Table2 } from 'lucide-react'
import type { ChatEntry, Thread } from '../core/types'
import { openStudio, update, id, toast, short, warn, patchThread, scope, threadById } from '../core/app'
import { notifyThread } from '../core/runner'
import { copyText } from '../core/clipboard'
import { platform } from '../platform'
import { IconButton, Modal, Spinner } from './primitives'
import { uniqueSources, sourceList, contextText, sourceSheet, preferredSources } from '../web-work/sources'
import '../web-work/source-sheet.css'
export { sourceList }

export function Sources({ entry, thread }: { entry: ChatEntry; thread?: Thread }) {
  const [open, setOpen] = useState(false)
  const [full, all] = useState(false)
  const [selected, choose] = useState<Set<string>>()
  const [saving, wait] = useState(false)
  const [query, find] = useState('')
  const sources = useMemo(() => uniqueSources(entry), [entry.rounds, entry.sharedSources])
  const chosen = sources.filter((s) => s.cited)
  const reads = entry.rounds?.reduce((count, r) => count + (r.web?.calls || 0), 0) || 0
  if (!sources.length) {
    if (!entry.web || entry.web === 'off' || entry.state !== 'done') return null
    return <p className="footnote">服务没有返回可核对的网页出处，本次只保留回答。</p>
  }
  const summary = sourceList(entry)
  const close = () => {
    if (saving) return
    setOpen(false)
    choose(undefined)
    find('')
  }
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
    close()
    toast('已将回复和来源保存到资料笔记')
  }
  const words = query.trim().toLowerCase().split(/\s+/u)
  const list = selected
    ? sources.filter((s) =>
        words.every((word) =>
          [s.title, s.url, s.date, s.snippet].some((field) => field.toLowerCase().includes(word)),
        ),
      )
    : chosen.length && !full
      ? chosen
      : sources
  const picks = selected ? sources.filter((s) => selected.has(s.url)) : []
  const include = (urls: string[], add: boolean) => {
    choose((prev) => {
      const next = new Set(prev)
      for (const url of urls) {
        if (add) next.add(url)
        else next.delete(url)
      }
      return next
    })
  }
  const complete = !!list.length && list.every((s) => selected?.has(s.url))
  const makeSheet = async () => {
    if (saving || !picks.length) return
    const owner = scope()
    wait(true)
    try {
      const { createWork } = await import('../studio/library')
      if (owner !== scope()) return
      const title = '来源核对表 · ' + short(thread?.title || picks[0].title, 48)
      const work = await createWork(
        title,
        { kind: 'sheet', active: 0, sheets: [sourceSheet(picks, entry.text)] },
        owner,
      )
      if (owner !== scope()) return
      if (thread && !thread.origin && threadById(thread.id)?.entries.some((item) => item.id === entry.id)) {
        patchThread(thread.id, (t) => ({
          updated: Math.max(t.updated + 1, Date.now()),
          entries: t.entries.map((m) =>
            m.id !== entry.id
              ? m
              : {
                  ...m,
                  artifacts: [...(m.artifacts ?? []), { id: work.id, title: work.title, kind: 'sheet' }],
                },
          ),
        }))
        notifyThread(thread.id, true)
      }
      setOpen(false)
      openStudio({ kind: 'sheet', itemId: work.id })
    } catch (err) {
      if (owner === scope()) warn(err)
    } finally {
      wait(false)
    }
  }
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
          title={selected ? '来源核对表' : '网页来源'}
          close={close}
          hint={
            selected
              ? '在本机生成 Excel，包含出处、摘要、回答片段和核对栏。勾选后仍需阅读原文。'
              : '模型返回 ' +
                sources.length +
                ' 个网页' +
                (reads ? '，进行了 ' + reads + ' 次联网操作' : '') +
                '。请打开原文核对。'
          }
          foot={
            selected ? (
              <>
                <button
                  className="text-btn"
                  onClick={() => {
                    choose(undefined)
                    find('')
                  }}
                  disabled={saving}
                >
                  返回来源
                </button>
                <button
                  className="btn primary"
                  onClick={() => void makeSheet()}
                  disabled={!picks.length || saving}
                >
                  {saving ? <Spinner /> : <Table2 size={16} />} 生成 Excel · {picks.length}
                </button>
              </>
            ) : (
              <>
                <IconButton
                  label="复制来源"
                  icon={Copy}
                  onClick={() => void copyText(summary).catch(warn)}
                />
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
            )
          }
        >
          <div className="ly-web-ledger">
            {selected ? (
              <>
                <label className="ly-web-filter">
                  <Search size={16} />
                  <input
                    aria-label="搜索网页来源"
                    type="search"
                    placeholder="标题、网站、日期或摘要"
                    value={query}
                    onChange={(e) => find(e.target.value)}
                  />
                </label>
                <div className="ly-web-ledger-actions">
                  <span>
                    {list.length} 条 · 已选 {picks.length}
                  </span>
                  <button
                    className="text-btn"
                    disabled={!list.length || saving}
                    onClick={() =>
                      include(
                        list.map((s) => s.url),
                        !complete,
                      )
                    }
                  >
                    {complete ? '取消本组勾选' : '全选本组'}
                  </button>
                </div>
              </>
            ) : (
              <>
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
                <button
                  className="text-btn ly-web-make"
                  disabled={entry.state === 'running'}
                  onClick={() =>
                    choose(new Set((full ? sources : preferredSources(sources)).map((s) => s.url)))
                  }
                >
                  <Table2 size={16} /> 做来源核对表
                </button>
              </>
            )}
          </div>
          {selected && !list.length && <p className="footnote">没有匹配的网页。清空关键词查看全部来源。</p>}
          {list.map((s, index) => {
            const fragment = contextText(entry.text, s)
            return (
              <article key={s.url} className="source-preview">
                {selected ? (
                  <label className="ly-web-tick">
                    <input
                      type="checkbox"
                      disabled={saving}
                      checked={selected.has(s.url)}
                      aria-label={'选择 ' + s.title}
                      onChange={(e) => include([s.url], e.target.checked)}
                    />
                    <span>
                      {s.cited ? '回答有引用' : '仅检索到'}　{new URL(s.url).hostname}
                      {s.date ? ' · ' + s.date.slice(0, 10) : ''}
                    </span>
                  </label>
                ) : (
                  <small>
                    {index + 1} · {new URL(s.url).hostname}
                    {s.date ? ' · ' + s.date.slice(0, 10) : ''}
                  </small>
                )}
                <a
                  href={s.url}
                  onClick={(event) => {
                    event.preventDefault()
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
