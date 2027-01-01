import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Braces,
  ChevronRight,
  CodeXml,
  FileSearch,
  RefreshCw,
  Search,
  SquareFunction,
  Variable,
  Box,
  Type,
  ArrowUpRight,
  Link2,
  Hash,
  Eye,
  ChevronLeft,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { CodeWorkspace } from './workspace'
import type { SourceFile } from './contracts'
import { FILE_BYTES, parentPath } from './files'
import type { SymbolRequest } from './SymbolNavigation'
import type { ProjectSources } from './compiler/project'
import {
  inFolder,
  followImports,
  savedInsight,
  spotKey,
  supported,
  type SymbolMode,
  type SymbolQuery,
  type SymbolSpot,
  type Symbols,
} from './compiler/protocol'
import { RenameReview } from './RenameReview'
import { SymbolPeek } from './SymbolPeek'
import { TypeCard } from './compiler/TypeCard'
import { savedAnchor, markSaved, verifySpot } from './compiler/saved-symbol'
import './symbols.css'

const modes = [
  ['outline', '大纲', '当前文件大纲 · Ctrl+Shift+O'],
  ['project', '项目符号', '按名称查找项目中的符号 · Ctrl+Alt+O'],
  ['definition', '定义', '转到定义 · F12'],
  ['hover', '类型', '查看当前位置的类型与文档 · Alt+F12'],
  ['implementation', '实现', '查找项目内实现 · Ctrl+F12'],
  ['references', '引用', '查找引用 · Shift+F12'],
  ['rename', '重命名', '重命名符号 · F2'],
] as const
const captions: Record<string, string> = {
  'local function': '函数',
  function: '函数',
  method: '方法',
  var: '变量',
  let: '变量',
  'local var': '变量',
  const: '常量',
  property: '属性',
  getter: '取值器',
  setter: '赋值器',
  parameter: '参数',
  constructor: '构造函数',
  class: '类',
  'local class': '类',
  module: '模块',
  namespace: '命名空间',
  type: '类型',
  interface: '接口',
  alias: '别名',
  enum: '枚举',
  'enum member': '枚举项',
  'type parameter': '类型参数',
  directory: '目录',
  script: '文件',
}
const names = {
  definition: '定义',
  alias: '别名',
  read: '引用',
  write: '写入',
  implementation: '实现',
  hover: '查询处',
}
function glyph(kind?: string) {
  if (kind === 'function' || kind === 'method' || kind === 'local function' || kind === 'constructor')
    return SquareFunction
  if (kind === 'interface' || kind === 'type') return Type
  if (kind === 'const' || kind === 'let' || kind === 'var' || kind === 'local var') return Variable
  if (kind === 'class' || kind === 'module') return Box
  if (kind === 'alias') return Link2
  if (kind === 'property') return Hash
  return Braces
}

type Answer = {
  result: Symbols
  input?: ProjectSources
  source: SourceFile
}
type Props = {
  request: SymbolRequest
  workspace: CodeWorkspace
  close: () => void
  go: (spot: SymbolSpot, result: Symbols, texts: Map<string, string>) => void
  staged: () => void
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e ?? '无法分析代码。'))

async function projectAnchor(
  workspace: CodeWorkspace,
  lease: string,
  signal: AbortSignal,
): Promise<SourceFile> {
  const { tabs, files } = workspace.getState()
  const open = tabs.find((tab) => supported(tab.path))
  if (open) return open
  // A binary or otherwise unreadable first match should not prevent symbol
  // search from the empty editor or an unrelated HTML tab.
  for (const file of files) {
    if (!supported(file.path) || file.size > FILE_BYTES) continue
    signal.throwIfAborted()
    try {
      return await workspace.read(file.path, lease)
    } catch {
      workspace.assertCurrent(lease)
    }
  }
  throw new Error('项目中没有可读取的 JS 或 TS 文件。')
}

function requestedTexts(answer: Answer) {
  const { result, input, source } = answer
  const paths = new Set(result.rows.map((s) => s.path))
  return new Map((input?.sources ?? [source]).filter((s) => paths.has(s.path)).map((s) => [s.path, s.text]))
}

type Priority = { preferred: string; prioritize: (folder: string) => void }

