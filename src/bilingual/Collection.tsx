import { useState } from 'react'
import { BookOpen, Check, Search, Trash2 } from 'lucide-react'
import { safeError } from '../core/app'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import { DirectionSwitch } from './ImportDialog'
import type { Library } from './library'
import { label, readingTitle, type Index, type Reading, type Summary } from './model'

export function Collection({
  library,
  index,
  close,
}: {
  library: Library
  index: Index
  close: () => void
}) {
  const [query, search] = useState('')
  const [removing, ask] = useState<Summary>()
  const [problem, fail] = useState('')
  const [busy, wait] = useState(false)
  const found = index.items.filter((entry) =>
    entry.title.toLowerCase().includes(query.trim().toLowerCase()),
  )
  async function run(entry: Summary, remove: boolean) {
    wait(true)
    fail('')
    try {
      if (remove) await library.remove(entry.id)
      else await library.choose(entry.id)
      if (!remove || index.items.length <= 1) close()
      ask(undefined)
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title={removing ? '删除这篇精读？' : '我的精读'}
      extra="lybi-modal"
      close={() => {
        if (!busy) close()
      }}
      foot={
        removing ? (
          <>
            <button className="btn" disabled={busy} onClick={() => ask(undefined)}>
              取消
            </button>
            <button className="btn negative" disabled={busy} onClick={() => void run(removing, true)}>
              确认删除
            </button>
          </>
        ) : undefined
      }
    >
      <div className="stack" inert={busy}>
        {problem && (
          <p className="lybi-error" role="alert">
            {problem}
          </p>
        )}
        {busy && <Spinner />}
        {removing ? (
          <p>
            将删除「{removing.title}
            」的本机精读记录、译文与笔记，无法撤销。术语、原件和已导出的副本不受影响。
          </p>
        ) : (
          <>
            <label className="search-box">
              <Search size={16} />
              <input
                aria-label="查找精读"
                placeholder="按标题查找"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {!found.length && <p className="lybi-hint">没有匹配的精读。</p>}
            <div className="lybi-list">
              {found.map((entry) => (
                <div key={entry.id}>
                  <button className="lybi-pick" onClick={() => void run(entry, false)}>
                    {entry.id === index.current ? (
                      <Check size={18} className="accent" />
                    ) : (
                      <BookOpen size={17} />
                    )}
                    <span>
                      <strong>{entry.title}</strong>
                      <small>
                        {label(entry.direction)} · {entry.translated} / {entry.count} 段 ·{' '}
                        {new Date(entry.updated).toLocaleDateString()}
                      </small>
                    </span>
                  </button>
                  <IconButton label={`删除精读 ${entry.title}`} icon={Trash2} onClick={() => ask(entry)} />
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

export function Settings({ library, book, close }: { library: Library; book: Reading; close: () => void }) {
  const [title, name] = useState(book.title)
  const [direction, change] = useState(book.direction)
  const copy =
    direction !== book.direction &&
    book.rows.some((row) => row.target || row.draft || row.note || row.reviewed || row.candidate)
  function save() {
    const value = readingTitle(title, book.rows[0].original)
    const rows = book.rows.map((row) => ({
      original: row.original,
      line: row.line,
      offset: row.offset,
      length: row.length,
      page: row.page,
      correction: row.correction,
      ocr: row.ocr,
      keep: row.keep,
      target: '',
    }))
    library.update(
      copy
        ? {
            ...book,
            id: crypto.randomUUID(),
            title: value === book.title ? value + ' · 副本' : value,
            direction,
            rows,
            anchor: 0,
          }
        : { ...book, title: value, direction, rows: direction === book.direction ? book.rows : rows },
    )
    close()
  }
  return (
    <Modal
      title="精读设置"
      extra="lybi-modal"
      small
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!title.trim()} onClick={save}>
            {copy ? '创建副本' : '保存设置'}
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span>篇名</span>
          <input value={title} maxLength={90} onChange={(e) => name(e.target.value)} />
        </label>
        <DirectionSwitch value={direction} change={change} />
        {copy && (
          <p className="lybi-caution">更改方向将使用同一原文创建新副本。已有译文和笔记保留在原篇。</p>
        )}
        <p className="lybi-hint">
          来源为{book.origin}。本机精读保存的是文字副本，原件后续修改不会同步到这里。
        </p>
      </div>
    </Modal>
  )
}
