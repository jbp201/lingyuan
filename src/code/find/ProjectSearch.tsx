import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Replace,
  Search,
  X,
} from 'lucide-react'
import { IconButton, Spinner } from '../../ui/primitives'
import { MAX_EDITS } from '../files'
import type { CodeState, CodeWorkspace } from '../workspace'
import { chosen, count, selectFiles, selectHits, selectedTotal } from './replace'
import { changed, PAGE_SIZE, type Hit, type MatchFile } from './scan'
import { useProjectSearch, type SearchFocus } from './useSearch'
import './search.css'

const ReplacePreview = lazy(() => import('./Preview'))
export type { SearchFocus }
type Search = ReturnType<typeof useProjectSearch>
interface Props {
  workspace: CodeWorkspace
  state: CodeState
  section: string
  searchFocus?: SearchFocus
  open: (path: string, line?: number, column?: number, length?: number, expected?: string) => void
}

function CheckBox({
  label,
  checked,
  partial = false,
  disabled,
  onChange,
}: {
  label: string
  checked: boolean
  partial?: boolean
  disabled: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label className="lyc-find-check" title={label}>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        ref={(node) => {
          if (node) node.indeterminate = partial
        }}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  )
}

function FileGroup({
  file,
  rows,
  search,
  stale,
}: {
  file: MatchFile
  rows: Hit[]
  search: Search
  stale: boolean
}) {
  const [folded, fold] = useState(false)
  const { cursor, selection, expanded, value, busy } = search
  const selected = selection.get(file)
  const n = count(file, selected)
  const next = useMemo(
    () =>
      !value
        ? '删除'
        : !value.trim()
          ? '→ 替换为空白'
          : '→ ' + value.slice(0, 128).replace(/[\uD800-\uDBFF]$/, ''),
    [value],
  )
  const active = useRef<HTMLButtonElement>(null)
  const focus = cursor >= file.start && cursor < file.start + file.count
  useEffect(() => {
    if (focus) fold(false)
  }, [cursor, focus])
  useEffect(() => {
    if (focus && !folded) active.current?.scrollIntoView({ block: 'nearest' })
  }, [cursor, focus, folded])
  const origin = stale ? '请核对标签内容并重新查找' : file.origin
  return (
    <section
      className="lyc-find-file"
      data-stale={stale}
      aria-label={file.path}
      data-sticky={file.path.length < 65 && rows.length > 4}
    >
      <div className="lyc-find-header">
        {expanded && (
          <CheckBox
            label={'整文件选择 ' + file.path + ' 的全部 ' + file.count + ' 处匹配，包含其他页'}
            checked={n === file.count}
            partial={n > 0 && n < file.count}
            disabled={!!busy}
            onChange={(flag) => search.select(selectFiles(selection, [file], flag))}
          />
        )}
        <button type="button" title={file.path} aria-expanded={!folded} onClick={() => fold(!folded)}>
          {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          <span>
            <bdi>{file.path}</bdi>
            <small>
              {origin}
              {rows.length < file.count && ' · 本页 ' + rows.length + ' 处'}
            </small>
          </span>
          <small>
            {expanded ? n + ' / ' : ''}
            {file.count}
          </small>
        </button>
      </div>
      {!folded &&
        rows.map((row) => {
          const checked = chosen(selected, row.ordinal)
          const current = cursor === row.number
          const label = file.path + ' 第 ' + row.line + ' 行第 ' + row.column + ' 列'
          const before = row.prefix.trimStart()
          return (
            <div key={row.ordinal} className="lyc-find-hit" data-picked={expanded && checked}>
              {expanded && (
                <CheckBox
                  label={'选择 ' + label}
                  checked={checked}
                  disabled={!!busy}
                  onChange={(flag) => {
                    search.select(selectHits(selection, [row], flag))
                    search.point(row.number)
                  }}
                />
              )}
              <button
                type="button"
                className="lyc-match"
                aria-label={'定位 ' + label}
                data-active={current}
                ref={current ? active : undefined}
                title={row.prefix + row.original + row.suffix}
                onClick={() => search.go(row.number, true)}
              >
                <small>
                  {row.line}:{row.column}
                </small>
                <span>
                  {before.length > 12 ? '…' + before.slice(-11) : before}
                  <mark>{row.original}</mark>
                  {row.suffix}
                  {expanded && checked && <em>{row.original === value ? '文字相同' : next}</em>}
                </span>
              </button>
            </div>
          )
        })}
    </section>
  )
}

function Pages({ search }: { search: Search }) {
  const { view, cursor, busy } = search
  const files = useMemo(
    () =>
      view?.result.groups.map((f) => (
        <option value={f.start} key={f.path}>
          {f.path} · {f.count}
        </option>
      )),
    [view?.result.groups],
  )
  if (!view || view.result.total <= PAGE_SIZE) return null
  const { result, first } = view
  const n = Math.floor(first / PAGE_SIZE) + 1
  const total = Math.ceil(result.total / PAGE_SIZE)
  return (
    <div className="lyc-find-pages">
      {result.groups.length > 1 && (
        <select
          aria-label="跳到匹配文件"
          value=""
          disabled={!!busy}
          onChange={(e) => {
            if (e.target.value) search.go(Number(e.target.value))
          }}
        >
          <option value="">跳到文件</option>
          {files}
        </select>
      )}
      <IconButton
        icon={ChevronLeft}
        label="上一页匹配"
        size={15}
        disabled={!!busy || !first}
        onClick={() => search.go(first - PAGE_SIZE)}
      />
      <input
        key={n + '-' + cursor}
        type="number"
        min={1}
        max={total}
        defaultValue={n}
        title="输入页码并按 Enter"
        aria-label="匹配结果页码"
        disabled={!!busy}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          const next = Number(e.currentTarget.value)
          if (Number.isInteger(next) && next > 0 && next <= total) search.go((next - 1) * PAGE_SIZE)
          else e.currentTarget.value = String(n)
        }}
      />
      <small>/ {total}</small>
      <IconButton
        icon={ChevronRight}
        label="下一页匹配"
        size={15}
        disabled={!!busy || n >= total}
        onClick={() => search.go(first + PAGE_SIZE)}
      />
    </div>
  )
}