function FolderPriority({ paths, preferred, prioritize }: Priority & { paths: string[] }) {
  const id = useId()
  const [text, edit] = useState(preferred)
  const folder = text.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '')
  const count = paths.filter((path) => inFolder(path, folder)).length
  const choices = useMemo(() => {
    const folders = new Set<string>()
    for (const path of paths) {
      const parent = parentPath(path)
      if (!parent) folders.add('.')
      else {
        folders.add(parent.split('/')[0])
        folders.add(parent)
      }
    }
    return [...folders].sort()
  }, [paths])
  const valid = !!count && folder !== preferred
  return (
    <div className="lyc-folder-priority">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (valid) prioritize(folder)
        }}
      >
        <input
          aria-label="优先分析目录"
          placeholder="相对目录，例如 src/views"
          list={id}
          value={text}
          maxLength={600}
          spellCheck={false}
          autoCapitalize="off"
          onChange={(event) => edit(event.currentTarget.value)}
        />
        <datalist id={id}>
          {choices
            .filter((choice) => choice.includes(folder))
            .slice(0, 24)
            .map((choice) => (
              <option key={choice} value={choice} />
            ))}
        </datalist>
        <button type="submit" className="lyc-button" disabled={!valid}>
          优先载入
        </button>
        {preferred && (
          <button type="button" className="text-btn" onClick={() => prioritize('')}>
            恢复默认
          </button>
        )}
      </form>
      <small>
        {folder
          ? count
            ? '目录内有 ' + count + ' 个候选源文件。'
            : '没有匹配的源码目录。'
          : '输入 . 可优先读取根目录下的文件。'}
        只调整本次符号查找的读取顺序。
      </small>
    </div>
  )
}

function ScopeDetails({
  answer,
  incomplete,
  preferred,
  prioritize,
}: { answer: Answer; incomplete: boolean } & Priority) {
  const { result, input } = answer
  const full = result.mode !== 'outline' && !followImports(result.mode)
  const sortable =
    (result.mode === 'project' || result.mode === 'implementation') && input?.bounded && incomplete
  const notes = [...result.notes]
  if (input)
    notes.push(
      '以工作台可读的源码为范围，未按 include 或 exclude 筛选，也未加载依赖目录。动态属性和外部模块可能缺少引用。',
    )
  const label = input
    ? (savedInsight(result.mode) ? '保存版 · ' : '') +
      '已分析 ' +
      result.count +
      (full ? ' / ' + input.total : '') +
      ' 个源文件'
    : '当前编辑器 · 本机分析'
  return (
    <div className="lyc-sym-meta">
      {result.name && result.mode !== 'outline' && result.mode !== 'project' && (
        <strong title={result.name}>{result.name}</strong>
      )}
      {!notes.length ? (
        <span>{label}</span>
      ) : (
        <details data-incomplete={incomplete || result.truncated}>
          <summary title={preferred || undefined}>
            {label}
            {incomplete || result.truncated ? ' · 部分结果' : ''}
            {sortable &&
              (preferred
                ? ' · 优先 ' + (preferred.length > 24 ? '…' + preferred.slice(-24) : preferred)
                : ' · 调整目录')}
          </summary>
          {!!notes.length && (
            <div>
              {sortable && input && (
                <FolderPriority paths={input.candidates} preferred={preferred} prioritize={prioritize} />
              )}
              {notes.map((note, i) => (
                <p key={i}>{note}</p>
              ))}
            </div>
          )}
        </details>
      )}
    </div>
  )
}

type ResultsProps = {
  answer: Answer
  filter: string
  cursor: number
  move: (index: number) => void
  choose: (spot: SymbolSpot) => void
}
function matches(result: Symbols, text: string) {
  const terms = text.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!terms.length || result.mode === 'project') return result.rows
  return result.rows.filter((item) => {
    const values = [
      item.path,
      item.name,
      item.container,
      item.kind,
      captions[item.kind ?? ''],
      item.role && names[item.role],
      result.mode === 'outline' ? '' : item.snippet,
    ]
      .join(' ')
      .toLowerCase()
    return terms.every((t) => values.includes(t))
  })
}

