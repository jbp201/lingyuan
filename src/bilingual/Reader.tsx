import { useMemo, useRef, useState } from 'react'
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  FilePenLine,
  Pencil,
  Search,
  StickyNote,
} from 'lucide-react'
import { asRanges, parsePages } from '../scan/ranges'
import { IconButton, Modal } from '../ui/primitives'
import { ReadingText } from './ReadingText'
import type { Library } from './library'
import { marksDiffer } from './passages'
import { label, locationOf, pending, sourceOf, statusOf, targetOf, type Reading, type Term } from './model'
import { missingTerms, numbersDiffer, type Matcher } from './terms'

const perGroup = 12
const filters = {
  all: '全部段落',
  pending: '待译',
  translated: '已有译文',
  reviewed: '已校对',
  trouble: '需重试',
  candidate: '候选译文',
  verify: '校对提示',
  note: '有笔记',
}
type Props = {
  book: Reading
  library: Library
  checked: Set<number>
  check: (next: Set<number>) => void
  match: Matcher
  busy: boolean
  edit: (index: number) => void
  terms: (entry: Term) => void
  settings: () => void
}

export function Reader({ book, library, checked, check, match, busy, edit, terms, settings }: Props) {
  const scroll = useRef<HTMLDivElement>(null)
  const [part, turn] = useState(Math.floor((book.anchor ?? 0) / perGroup))
  const [filter, change] = useState<keyof typeof filters>('all')
  const [query, search] = useState('')
  const meta = useMemo(
    () =>
      book.rows.map((row, i) => {
        const source = sourceOf(row),
          target = targetOf(row)
        const translated = !pending(row)
        const missing =
          !!row.target.trim() && missingTerms(source, target, match, book.direction).length > 0
        const digits = !!row.target.trim() && numbersDiffer(source, target)
        const marks = !!row.target.trim() && marksDiffer(source, target)
        return { row, i, source, target, translated, missing, digits, marks }
      }),
    [book, match],
  )
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return meta.filter(({ row, source, target, translated, missing, digits, marks }) => {
      if (q && !(source + '\n' + target + '\n' + (row.note ?? '')).toLowerCase().includes(q)) return false
      switch (filter) {
        case 'pending':
          return !translated
        case 'translated':
          return !!row.target.trim()
        case 'reviewed':
          return !!row.reviewed
        case 'trouble':
          return !!row.failure
        case 'candidate':
          return !!row.candidate
        case 'verify':
          return digits || missing || marks
        case 'note':
          return !!row.note
        default:
          return true
      }
    })
  }, [meta, query, filter])
  const completed = meta.filter((r) => r.translated).length
  const reviewed = book.rows.filter((r) => r.reviewed).length
  const groups = Math.ceil(shown.length / perGroup)
  const group = Math.max(0, Math.min(part, groups - 1))
  const visible = shown.slice(group * perGroup, (group + 1) * perGroup)
  const needs = shown.filter((r) => !r.translated).map((r) => r.i)
  function turnTo(index: number, remember: boolean) {
    turn(index)
    if (scroll.current) scroll.current.scrollTop = 0
    if (remember && !busy && !query && filter === 'all')
      library.update({ ...book, anchor: index * perGroup })
  }
  function toggle(index: number) {
    const next = new Set(checked)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    check(next)
  }
  return (
    <>
      <div className="lybi-scroll" ref={scroll}>
        <div className="lybi-page">
          <div className="lybi-heading">
            <div className="lybi-title">
              <h1 title={book.title}>{book.title}</h1>
              <IconButton label="精读设置" icon={Pencil} onClick={settings} disabled={busy} size={16} />
            </div>
            <div className="lybi-subtitle">
              <span>{label(book.direction)}</span>
              <span>{book.origin}</span>
              <span>
                完成 {completed}/{book.rows.length} 段
              </span>
              <span>已校对 {reviewed} 段</span>
            </div>
          </div>
          <div className="lybi-progress" aria-hidden>
            <i style={{ width: (completed / book.rows.length) * 100 + '%' }} />
            <b style={{ width: (reviewed / book.rows.length) * 100 + '%' }} />
          </div>
          {!!book.skipped.length && (
            <p className="lybi-caution">第 {asRanges(book.skipped)} 页未提取到文字，未纳入精读。</p>
          )}
          {book.origin === 'PDF' && (
            <p className="lybi-hint">请核对多栏顺序、公式和可能被遮盖的原文，再勾选送译。</p>
          )}
          {book.origin === '精读示例' && (
            <p className="lybi-hint lybi-sample-detail">示例使用自编语料，公式和引文编号仅供练习。</p>
          )}
          <div className="lybi-filter">
            <label className="search-box">
              <Search size={15} />
              <input
                value={query}
                aria-label="篇内查找"
                placeholder="篇内查找"
                type="search"
                onChange={(e) => {
                  search(e.target.value)
                  turnTo(0, false)
                }}
              />
            </label>
            <select
              aria-label="段落筛选"
              value={filter}
              className="input"
              onChange={(e) => {
                change(e.target.value as keyof typeof filters)
                turnTo(0, false)
              }}
            >
              {Object.entries(filters).map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
            <button
              className="text-btn"
              disabled={busy || !needs.length || needs.every((n) => checked.has(n))}
              title="勾选筛选结果中的全部待译段落"
              onClick={() => check(new Set([...checked, ...needs]))}
            >
              勾选待译
            </button>
          </div>
          {!visible.length && <p className="lybi-nothing">没有符合条件的段落。</p>}
          {visible.map(({ row, i, source, target, missing, digits, marks }) => {
            const picked = checked.has(i)
            const hits = [...new Set(match(source).map((m) => m.term))]
            return (
              <article key={i} data-passage={i + 1} className="lybi-pair" data-picked={picked}>
                <header>
                  <label className="lybi-check">
                    <input
                      type="checkbox"
                      aria-label={`勾选第 ${i + 1} 段`}
                      checked={picked}
                      disabled={busy}
                      onChange={() => toggle(i)}
                    />
                    <b>{String(i + 1).padStart(2, '0')}</b>
                    <span>{locationOf(row)}</span>
                  </label>
                  <button
                    className="lybi-state"
                    data-flag={!!row.failure || !!row.candidate}
                    data-review={!!row.reviewed}
                    disabled={busy}
                    onClick={() => edit(i)}
                  >
                    {statusOf(row)}
                  </button>
                  {!!row.target.trim() && (
                    <IconButton
                      label={row.reviewed ? `取消第 ${i + 1} 段校对` : `标记第 ${i + 1} 段已校对`}
                      icon={row.reviewed ? CheckCircle2 : Circle}
                      disabled={busy}
                      size={17}
                      onClick={() => library.edit(i, { ...row, reviewed: !row.reviewed })}
                    />
                  )}
                  <IconButton
                    label={`校改第 ${i + 1} 段`}
                    icon={FilePenLine}
                    onClick={() => edit(i)}
                    disabled={busy}
                  />
                </header>
                <div className="lybi-parallel">
                  <div className="lybi-side">
                    <span>
                      {book.direction === 'en-zh' ? 'EN' : '中'}
                      {row.ocr ? ' · 识别' : ''}
                      {row.correction ? ' · 校正' : ''}
                    </span>
                    <p className="lybi-text" lang={book.direction === 'en-zh' ? 'en' : 'zh'}>
                      <ReadingText value={source} direction={book.direction} match={match} />
                    </p>
                  </div>
                  <div className="lybi-side">
                    <span>{book.direction === 'en-zh' ? '中' : 'EN'}</span>
                    {target.trim() ? (
                      <p className="lybi-text" lang={book.direction === 'en-zh' ? 'zh' : 'en'}>
                        <ReadingText value={target} direction={book.direction} />
                      </p>
                    ) : (
                      <button disabled={busy} className="lybi-fillin" onClick={() => edit(i)}>
                        <Pencil size={15} />
                        手动填写译文
                      </button>
                    )}
                  </div>
                </div>
                {!!hits.length && (
                  <div className="lybi-matches">
                    {hits.slice(0, 4).map((term) => (
                      <button key={term.en} disabled={busy} onClick={() => terms(term)}>
                        {term.en} · {term.zh}
                      </button>
                    ))}
                    {hits.length > 4 && <span>另 {hits.length - 4} 条</span>}
                  </div>
                )}
                {!!row.note && (
                  <div className="lybi-note">
                    <StickyNote size={14} />
                    <span>{row.note}</span>
                  </div>
                )}
                {!!row.failure && <p className="lybi-error">{row.failure}</p>}
                {(digits || missing || marks) && (
                  <p className="lybi-caution">
                    {digits && '数字有差异。'}
                    {marks && '公式或引文等内容待核。'}
                    {missing && '术语用词待核。'}
                  </p>
                )}
              </article>
            )
          })}
        </div>
      </div>
      {groups > 1 && (
        <nav className="lybi-paging" aria-label="段落分组">
          <IconButton
            icon={ChevronLeft}
            label="上一组"
            disabled={!group}
            onClick={() => turnTo(group - 1, true)}
          />
          <select
            aria-label="跳至段落组"
            value={group}
            onChange={(e) => turnTo(Number(e.target.value), true)}
          >
            {Array.from({ length: groups }, (_, n) => (
              <option key={n} value={n}>
                {n * perGroup + 1} – {Math.min(shown.length, (n + 1) * perGroup)} / {shown.length} 段
              </option>
            ))}
          </select>
          <IconButton
            icon={ChevronRight}
            label="下一组"
            disabled={group >= groups - 1}
            onClick={() => turnTo(group + 1, true)}
          />
        </nav>
      )}
    </>
  )
}

