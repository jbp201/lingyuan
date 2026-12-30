import { useEffect, useMemo, useRef, useState, type KeyboardEvent as KeyEvent } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  CornerDownLeft,
  ListOrdered,
  Plus,
  Search,
  WrapText,
  X,
} from 'lucide-react'
import { asQuote, maxQuoted } from '../materials/mentions/quoteDraft'
import { selected as addAttachment } from '../core/material'
import { safeError, scope, useStoreStatus, threadById, ui } from '../core/app'
import { copyText } from '../core/clipboard'
import { IconButton, Spinner } from '../ui/primitives'
import TextSurface from '../project-preview/TextSurface'
import { searchText, type HitList, type Span } from '../project-preview/lines'
import { combine, insertRange, readSource, safeSpan, windowFor, type TextSource } from './document'
import './reader.css'

type Target = { span: Span; kind: 'user' | 'hit' | 'line'; hit?: number }
type Props = { source: TextSource; close?: () => void }
const count = (n: number) => n.toLocaleString('zh-CN')

export default function Reader({ source, close }: Props) {
  const [owner] = useState(scope)
  const [targetThread] = useState(() => (!close && ui().page === 'thread' ? ui().thread : undefined))
  const original = () => {
    if (!targetThread || owner !== scope() || ui().page !== 'thread' || ui().thread !== targetThread)
      return false
    const thread = threadById(targetThread)
    return (
      !!thread &&
      !thread.origin &&
      thread.entries.some((entry) =>
        entry.outputs?.some((set) =>
          set.files.some((file) => file.path === source.name && file.text === source.text),
        ),
      )
    )
  }
  const owned = useStoreStatus((s) => s.ready && s.scope === owner)
  const view = useMemo(
    () => readSource(source),
    [source.name, source.text, source.firstLine, source.firstColumn],
  )
  const { doc, initial, first } = view
  const root = useRef<HTMLElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const preview = useRef<HTMLTextAreaElement>(null)
  const cursor = useRef(initial?.from ?? 0)
  const anchor = useRef<number | undefined>(undefined)
  const [target, set] = useState<Target | undefined>(() =>
    initial ? { kind: 'line', span: initial } : undefined,
  )
  const [page, turn] = useState(() => doc.pageOf(initial?.from ?? 0))
  const [goto, locate] = useState<string>()
  const [term, type] = useState('')
  const [exact, matchCase] = useState(false)
  const [hits, store] = useState<HitList>()
  const [busy, wait] = useState(false)
  const [wrap, changeWrap] = useState(true)
  const [items, keep] = useState<Span[]>([])
  const [checking, review] = useState(false)
  const [labelled, labels] = useState(false)
  const [status, note] = useState('')
  const [problem, alert] = useState('')
  const entering = goto !== undefined
  const selection = target?.span
  const selected = selection && selection.to > selection.from ? selection : undefined
  const focus = target?.kind !== 'user' ? selection : undefined
  const slice = useMemo(() => windowFor(doc, page, focus), [doc, page, focus])
  const visible = useMemo(
    () => ({ ...slice, first: slice.first + first - 1, last: slice.last + first - 1 }),
    [slice, first],
  )
  const marks = useMemo(() => {
    const found = hits?.within(slice) ?? []
    // The shared index limits simultaneous decoration to 1,000 hits. Keep
    // the requested occurrence visible even in a very dense generated file.
    if (target?.kind === 'hit') {
      const from = target.span.from - slice.from,
        to = target.span.to - slice.from
      if (
        from >= 0 &&
        to <= slice.to - slice.from &&
        !found.some((item) => item.from === from && item.to === to)
      )
        found.push({ from, to })
    }
    return found
  }, [hits, slice, target])
  const merged = useMemo(
    () => (checking ? combine(view, items, source.name, labelled) : ''),
    [view, items, source.name, labelled, checking],
  )

  function clear() {
    note('')
    alert('')
  }
  function aim(span: Span, kind: Target['kind'] = 'line', hit?: number) {
    if (!safeSpan(doc.text, span)) return
    cursor.current = span.from
    set({ span, kind, hit })
    turn(doc.pageOf(span.from))
    clear()
  }
  function user(span: Span) {
    anchor.current = view.locate(span.from).line
    aim(span, 'user')
  }
  function line(n: number, extend: boolean) {
    const start = extend ? (anchor.current ?? n) : n
    anchor.current = start
    aim(view.selectLines(Math.min(start, n), Math.max(start, n)))
  }
  function selectHit(list: HitList, index: number) {
    const span = list.at(index)
    anchor.current = view.locate(span.from).line
    aim(span, 'hit', index)
  }
  function move(delta: number) {
    if (!hits?.count || busy) return
    let index = target?.hit
    if (index === undefined) {
      let a = 0,
        b = hits.count
      while (a < b) {
        const mid = (a + b) >>> 1
        if (hits.at(mid).from < cursor.current) a = mid + 1
        else b = mid
      }
      index = delta > 0 ? a - 1 : a
    }
    selectHit(hits, (index + delta + hits.count) % hits.count)
  }
  function clearHit() {
    store(undefined)
    if (target?.kind === 'hit') set(undefined)
    clear()
  }
  const point = useRef(selectHit)
  point.current = selectHit
  useEffect(() => {
    store(undefined)
    wait(false)
    if (!term || !owned) return
    const ctrl = new AbortController()
    const near = cursor.current
    wait(true)
    const timer = window.setTimeout(() => {
      void searchText(doc.text, term, exact, near, ctrl.signal)
        .then((list) => {
          if (ctrl.signal.aborted) return
          store(list)
          if (list.count) point.current(list, list.index)
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) alert(safeError(e))
        })
        .finally(() => {
          if (!ctrl.signal.aborted) wait(false)
        })
    }, 100)
    return () => {
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [doc, term, exact, owned])
  function focusField() {
    requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true })
      field.current?.select()
    })
  }
  function panel(toLine: boolean) {
    clear()
    review(false)
    const here = view.locate(cursor.current)
    locate(toLine ? String(here.line) : undefined)
    focusField()
  }
  function go() {
    if (goto === undefined) return
    try {
      const span = view.go(goto)
      anchor.current = view.locate(span.from).line
      aim(span)
      locate(undefined)
      requestAnimationFrame(() => root.current?.focus({ preventScroll: true }))
    } catch (e) {
      alert(safeError(e))
    }
  }
  function shift(next: number) {
    if (next < 0 || next >= doc.blocks.length) return
    turn(next)
    set(undefined)
    cursor.current = doc.blocks[next].from
    anchor.current = undefined
    clear()
  }
  function add() {
    if (!selected) return
    try {
      const next = insertRange(doc.text, items, selected)
      keep(next)
      clear()
      note('已收录 ' + next.length + ' 段')
    } catch (e) {
      alert(safeError(e))
    }
  }
  function back() {
    review(false)
    clear()
    requestAnimationFrame(() => root.current?.focus({ preventScroll: true }))
  }
  function cite() {
    clear()
    if (!owned || !original()) return alert('原对话或文件已变化，请重新选择。')
    if (merged.length > maxQuoted) return alert('作为本轮材料时最多 24,000 字符，请减少选段或直接复制。')
    const other = ui().attachments
    try {
      if (other.some((item) => item.sourceVersion || item.work?.focused)) throw Error('请先完成作品修订。')
      addAttachment(
        asQuote(
          { name: '文件摘录.txt', text: merged, chars: merged.length, count: items.length, reason: '' },
          other,
        ),
      )
      note('已放入本轮材料，关闭预览后可继续编辑。')
    } catch (e) {
      alert(safeError(e))
    }
  }
  async function copy(text: string) {
    if (!text || owner !== scope() || !owned || !root.current) return
    clear()
    try {
      await copyText(text)
      if (root.current && owner === scope()) note('已复制 ' + count(text.length) + ' 字符')
    } catch {
      if (!root.current || owner !== scope()) return
      if (checking) {
        preview.current?.focus()
        preview.current?.select()
      }
      alert('无法写入剪贴板，请手动复制。')
    }
  }
  function typed(event: KeyEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (entering) go()
      else move(event.shiftKey ? -1 : 1)
    }
  }
  // Handle shortcuts even if the parent dialog's file selector still has
  // focus, but never take them away from another, newer modal.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || !owned)
        return
      const el = root.current
      if (!el?.getClientRects().length) return
      const top = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
      if (top ? el.closest('dialog') !== top : !el.contains(event.target as Node | null)) return
      const mod = event.metaKey || event.ctrlKey
      const k = event.key.toLowerCase()
      if (k === 'escape' && (checking || entering || close)) {
        if (checking) back()
        else if (entering) panel(false)
        else close?.()
      } else if (mod && !event.shiftKey && (k === 'f' || k === 'g')) panel(k === 'g')
      else if (k === 'f3' && !mod && !entering && !checking) move(event.shiftKey ? -1 : 1)
      else return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  if (!owned) return null
  const indicator = busy
    ? '查找中'
    : term
      ? hits?.count
        ? target?.hit !== undefined
          ? target.hit + 1 + '/' + hits.count
          : count(hits.count) + ' 处'
        : '未匹配'
      : ''
  const label = selection
    ? view.label(selection)
    : 'L' + visible.first + (visible.last === visible.first ? '' : '–' + visible.last)
  const clipped = !!selected && selected.to > slice.to
  const pageNote = doc.blocks[page].fragment
    ? '当前为长行片段，从第 ' + view.locate(slice.from).column + ' 列起。'
    : ''
  const retained = !!selected && items.some((s) => s.from <= selected.from && s.to >= selected.to)
  return (
    <section ref={root} className="lytr" tabIndex={-1} aria-label="只读文字查看器" data-dialog={!!close}>
      <div className="lytr-tools" hidden={checking}>
        <label className="lytr-field">
          {entering ? <ListOrdered size={15} /> : <Search size={15} />}
          <input
            ref={field}
            aria-label={entering ? '行号、行列或行范围' : '在当前文字中查找'}
            type={entering ? 'text' : 'search'}
            placeholder={entering ? '行号、起止行或行:列' : '查找文字'}
            title={
              entering ? '输入行号、起止行（如 2–5）或行:列（如 2:4）' : 'Enter 下一处，Shift+Enter 上一处'
            }
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={entering ? 27 : 300}
            value={goto ?? term}
            onKeyDown={typed}
            onChange={(e) => {
              if (entering) {
                locate(e.target.value)
                clear()
              } else {
                clearHit()
                type(e.target.value)
              }
            }}
          />
          {!entering && indicator && <small role="status">{busy ? <Spinner /> : indicator}</small>}
        </label>
        {entering ? (
          <>
            <IconButton icon={CornerDownLeft} label="定位" size={16} onClick={go} />
            <IconButton icon={X} label="返回查找" size={16} onClick={() => panel(false)} />
          </>
        ) : (
          <>
            <button
              type="button"
              className="lytr-case"
              aria-label="查找区分大小写"
              aria-pressed={exact}
              title="区分大小写"
              onClick={() => {
                clearHit()
                matchCase(!exact)
              }}
            >
              Aa
            </button>
            <IconButton
              icon={ArrowUp}
              label="上一处匹配"
              size={16}
              disabled={!hits?.count || busy}
              onClick={() => move(-1)}
            />
            <IconButton
              icon={ArrowDown}
              label="下一处匹配"
              size={16}
              disabled={!hits?.count || busy}
              onClick={() => move(1)}
            />
            <IconButton icon={ListOrdered} label="按行定位" size={17} onClick={() => panel(true)} />
          </>
        )}
      </div>
      {!checking && (
        <div className="lytr-origin">
          <span title={source.origin}>{source.origin}</span>
          <small>
            {first > 1 || view.column > 1 ? '从 L' + first + ':' + view.column + ' 起 · ' : ''}
            {count(doc.count)} 行 · {count(doc.text.length)} 字符
          </small>
          {source.note && <small className="lytr-hint">{source.note}</small>}
        </div>
      )}
      <div className="lytr-body" hidden={checking}>
        <TextSurface
          path={source.name}
          text={doc.text}
          slice={visible}
          focus={focus}
          matches={marks}
          wrap={wrap}
          plain
          onSelect={user}
          onLine={line}
        />
      </div>
      {checking ? (
        <div className="lytr-review">
          <div className="lytr-header">
            <button type="button" className="text-btn" onClick={back}>
              <ArrowLeft size={15} />
              继续选取
            </button>
            <strong>
              已选 {items.length} 段 · {count(merged.length)} 字符
            </strong>
          </div>
          <div className="lytr-pieces" role="group" aria-label="摘录位置">
            {items.map((span, index) => (
              <div key={span.from}>
                <button
                  type="button"
                  title="返回选段位置"
                  onClick={() => {
                    back()
                    aim(span)
                  }}
                >
                  {view.label(span)}
                </button>
                <button
                  type="button"
                  aria-label={'移除摘录 ' + (index + 1)}
                  onClick={() => {
                    keep(items.filter((i) => i !== span))
                    clear()
                    if (items.length === 1) back()
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
          <textarea
            ref={preview}
            readOnly
            spellCheck={false}
            value={merged}
            aria-label="复制前核对全部选段"
          />
          <small>按原文顺序合并。关闭阅读或切换文件后清空暂存。</small>
          <div className="lytr-header">
            <label>
              <input
                type="checkbox"
                checked={labelled}
                onChange={(e) => {
                  labels(e.target.checked)
                  clear()
                }}
              />
              附文件名和行列
            </label>
            {original() && (
              <button type="button" className="btn lytr-cite" onClick={cite}>
                引用到草稿
              </button>
            )}
            <button type="button" className="btn primary" onClick={() => void copy(merged)}>
              <Copy size={15} />
              复制摘录
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="lytr-bar">
            <div className="lytr-position">
              {!slice.fragment && (
                <button
                  type="button"
                  className="lytr-wrap"
                  title="自动换行"
                  aria-label="阅读自动换行"
                  aria-pressed={wrap}
                  onClick={() => changeWrap(!wrap)}
                >
                  <WrapText size={16} />
                </button>
              )}
              <button
                type="button"
                className="lytr-number"
                title="按行或列定位"
                onClick={() => panel(true)}
              >
                {label}
              </button>
              {selected && <small>{count(selected.to - selected.from)} 字符</small>}
            </div>
            {doc.blocks.length > 1 && (
              <div className="lytr-pages">
                <IconButton
                  icon={ChevronLeft}
                  label="上一页文字"
                  size={15}
                  disabled={!page}
                  onClick={() => shift(page - 1)}
                />
                <small>
                  {page + 1}/{doc.blocks.length}
                </small>
                <IconButton
                  icon={ChevronRight}
                  label="下一页文字"
                  size={15}
                  disabled={page + 1 >= doc.blocks.length}
                  onClick={() => shift(page + 1)}
                />
              </div>
            )}
            {(selected || !!items.length) && (
              <div className="lytr-choices">
                {selected && (
                  <>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => void copy(doc.text.slice(selected.from, selected.to))}
                    >
                      <Copy size={14} />
                      复制选段
                    </button>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={add}
                      disabled={retained}
                      title="在本次阅读中暂存选段，可继续跨页挑选"
                    >
                      {retained ? <Check size={15} /> : <Plus size={15} />}
                      {retained ? '已暂存' : '暂存'}
                    </button>
                  </>
                )}
                {!!items.length && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => {
                      review(true)
                      clear()
                    }}
                  >
                    <ClipboardList size={15} />
                    已选 {items.length} 段
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
      {problem ? (
        <small className="lytr-problem" role="alert">
          {problem}
        </small>
      ) : status ? (
        <small className="lytr-done" role="status">
          <Check size={13} />
          {status}
        </small>
      ) : (
        !checking &&
        (clipped || pageNote) && (
          <small className="lytr-limit">{clipped ? '选段跨页，复制包含整个选段。' : pageNote}</small>
        )
      )}
    </section>
  )
}