function initialCursor(result: Symbols, point: SymbolRequest['point']) {
  if (result.mode === 'references')
    return Math.max(
      0,
      result.rows.findIndex(
        (row) =>
          row.path === point.path &&
          row.line === point.line &&
          row.column <= point.column &&
          point.column <= row.column + row.length,
      ),
    )
  if (result.mode !== 'outline') return 0
  let cursor = 0
  for (const [index, row] of result.rows.entries()) {
    if (
      (row.line < point.line || (row.line === point.line && row.column <= point.column)) &&
      row.start >= result.rows[cursor].start
    )
      cursor = index
  }
  return cursor
}

const pageSize = 80

function Results({ answer, filter, cursor, move, choose }: ResultsProps) {
  const { result, input } = answer
  const [expanded, expand] = useState(false)
  const hovering = useRef(false)
  const current = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const source = result.mode === 'definition' || result.mode === 'references' || savedInsight(result.mode)
  const rows = useMemo(() => matches(result, filter), [result, filter])
  const texts = useMemo(() => requestedTexts(answer), [answer])
  const active = rows[cursor]
  const drafts = useMemo(
    () => new Set(input?.tabs.filter((t) => !t.base || t.text !== t.base.text).map((t) => t.path)),
    [input],
  )
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of rows) map.set(row.path, (map.get(row.path) ?? 0) + 1)
    return map
  }, [rows])
  const page = Math.floor(cursor / pageSize)
  const pages = Math.ceil(rows.length / pageSize)
  const visible = rows.slice(page * pageSize, (page + 1) * pageSize)
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
    expand(false)
  }, [filter, result, page])
  useEffect(() => {
    if (!hovering.current) current.current?.scrollIntoView({ block: 'nearest' })
    hovering.current = false
  }, [cursor])
  function highlight(index: number) {
    if (cursor === index) return
    hovering.current = true
    move(index)
  }
  return (
    <>
      <div className="lyc-sym-count" role="status">
        <span>
          {source ? '匹配 ' + rows.length + ' 处' : '共 ' + rows.length + ' 个符号'}
          {counts.size > 1 ? ' · ' + counts.size + ' 个文件' : ''}
        </span>
        {pages > 1 ? (
          <div className="lyc-sym-pages">
            <IconButton
              icon={ChevronLeft}
              label="上一页符号"
              size={15}
              disabled={!page}
              onClick={() => move((page - 1) * pageSize)}
            />
            <span>
              {page + 1} / {pages}
            </span>
            <IconButton
              icon={ChevronRight}
              label="下一页符号"
              size={15}
              disabled={page + 1 >= pages}
              onClick={() => move((page + 1) * pageSize)}
            />
          </div>
        ) : (
          <small>↑ ↓ 选择　Enter 定位</small>
        )}
      </div>
      <div className="lyc-sym-grid" data-peek={!!active}>
        <div className="lyc-sym-rows" ref={list}>
          {!rows.length && (
            <div className="lyc-sym-empty">
              <FileSearch size={22} />
              <p>{filter ? '未找到匹配的符号。' : (result.notes.at(-1) ?? '当前文件没有可导航的声明。')}</p>
            </div>
          )}
          {visible.map((row, local) => {
            const i = page * pageSize + local
            const Icon = glyph(row.kind)
            const label = row.role ? names[row.role] : (captions[row.kind ?? ''] ?? row.kind)
            return (
              <div key={spotKey(row) + ':' + i}>
                {source && visible[local - 1]?.path !== row.path && (
                  <div className="lyc-sym-path">
                    <strong title={row.path}>{row.path}</strong>
                    {drafts.has(row.path) && (
                      <small>{savedInsight(result.mode) ? '另有草稿' : '草稿'}</small>
                    )}
                    <span>{counts.get(row.path)}</span>
                  </div>
                )}
                <div className="lyc-sym-item">
                  <button
                    type="button"
                    className="lyc-sym-row"
                    data-active={i === cursor}
                    data-role={row.role}
                    data-symbol-path={row.path}
                    data-symbol-line={row.line}
                    data-symbol-offset={row.start}
                    title={row.path + ' · ' + row.line + ':' + row.column + '\n' + row.snippet}
                    ref={i === cursor ? current : undefined}
                    onClick={() => choose(row)}
                    onFocus={() => highlight(i)}
                    onPointerMove={(e) => {
                      if (e.pointerType === 'mouse') highlight(i)
                    }}
                    style={row.depth ? { paddingInlineStart: 9 + Math.min(5, row.depth) * 14 } : undefined}
                  >
                    {source ? (
                      <>
                        <small>
                          {row.line}:{row.column}
                        </small>
                        <b>{row.role ? names[row.role] : '位置'}</b>
                        <code dir="ltr">
                          <i>{row.snippet.slice(0, row.offset).trimStart().slice(-32)}</i>
                          <mark>{row.snippet.slice(row.offset, row.offset + row.length)}</mark>
                          <i>{row.snippet.slice(row.offset + row.length)}</i>
                        </code>
                        <ArrowUpRight size={14} />
                      </>
                    ) : (
                      <>
                        <Icon size={15} />
                        <span>
                          <strong>{row.name}</strong>
                          {(result.mode === 'project' || row.container) && (
                            <small>
                              {[
                                row.container,
                                result.mode === 'project' && row.path,
                                drafts.has(row.path) && '草稿',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </small>
                          )}
                        </span>
                        {label && <b>{label}</b>}
                        <small>L{row.line}</small>
                        <ChevronRight size={13} />
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="lyc-sym-eye"
                    aria-label={'预览 ' + row.path + ' 第 ' + row.line + ' 行第 ' + row.column + ' 列'}
                    onClick={() => {
                      highlight(i)
                      expand(true)
                    }}
                  >
                    <Eye size={16} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        {active && !expanded && (
          <SymbolPeek row={active} text={texts.get(active.path) ?? ''} choose={choose} />
        )}
      </div>
      {active && expanded && (
        <Modal
          title="附近代码"
          extra="lyc-modal lyc-symbol-preview"
          close={() => expand(false)}
          foot={
            <>
              <button type="button" className="btn" aria-label="返回符号结果" onClick={() => expand(false)}>
                返回结果
              </button>
              <button type="button" className="btn primary" onClick={() => choose(active)}>
                定位
                <ArrowUpRight size={14} />
              </button>
            </>
          }
        >
          <SymbolPeek row={active} text={texts.get(active.path) ?? ''} />
        </Modal>
      )}
    </>
  )
}

export function SymbolDialog({ request, workspace, close, go, staged }: Props) {
  const { compiler, initial, point, lease } = request
  const [mode, setMode] = useState<SymbolMode>(initial)
  const [text, search] = useState(request.seed ?? '')
  const [submitted, submit] = useState(request.seed ?? '')
  const [composing, compose] = useState(false)
  const deferredJump = useRef<string | null>(null)
  const [cursor, move] = useState(0)
  const [aliases, keep] = useState(false)
  const [preferred, setPreferred] = useState('')
  const [revision, refresh] = useState(0)
  const [answer, report] = useState<Answer>()
  const [problem, warn] = useState('')
  const [loading, wait] = useState(true)
  const [progress, setProgress] = useState<{ loaded: number; total: number }>()
  const [nextName, rename] = useState<string>()
  const project = useRef<{ source: Answer['source']; input: ProjectSources } | null>(null)
  const pending = useRef<AbortController | null>(null)
  const opening = useRef<AbortController | null>(null)
  const filter = useRef<HTMLInputElement>(null)
  const term = mode === 'project' ? submitted : ''
  const filtering = mode === 'project' && term !== text.trim()
  const visible =
    !filtering && answer?.result.mode === mode && (mode !== 'project' || answer.result.name === term)
      ? answer
      : undefined
  const partial =
    !!visible?.input &&
    (visible.input.incomplete || (!followImports(mode) && visible.result.count < visible.input.total))
  useLayoutEffect(() => () => opening.current?.abort(), [visible, mode, text, revision])
  function pick(next: SymbolMode) {
    if (mode === next) return
    if (preferred) prioritize('')
    deferredJump.current = null
    compose(false)
    search('')
    submit('')
    move(0)
    setMode(next)
    keep(false)
  }
  function prioritize(folder: string) {
    deferredJump.current = null
    project.current = null
    setPreferred(folder)
  }
  function reload() {
    deferredJump.current = null
    project.current = null
    refresh((value) => value + 1)
  }
  function jump(spot: SymbolSpot) {
    if (!visible) return
    const result = { ...visible.result, rows: matches(visible.result, text) }
    const locate = () => go(spot, result, requestedTexts({ ...visible, result }))
    if (!spot.savedVersion) return locate()
    opening.current?.abort()
    const control = (opening.current = new AbortController())
    void verifySpot(workspace, lease, spot, control.signal).then(
      () => {
        if (control.signal.aborted) return
        if (request.source !== workspace.active) warn('编辑器位置已变化，请重新选择符号。')
        else locate()
      },
      (e) => {
        if (!control.signal.aborted) warn(message(e))
      },
    )
  }
  // Let the first collection finish while typing. Reuse its immutable snapshot
  // for subsequent queries instead of restarting the worker on every key.
  useEffect(() => {
    if (!filtering || loading || composing) return
    const timer = setTimeout(() => submit(text.trim()), 140)
    return () => clearTimeout(timer)
  }, [filtering, loading, composing, text])
  useEffect(() => {
    if (deferredJump.current === null || loading || filtering) return
    if (problem) {
      deferredJump.current = null
      return
    }
    if (!visible) return
    const intended = deferredJump.current
    deferredJump.current = null
    const first = visible.result.rows[0]
    if (first && visible.result.mode === 'project' && intended === term)
      go(first, visible.result, requestedTexts(visible))
  }, [visible, loading, filtering, problem, term, go])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    pending.current = controller
    report(undefined)
    wait(true)
    setProgress(undefined)
    warn('')
    move(0)
    async function run() {
      try {
        workspace.assertCurrent(lease)
        let source: SourceFile =
          request.source ?? project.current?.source ?? (await projectAnchor(workspace, lease, signal))
        signal.throwIfAborted()
        if (request.source && request.source !== workspace.active)
          throw new Error('编辑器已改变，请重新选择符号。')
        let input: ProjectSources | undefined
        let result: Symbols
        if (mode === 'outline') result = await compiler.outline(source, signal)
        else {
          const scope = followImports(mode) ? 'file' : 'project'
          const saved = savedInsight(mode)
          if (saved) {
            if (!request.source) throw Error('请先打开项目中的 JS 或 TS 文件。')
            source = await savedAnchor(workspace, lease, request.source, signal)
          }
          input =
            (saved ? undefined : project.current?.input) ??
            (await workspace.inspectionSources(source, signal, scope, saved, {
              preferred,
              localOnly: saved,
              progress(loaded, total) {
                if (!signal.aborted && total > 20) setProgress({ loaded, total })
              },
            }))
          signal.throwIfAborted()
          const where = { line: point.line, column: point.column }
          const query: SymbolQuery =
            mode === 'project'
              ? { mode, search: term }
              : mode === 'rename'
                ? { mode, keepAliases: aliases, ...where }
                : { mode, ...where }
          result = await compiler.symbols(input, source.path, query, signal)
          if (saved) await markSaved(workspace, source.path, input, result, signal)
        }
        signal.throwIfAborted()
        workspace.assertCurrent(lease)
        if (request.source && request.source !== workspace.active)
          throw new Error('编辑器已改变，请重新选择符号。')
        if (input && input.tabs !== workspace.getState().tabs) throw new Error('分析时草稿已变化，请刷新。')
        if (input && !savedInsight(mode) && (mode !== 'definition' || !input.available.size))
          project.current = { source, input }
        const data = { input, result, source }
        if (mode === 'definition' && result.rows.length === 1) {
          const row = result.rows[0]
          if (
            row.path !== point.path ||
            row.line !== point.line ||
            point.column < row.column ||
            point.column > row.column + row.length
          ) {
            go(row, result, requestedTexts(data))
            return
          }
          result.notes.push('光标已经位于定义处。')
        }
        move(initialCursor(result, point))
        report(data)
      } catch (error) {
        if (!signal.aborted) warn(message(error))
      } finally {
        if (!signal.aborted) wait(false)
        if (pending.current === controller) pending.current = null
      }
    }
    const timer = setTimeout(() => void run(), 0)
    return () => {
      clearTimeout(timer)
      if (pending.current === controller) {
        controller.abort()
        pending.current = null
      }
    }
  }, [request, mode, term, aliases, preferred, revision, workspace, compiler, lease, point])
  useEffect(() => {
    if (mode === 'rename' || mode === 'hover' || !matchMedia('(pointer:fine)').matches) return
    const tick = requestAnimationFrame(() => filter.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(tick)
  }, [mode])
  const lookup = mode === 'outline' || mode === 'project'
  return (
    <Modal
      title="代码符号"
      hint={
        request.source ? point.path + ' · ' + point.line + ':' + point.column : '从项目中查找 JS 或 TS 声明'
      }
      close={close}
      extra="lyc-modal lyc-symbols"
      wide
    >
      <div className="lyc-symbol-tabs" role="group" aria-label="符号操作">
        {modes.map(([value, title, label]) => (
          <button
            key={value}
            aria-pressed={mode === value}
            title={label}
            onClick={() => pick(value)}
            disabled={!request.source && value !== 'project'}
          >
            {title}
          </button>
        ))}
      </div>
      {mode === 'hover' ? (
        <div className="lyc-type-heading">
          <span>当前位置 · 类型与文档</span>
          <IconButton icon={RefreshCw} label="刷新类型说明" onClick={reload} size={15} disabled={loading} />
        </div>
      ) : (
        mode !== 'rename' && (
          <div className="lyc-sym-search">
            <div className="search-box">
              <Search size={15} />
              <input
                ref={filter}
                aria-label="搜索符号"
                placeholder={
                  mode === 'project'
                    ? '输入名称，可用 类名.成员名'
                    : lookup
                      ? '筛选函数、类型或成员'
                      : '按文件名或代码筛选'
                }
                value={text}
                maxLength={160}
                onChange={(event) => {
                  deferredJump.current = null
                  search(event.currentTarget.value)
                  move(0)
                }}
                onCompositionStart={() => compose(true)}
                onCompositionEnd={() => compose(false)}
                onKeyDown={(event) => {
                  if (composing || event.nativeEvent.isComposing) return
                  if (!visible) {
                    if (mode === 'project' && event.key === 'Enter' && (loading || filtering)) {
                      event.preventDefault()
                      deferredJump.current = text.trim()
                    }
                    return
                  }
                  const rows = matches(visible.result, text)
                  if (!rows.length) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    jump(rows[cursor] ?? rows[0])
                  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    move((cursor + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length)
                  }
                }}
              />
            </div>
            <IconButton
              icon={RefreshCw}
              label="刷新符号结果"
              onClick={reload}
              size={15}
              disabled={loading}
            />
          </div>
        )
      )}
      {loading || filtering ? (
        <div className="lyc-sym-empty" role="status">
          <Spinner />
          {mode === 'outline'
            ? '正在读取当前文件…'
            : mode === 'hover'
              ? '正在读取保存版的类型与文档…'
              : mode === 'implementation'
                ? '正在查找保存版中的实现…'
                : mode === 'definition'
                  ? '正在解析定义和依赖…'
                  : project.current
                    ? '正在筛选项目符号…'
                    : '正在分析项目源码与编辑器草稿…'}
          {progress && (!project.current || savedInsight(mode)) && (
            <small>
              已载入 {progress.loaded} / {progress.total} 个项目文件
            </small>
          )}
          <button className="text-btn" onClick={close}>
            取消分析
          </button>
        </div>
      ) : problem ? (
        <div className="lyc-sym-empty">
          <CodeXml size={20} />
          <p role="alert">{problem}</p>
          <button className="text-btn" onClick={reload}>
            重新分析
          </button>
        </div>
      ) : (
        visible && (
          <>
            <ScopeDetails
              answer={visible}
              incomplete={partial}
              preferred={preferred}
              prioritize={prioritize}
            />
            {mode === 'hover' && visible.result.hover && <TypeCard hint={visible.result.hover} />}
            {mode === 'rename' && visible.input ? (
              <RenameReview
                workspace={workspace}
                request={request}
                result={visible.result}
                snapshot={visible.input}
                keepAliases={aliases}
                chooseMode={keep}
                value={nextName}
                edit={rename}
                partial={partial}
                staged={staged}
                refresh={reload}
              />
            ) : (
              <Results answer={visible} filter={text} cursor={cursor} move={move} choose={jump} />
            )}
          </>
        )
      )}
    </Modal>
  )
}