export function SelectionDialog({
  book,
  checked,
  apply,
  close,
}: {
  book: Reading
  checked: Set<number>
  apply: (next: Set<number>) => void
  close: () => void
}) {
  const [text, set] = useState(asRanges([...checked].sort((a, b) => a - b).map((i) => i + 1)))
  const count = book.rows.length
  const { pages, error } = parsePages(text, count, count)
  const selected = pages.map((n) => n - 1)
  return (
    <Modal
      title="按段号勾选"
      extra="lybi-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={!!error} onClick={() => apply(new Set(selected))}>
            <Check size={16} />
            确认勾选 {selected.length} 段
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span>全篇段号 · 共 {count} 段</span>
          <input
            value={text}
            maxLength={9000}
            placeholder="如 1, 3-6, 9"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <div className="lybi-inline">
          <button className="text-btn" onClick={() => set(`1-${count}`)}>
            全篇
          </button>
          <button
            className="text-btn"
            onClick={() => set(asRanges(book.rows.flatMap((r, i) => (pending(r) ? [i + 1] : []))))}
          >
            全部待译
          </button>
          <button className="text-btn" onClick={() => set('')}>
            清空选择
          </button>
        </div>
        {error && (
          <p className="lybi-error" role="alert">
            {error}
          </p>
        )}
        <p className="lybi-hint">
          这会替换当前勾选。只含公式或引文的段落在发送时跳过。只有核对并确认后才调用模型。
        </p>
      </div>
    </Modal>
  )
}