function Choices({ search }: { search: Search }) {
  const { selection, view, select, busy } = search
  if (!view || !view.rows.length) return null
  const page = view.rows.filter((r) => chosen(selection.get(r.file), r.ordinal)).length
  const selected = selectedTotal(selection)
  const outside = selected - page
  const all = page === view.rows.length
  return (
    <div className="lyc-find-choices">
      <div>
        {view.result.total > view.rows.length && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => select(selectHits(selection, view.rows, !all))}
          >
            {all ? '取消本页' : '全选本页'}
          </button>
        )}
        <button
          type="button"
          title="匹配文件中的全部出现项，包含其他页"
          aria-label="选择匹配文件中的全部出现项"
          disabled={!!busy || selected === view.result.total}
          onClick={() => select(selectFiles(selection, view.result.groups, true))}
        >
          {view.result.total > view.rows.length ? '跨页全选 ' : '全选 '}
          {view.result.total} 处
        </button>
        <button type="button" disabled={!!busy || !selected} onClick={() => select(new Map())}>
          清空
        </button>
      </div>
      <small role="status">
        {selected
          ? '已选 ' +
            selection.size +
            ' 个文件 · ' +
            selected +
            ' 处' +
            (outside ? '，含其他页 ' + outside + ' 处' : '')
          : '请勾选位置。勾选整文件会包含其他页。'}
      </small>
      {selection.size > MAX_EDITS && (
        <small role="alert">
          每批最多 30 个文件。
          <button
            type="button"
            disabled={!!busy}
            onClick={() => {
              const kept = view.result.groups.filter((file) => selection.has(file)).slice(0, MAX_EDITS)
              select(new Map(kept.map((file) => [file, selection.get(file)!])))
            }}
          >
            仅保留前 30 个文件
          </button>
        </small>
      )}
    </div>
  )
}

