import { useEffect, useRef, useState } from 'react'
import { BookOpenText, ChevronRight, FilePlus2, FolderOpen, Import, Search } from 'lucide-react'
import { id, scope, safeError, short, when } from '../core/app'
import type { Thread } from '../core/types'
import { type StudioSummary } from '../studio/contract'
import { createStudioItem, listStudioItems } from '../studio/library'
import { waitForDeparture } from '../studio/recovery'
import { Spinner, errorCaption } from '../ui/primitives'
import { choosePaper, recentPapers } from './state'

export default function Library({ thread }: { thread: Thread }) {
  const [query, search] = useState('')
  const [papers, set] = useState<StudioSummary[]>()
  const [status, notify] = useState('')
  const [issue, fail] = useState('')
  const [count, more] = useState(40)
  const [owner] = useState(scope)
  const control = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  const [version, retry] = useState(0)
  useEffect(() => {
    alive.current = true
    let on = true
    void waitForDeparture(owner)
      .then(() => listStudioItems(owner))
      .then((items) => {
        if (on && owner === scope()) set(items.filter((x) => x.kind === 'document'))
      })
      .catch((e) => {
        if (on) {
          fail(safeError(e))
          set([])
        }
      })
    return () => {
      alive.current = false
      on = false
    }
  }, [owner, version])
  const create = async (file?: File) => {
    if (status) return
    fail('')
    notify(file ? '正在提取文稿…' : '正在新建…')
    try {
      if (file && (!/\.(docx|md|markdown|txt)$/i.test(file.name) || file.size > 50 * 1024 * 1024))
        throw Error('请选择 50 MB 内的 DOCX、Markdown 或 TXT。')
      const input = file ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : undefined
      if (!alive.current || owner !== scope()) return
      const item = await createStudioItem(
        { kind: 'document', id: id(), file: input, title: file ? undefined : '未命名文稿' },
        owner,
      )
      if (!alive.current || owner !== scope()) return
      if (item.kind !== 'document') throw Error('请从科研办公打开这份文件。')
      choosePaper(thread.id, item.id)
    } catch (e) {
      fail(safeError(e))
    } finally {
      if (alive.current) notify('')
    }
  }
  const recent = recentPapers(thread)
  const ranks = new Map(recent.map((k, i) => [k, i]))
  const list = (papers || [])
    .filter(
      (item) =>
        !query.trim() ||
        [item.title, item.preview].some((text) => text.toLowerCase().includes(query.trim().toLowerCase())),
    )
    .sort(
      (a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity) || b.updatedAt - a.updatedAt,
    )
  return (
    <div className="ly-writing-library">
      <header>
        <span>
          <BookOpenText size={26} />
        </span>
        <h2>打开一份文稿</h2>
        <p>在对话旁继续写作，选中文字再请灵元修改。打开文稿不会将内容发给模型。</p>
      </header>
      <input
        type="file"
        hidden
        accept=".docx,.md,.markdown,.txt"
        ref={control}
        onChange={(e) => {
          const item = e.target.files?.[0]
          e.currentTarget.value = ''
          if (item) void create(item)
        }}
      />
      <div className="ly-writing-create">
        <button className="btn primary" disabled={!!status} onClick={() => void create()}>
          <FilePlus2 size={16} />
          新建文稿
        </button>
        <button className="btn" disabled={!!status} onClick={() => control.current?.click()}>
          <Import size={16} />
          导入文件
        </button>
      </div>
      {status && (
        <p className="row" role="status">
          <Spinner />
          {status}
        </p>
      )}
      {errorCaption(issue)}
      {issue && (
        <button
          className="text-btn"
          onClick={() => {
            fail('')
            retry((v) => v + 1)
          }}
        >
          刷新作品列表
        </button>
      )}
      {papers?.length ? (
        <label className="ly-writing-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="搜索文稿"
            placeholder="搜索本机文稿"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      ) : null}
      {papers ? (
        <div className="ly-writing-books">
          {list.slice(0, count).map((item) => (
            <button key={item.id} disabled={!!status} onClick={() => choosePaper(thread.id, item.id)}>
              <FolderOpen size={17} />
              <span>
                <b>{item.title}</b>
                <small>
                  {ranks.has(item.id) ? '此对话 · ' : ''}
                  {when(item.updatedAt)}
                  {item.preview && ' · ' + short(item.preview, 52)}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
          {!list.length && (
            <p className="footnote">
              {query
                ? '没有符合条件的文稿。'
                : '可从空白页开始，或导入 DOCX、Markdown、TXT。导入以可编辑正文为主，请保留原文件。'}
            </p>
          )}
          {list.length > count && (
            <button className="text-btn" onClick={() => more(count + 40)}>
              继续显示
            </button>
          )}
        </div>
      ) : (
        <Spinner />
      )}
    </div>
  )
}
