import {
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  FileInput,
  FileDiff,
  Pencil,
  ListOrdered,
  Search,
  WrapText,
  X,
} from 'lucide-react'
import { safeError } from '../core/app'
import { IconButton, Spinner } from '../ui/primitives'
import { languageName } from '../code/syntax'
import { MAX_CONTEXT_CHARS } from '../code/context-parts'
import type { Lines } from '../materials/mentions/project'
import { numbered, parseLocation, searchText, type Area, type HitList, type Span } from './lines'
import type { Chosen, Snapshot } from './source'
import type { ReadingPlace } from './tabs'
import TextSurface from './TextSurface'
import { formatBytes } from '../shared/lan'
const Markdown = lazy(() => import('./Markdown'))

type Picked = Chosen & { kind: 'selection' | 'hit' | 'range' | 'cursor' | 'rendered'; display?: string }
type Panel = 'find' | 'goto' | 'cite'
type Props = {
  source: Snapshot
  initial?: Lines
  place: ReadingPlace
  readerKey: Ref<(event: KeyboardEvent<HTMLElement>) => void>
  blocked: boolean
  stale: boolean
  narrow: boolean
  quote: (picked: Chosen) => void
  edit: (area?: Area) => void
  here?: (area?: Area) => void
  compare?: () => void
  batch: boolean
  copy: (text: string, title: string) => void
}
const describe = (a: Area): Picked => ({ area: a, exact: false, kind: 'range' })
function lineStatus(source: Snapshot, lines?: Lines) {
  if (!lines) return {}
  try {
    const area = source.doc.range(lines.from, lines.to)
    if (area.to - area.from > MAX_CONTEXT_CHARS) {
      return {
        picked: { kind: 'cursor', exact: false, area: source.doc.area(area.from, area.from) } as Picked,
        issue: '已定位到起始行。范围超过 24,000 字符，请缩小后再引用。',
      }
    }
    return { picked: describe(area) }
  } catch (e) {
    return { issue: safeError(e) }
  }
}