function SearchStatus({ search }: { search: Search }) {
  const { view, progress, busy } = search
  if (busy === 'search')
    return (
      <p role="status">
        {progress
          ? '正在查找 ' + progress.tried + ' / ' + progress.total + ' · ' + progress.found + ' 处'
          : '正在核对项目文件…'}
      </p>
    )
  if (busy === 'review') return <p role="status">正在生成所选位置的差异…</p>
  if (!view) return <p>优先查找当前草稿。按原文匹配，保留首尾空格。</p>
  const { session, result } = view
  const more = session.list.length - result.next
  return (
    <div className="lyc-find-status">
      <p role="status">
        {result.total ? result.total + ' 处匹配 · ' + result.groups.length + ' 个文件' : '未找到匹配'}
        {' · 已查 ' + result.scanned + ' 个'}
      </p>
      {!!(result.unreadable || session.oversized || session.unsupported || session.truncated) && (
        <details>
          <summary>部分文件未查找</summary>
          {!!result.unreadable && (
            <p>
              无法读取 {result.unreadable} 个，如 {result.examples.join('、')}
            </p>
          )}
          {!!session.oversized && <p>跳过 {session.oversized} 个超过 2 MiB 的文件。</p>}
          {!!session.unsupported && <p>跳过 {session.unsupported} 个无法作为项目文本读取的路径。</p>}
          {session.truncated && <p>项目文件树未完整列出，仅查找当前可用的文件。</p>}
        </details>
      )}
      {!!more && (
        <button type="button" disabled={!!busy} onClick={() => search.search(true)}>
          继续查找 · 还有 {more} 个文件
        </button>
      )}
    </div>
  )
}