export default function FileView({
  source,
  initial,
  place,
  readerKey,
  stale,
  blocked,
  quote,
  edit,
  here,
  compare,
  batch,
  copy,
  narrow,
}: Props) {
  const { doc, path } = source
  const lang = languageName(path)
  const markdown = lang === 'Markdown' && doc.blocks.length === 1 && doc.text.length <= 64000
  const [resume] = useState(() => (initial ? undefined : place.state))
  const [begin] = useState(() => lineStatus(source, initial))
  const [reading, read] = useState(markdown && !initial && (resume?.reading ?? true))
  const [manualWrap, setWrap] = useState<boolean | undefined>(resume?.wrap)
  const wrap = manualWrap ?? (narrow || lang === '纯文本' || lang === 'Markdown')
  const [panel, open] = useState<Panel | undefined>(resume?.finding ? 'find' : undefined)
  const [page, turn] = useState(() => resume?.page ?? doc.pageOf(begin.picked?.area.from ?? 0))
  const [selection, pick] = useState<Picked | undefined>(resume?.picked ?? begin.picked)
  const [focus, setFocus] = useState<Span | undefined>(
    resume?.picked?.area ?? resume?.focus ?? begin.picked?.area,
  )
  const [location, setLocation] = useState('')
  const [problem, alert] = useState(begin.issue ?? '')
  const [term, find] = useState(resume?.term ?? '')
  const [exact, matchCase] = useState(resume?.exact ?? false)
  const [pending, wait] = useState(false)
  const [hits, setHits] = useState<HitList>()
  const [i, move] = useState(resume?.hit ?? 0)
  const resuming = useRef(resume?.finding && resume.hit !== undefined)
  const area = selection?.area
  const anchor = useRef<number | undefined>(resume?.anchor)
  const near = useRef(resume?.near ?? area?.from ?? 0)
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<HTMLElement>(null)
  const base = doc.blocks[page]
  // Keep a small range spanning a boundary visible in one view, rather
  // than silently losing the last lines of a selection or search hit.
  const slice = useMemo(() => {
    if (
      !focus ||
      focus.to <= base.to ||
      focus.from < base.from ||
      focus.to - focus.from > MAX_CONTEXT_CHARS
    )
      return base
    const last = doc.lineOf(focus.to).row
    return { ...base, to: focus.to, last, fragment: true }
  }, [base, focus, doc])
  const highlights = useMemo(
    () => (panel === 'find' ? (hits?.within(slice) ?? []) : []),
    [hits, panel, slice],
  )
  const hasText = !!doc.text.length
  const locked = blocked || stale
  const selected = !!area && area.to > area.from
  const range = area?.lines
  const tag = range ? numbered(range) : ''
  useLayoutEffect(() => {
    // Never save an extracted Markdown string, a modal, a search closure
    // or any pending quote. Only plain source offsets can be replayed.
    const picked =
      selection && !selection.display && selection.kind !== 'rendered'
        ? { area: selection.area, exact: selection.exact, kind: selection.kind }
        : undefined
    place.state = {
      reading,
      wrap: manualWrap,
      page,
      picked,
      focus,
      anchor: anchor.current,
      near: near.current,
      term,
      exact,
      finding: panel === 'find',
      hit: hits?.count ? i : resuming.current ? resume?.hit : undefined,
    }
  })
  function aim(p: Picked) {
    if (reading) place.raw = undefined
    pick(p)
    setFocus(p.area)
    turn(doc.pageOf(p.area.from))
    read(false)
    near.current = p.area.from
  }
  function lines(target: Lines) {
    const start = lineStatus(source, target)
    if (start.picked) aim(start.picked)
    alert(start.issue ?? '')
    return !!start.picked && !start.issue
  }
  function numberedLine(n: number, extend: boolean) {
    const from = extend ? (anchor.current ?? area?.lines.from ?? n) : n
    anchor.current = from
    lines({ from: Math.min(from, n), to: Math.max(from, n) })
  }
  function position(span: Span) {
    const value = doc.area(span.from, span.to)
    anchor.current = value.lines.from
    near.current = span.from
    pick({
      area: value,
      exact: span.to !== span.from,
      kind: span.from === span.to ? 'cursor' : 'selection',
    })
    alert('')
  }
  function chooseMarkdown(range: Lines, visible: string) {
    if (range.from < 1 || range.to > doc.count || range.to < range.from) return
    const block = doc.range(range.from, range.to)
    const raw = doc.text.slice(block.from, block.to)
    const pos = visible ? raw.indexOf(visible) : -1
    const target =
      pos >= 0 && pos === raw.lastIndexOf(visible)
        ? doc.area(block.from + pos, block.from + pos + visible.length)
        : block
    const exact = !!visible && block !== target
    pick({
      area: target,
      exact,
      kind: exact ? 'selection' : visible ? 'rendered' : 'range',
      display: visible || undefined,
    })
    near.current = target.from
    alert('')
  }
  function sourceView() {
    if (reading && selection)
      aim({
        ...selection,
        kind: selection.kind === 'rendered' ? 'range' : selection.kind,
        display: undefined,
      })
    read(false)
  }
  function pageStep(index: number) {
    turn(index)
    pick(undefined)
    setFocus(undefined)
    alert('')
    near.current = doc.blocks[index].from
    anchor.current = undefined
  }
  function showPanel(next: Panel) {
    resuming.current = false
    if (next !== 'find') setLocation(tag.replace(/^L/, ''))
    sourceView()
    alert('')
    open(next)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  }
  function closePanel() {
    resuming.current = false
    open(undefined)
    alert('')
    active.current?.focus({ preventScroll: true })
  }
  function hotkey(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || event.altKey) return
    if (
      event.key === 'F2' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      here &&
      !locked &&
      (!panel || panel === 'find')
    ) {
      event.preventDefault()
      event.stopPropagation()
      start()
    } else if ((event.ctrlKey || event.metaKey) && ['f', 'g'].includes(event.key.toLowerCase())) {
      event.preventDefault()
      event.stopPropagation()
      showPanel(event.key.toLowerCase() === 'g' ? 'goto' : 'find')
    } else if (event.key === 'Escape' && panel) {
      event.preventDefault()
      event.stopPropagation()
      closePanel()
    }
  }
  useImperativeHandle(readerKey, () => hotkey)
  function useHit(list: HitList, index: number) {
    const hit = list.at(index)
    move(index)
    aim({ area: doc.area(hit.from, hit.to), exact: false, kind: 'hit' })
  }
  const applyHit = useRef(useHit)
  applyHit.current = useHit
  useEffect(() => {
    setHits(undefined)
    wait(false)
    if (panel !== 'find' || !term) return
    const task = new AbortController()
    const at = near.current
    wait(true)
    const timer = setTimeout(() => {
      void searchText(doc.text, term, exact, at, task.signal)
        .then((result) => {
          if (task.signal.aborted) return
          setHits(result)
          // Rebuild marks only for the active file. A previous search
          // must not pull a manually scrolled reader back to the hit.
          if (resuming.current && resume?.hit !== undefined && resume.hit < result.count) move(resume.hit)
          else if (result.count) applyHit.current(result, result.index)
          resuming.current = false
        })
        .catch((e) => {
          if (!task.signal.aborted) alert(safeError(e))
        })
        .finally(() => {
          if (!task.signal.aborted) wait(false)
        })
    }, 100)
    return () => {
      task.abort()
      clearTimeout(timer)
    }
  }, [doc, term, panel, exact])
  useEffect(() => {
    const back = (event: Event) => {
      if (
        !panel ||
        event.defaultPrevented ||
        !active.current?.offsetWidth ||
        document.querySelector('dialog[open]')
      )
        return
      event.preventDefault()
      event.stopImmediatePropagation()
      closePanel()
    }
    window.addEventListener('lingyuan:back', back, { capture: true })
    return () => window.removeEventListener('lingyuan:back', back, { capture: true })
  }, [panel])
  function nextHit(delta: number) {
    if (hits?.count) useHit(hits, (i + delta + hits.count) % hits.count)
  }
  function resetHit() {
    resuming.current = false
    alert('')
    setHits(undefined)
    move(0)
    if (selection?.kind === 'hit') {
      const at = selection.area.from
      setFocus({ from: at, to: at })
      pick(undefined)
    }
  }
  function submitLocation() {
    const value = parseLocation(location)
    if (!value) return alert('请输入行号或用短横线连接起止行。')
    if (lines(value)) {
      if (panel === 'cite') quote(describe(doc.range(value.from, value.to)))
      closePanel()
    }
  }
  const excerpt = selection?.display || (area && selected ? doc.text.slice(area.from, area.to) : '')
  function start() {
    // A highlighted line is a location, not permission to replace it on
    // the next keystroke. Only preserve actual text selections and hits.
    const anchor =
      area && selection?.kind !== 'selection' && selection?.kind !== 'hit'
        ? doc.area(area.from, area.from)
        : area
    here?.(anchor)
  }
  const copyLabel = selected ? '复制选段' : '复制全文'
  function cite() {
    if (!selection) {
      showPanel('cite')
      return
    }
    if (selection.kind === 'rendered') {
      sourceView()
      alert('排版文字与原文标记不同，请在原文中确认引用范围。')
      return
    }
    quote(selection)
  }
  const quoteName = !area
    ? '选行引用'
    : selection?.kind === 'rendered'
      ? '核对原文'
      : selection?.exact
        ? '引用选段'
        : '引用所选行'
  return (
    <section
      className="lypf-view"
      ref={active}
      onKeyDownCapture={hotkey}
      tabIndex={-1}
      aria-label="文件内容"
    >
      <header className="lypf-actions">
        {markdown ? (
          <div className="lypf-toggle" role="group" aria-label="查看方式">
            <button
              type="button"
              aria-pressed={reading}
              onClick={() => {
                if (reading) return
                resuming.current = false
                open(undefined)
                alert('')
                read(true)
                pick(undefined)
                setFocus(undefined)
                near.current = 0
              }}
            >
              阅读
            </button>
            <button type="button" aria-pressed={!reading} onClick={sourceView}>
              原文
            </button>
          </div>
        ) : (
          <small>{lang}</small>
        )}
        <div className="lypf-buttons">
          <IconButton
            icon={Search}
            label="查找文件内文字"
            active={panel === 'find'}
            disabled={!hasText}
            onClick={() => (panel === 'find' ? closePanel() : showPanel('find'))}
          />
          <IconButton
            icon={ListOrdered}
            label="定位行号"
            active={panel === 'goto'}
            disabled={!hasText}
            onClick={() => (panel === 'goto' ? closePanel() : showPanel('goto'))}
          />
          {!reading && !slice.fragment && (
            <IconButton icon={WrapText} label="自动换行" active={wrap} onClick={() => setWrap(!wrap)} />
          )}
          <IconButton
            icon={Copy}
            label={copyLabel}
            disabled={!hasText || locked}
            onClick={() => copy(selected ? excerpt : doc.text, copyLabel)}
          />
        </div>
      </header>
      {panel === 'goto' || panel === 'cite' ? (
        <form
          className="lypf-locator"
          onSubmit={(e) => {
            e.preventDefault()
            submitLocation()
          }}
        >
          <input
            ref={input}
            className="input"
            value={location}
            maxLength={22}
            placeholder={'行号或范围 · 1 至 ' + doc.count}
            aria-label="行号或范围"
            onChange={(e) => {
              alert('')
              setLocation(e.target.value)
            }}
          />
          <button
            type="submit"
            className="btn sm"
            disabled={!location.trim() || (panel === 'cite' && locked)}
          >
            {panel === 'cite' ? '核对引用' : '定位'}
          </button>
          <IconButton label="关闭定位" icon={X} size={15} onClick={closePanel} />
        </form>
      ) : panel === 'find' ? (
        <form
          className="lypf-searchbar"
          onSubmit={(e) => {
            e.preventDefault()
            nextHit(1)
          }}
        >
          <input
            className="input"
            ref={input}
            type="search"
            value={term}
            maxLength={300}
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            aria-label="文件内查找"
            placeholder="查找文字"
            onChange={(e) => {
              resetHit()
              find(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                nextHit(-1)
              }
            }}
          />
          <button
            type="button"
            className="lypf-case"
            aria-label="区分大小写"
            aria-pressed={exact}
            onClick={() => {
              resetHit()
              matchCase(!exact)
            }}
          >
            Aa
          </button>
          <span role="status" className="lypf-count">
            {pending ? <Spinner /> : !term ? '' : hits?.count ? i + 1 + '/' + hits.count : '无结果'}
          </span>
          <IconButton
            label="上一处"
            icon={ArrowUp}
            size={15}
            disabled={!hits?.count}
            onClick={() => nextHit(-1)}
          />
          <IconButton
            label="下一处"
            icon={ArrowDown}
            size={15}
            disabled={!hits?.count}
            onClick={() => nextHit(1)}
          />
          <IconButton label="关闭查找" icon={X} size={15} onClick={closePanel} />
        </form>
      ) : null}
      {problem && (
        <div className="lypf-warn" role="alert">
          {problem}
        </div>
      )}
      {!hasText ? (
        <div className="lypf-empty">文件为空</div>
      ) : reading ? (
        <Suspense
          fallback={
            <div className="lypf-empty">
              <Spinner />
            </div>
          }
        >
          <Markdown text={doc.text} onSelect={chooseMarkdown} place={place} />
        </Suspense>
      ) : (
        <TextSurface
          path={path}
          text={doc.text}
          slice={slice}
          wrap={wrap}
          matches={highlights}
          focus={focus}
          place={place}
          onSelect={position}
          onLine={numberedLine}
        />
      )}
      {doc.blocks.length > 1 && (
        <div className="lypf-pages">
          <IconButton
            icon={ChevronLeft}
            size={15}
            label="上一段文件"
            disabled={!page}
            onClick={() => pageStep(page - 1)}
          />
          <span>
            {page + 1} / {doc.blocks.length} · {numbered({ from: slice.first, to: slice.last })}
            {slice.fragment ? ' · 分段显示' : ''}
          </span>
          <IconButton
            icon={ChevronRight}
            size={15}
            label="下一段文件"
            disabled={page + 1 >= doc.blocks.length}
            onClick={() => pageStep(page + 1)}
          />
        </div>
      )}
      <footer className="lypf-tools">
        <button
          type="button"
          className="lypf-stats"
          title="按行定位"
          disabled={!hasText}
          onClick={() => showPanel('goto')}
        >
          <b>{tag || doc.count.toLocaleString('zh-CN') + ' 行'}</b>
          <small>
            {tag ? '共 ' + doc.count.toLocaleString('zh-CN') + ' 行' : formatBytes(source.size)}
          </small>
        </button>
        {here ? (
          <button
            type="button"
            className="btn sm lypf-edit-entry"
            aria-keyshortcuts="F2"
            title="在这里编辑 · F2"
            onClick={start}
            disabled={locked}
          >
            <Pencil size={14} />
            <span>编辑</span>
          </button>
        ) : compare ? (
          <button type="button" className="btn sm" title="查看草稿差异" disabled={locked} onClick={compare}>
            <FileDiff size={14} />
            <span>差异</span>
          </button>
        ) : (
          <small
            className="lypf-read-label"
            title={batch ? '请在编程台审阅整批修改' : '当前对话的项目文件权限为只读'}
          >
            {batch ? '批量草稿' : '只读'}
          </small>
        )}
        <button
          type="button"
          className="btn sm lypf-desk-entry"
          aria-label="在编程台打开并定位"
          title="在编程台打开并定位"
          disabled={locked}
          onClick={() => edit(area)}
        >
          <Code2 size={15} />
          <span>编程台</span>
        </button>
        <button className="btn primary sm" type="button" disabled={locked || !hasText} onClick={cite}>
          <FileInput size={15} />
          <span>{quoteName}</span>
        </button>
      </footer>
    </section>
  )
}