export function ProjectSearch({ workspace, open, state, section, searchFocus }: Props) {
  const search = useProjectSearch(workspace, open, searchFocus)
  const { view, spec, edit, expanded, busy, selection, error, cursor } = search
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const groups = useMemo(() => {
    const result = new Map<MatchFile, Hit[]>()
    for (const row of view?.rows ?? []) {
      const hits = result.get(row.file) ?? []
      hits.push(row)
      result.set(row.file, hits)
    }
    return result
  }, [view?.rows])
  useEffect(() => {
    if (section === 'search') field.current?.focus()
    else search.cancel()
  }, [section])
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [view?.first])
  const guardPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    if (/[\r\n]/.test(e.clipboardData.getData('text/plain'))) {
      e.preventDefault()
      search.issue('请粘贴单行文字。')
    }
  }
  const reviewable = !!selection.size && selection.size <= MAX_EDITS && !busy
  return (
    <>
      <form
        className="lyc-search-form lyc-find-form"
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          composing.current = false
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!composing.current) search.search()
        }}
      >
        <div className="lyc-rail-row">
          <input
            className="lyc-input"
            ref={field}
            aria-label="搜索项目和当前草稿"
            placeholder="查找文本"
            value={spec.query}
            onPaste={guardPaste}
            onChange={(e) => edit({ query: e.target.value })}
          />
          {busy ? (
            <IconButton icon={X} label="停止查找或核对" size={16} onClick={search.cancel} />
          ) : (
            <button
              className="lyc-icon"
              type="submit"
              aria-label="查找"
              disabled={!spec.query}
              title="查找"
            >
              <Search />
            </button>
          )}
          <IconButton
            icon={Replace}
            size={16}
            label={expanded ? '收起替换' : '展开替换'}
            active={expanded}
            onClick={() => search.expand(!expanded)}
          />
        </div>
        <div className="lyc-rail-row lyc-search-scope">
          <input
            className="lyc-input"
            value={spec.path}
            aria-label="搜索目录或文件"
            placeholder="目录或文件（选填）"
            onChange={(e) => edit({ path: e.target.value })}
          />
          <button
            className="lyc-button"
            type="button"
            aria-pressed={spec.matchCase}
            title="区分大小写"
            aria-label="区分大小写"
            onClick={() => edit({ matchCase: !spec.matchCase })}
          >
            Aa
          </button>
          <button
            className="lyc-button"
            type="button"
            aria-pressed={spec.whole}
            aria-label="全词匹配"
            title="全词匹配，连续汉字、字母、数字、下划线和 $ 都是词的一部分"
            onClick={() => edit({ whole: !spec.whole })}
          >
            全词
          </button>
        </div>
        <div className="lyc-rail-row lyc-search-scope">
          <input
            className="lyc-input"
            value={spec.extensions}
            aria-label="文件扩展名"
            placeholder="扩展名，如 ts, tsx, !test.ts"
            onChange={(e) => edit({ extensions: e.target.value })}
          />
        </div>
        <div className="lyc-rail-row lyc-search-scope lyc-search-include">
          <input
            className="lyc-input"
            value={spec.include ?? ''}
            aria-label="包含或排除文件的路径模式"
            placeholder="路径模式（*、?、**）"
            maxLength={1024}
            autoCapitalize="none"
            spellCheck={false}
            title="按项目相对路径筛选，如 src/**/*.{ts,tsx}, !**/*.test.ts。只写文件名可匹配任意目录。"
            onPaste={guardPaste}
            onChange={(e) => edit({ include: e.target.value })}
          />
          {!!spec.include && (
            <IconButton icon={X} size={14} label="清除路径模式" onClick={() => edit({ include: '' })} />
          )}
        </div>
        <small className="lyc-include-tip">
          用逗号分隔，! 排除。** 可跨目录。只写文件名可匹配任意目录。
        </small>
        {expanded && (
          <div className="lyc-rail-row lyc-search-scope">
            <input
              className="lyc-input"
              aria-label="替换为"
              placeholder="替换为（留空删除）"
              value={search.value}
              onChange={(e) => search.editValue(e.target.value)}
              onPaste={guardPaste}
              disabled={!!busy}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && view) {
                  e.preventDefault()
                  if (reviewable) search.review()
                  else if (!selection.size) search.issue('请勾选要替换的位置。')
                }
              }}
            />
            <button type="button" className="lyc-button" disabled={!reviewable} onClick={search.review}>
              审阅替换
            </button>
          </div>
        )}
        <SearchStatus search={search} />
        {expanded && <Choices search={search} />}
        {error && (
          <p className="lyc-find-issue" role="alert">
            {error}
          </p>
        )}
        {!!view?.rows.length && (
          <div className="lyc-hit-nav">
            <small>
              {cursor >= 0
                ? '第 ' + (cursor + 1) + ' 处'
                : view.first + 1 + '–' + (view.first + view.rows.length) + ' / ' + view.result.total}
            </small>
            <IconButton
              icon={ArrowUp}
              label="上一处匹配"
              size={14}
              disabled={!!busy}
              onClick={() => search.step(-1)}
            />
            <IconButton
              icon={ArrowDown}
              label="下一处匹配"
              size={14}
              disabled={!!busy}
              onClick={() => search.step(1)}
            />
          </div>
        )}
      </form>
      <div className="lyc-rail-body lyc-find-results" ref={list}>
        {[...groups].map(([file, rows]) => (
          <FileGroup
            key={file.path}
            file={file}
            rows={rows}
            search={search}
            stale={changed(
              file,
              state.tabs.find((t) => t.path === file.path),
            )}
          />
        ))}
      </div>
      <Pages search={search} />
      {search.preview && (
        <Suspense fallback={<Spinner />}>
          <ReplacePreview
            state={state}
            preview={search.preview}
            close={search.close}
            applied={search.applied}
          />
        </Suspense>
      )}
    </>
  )
}
