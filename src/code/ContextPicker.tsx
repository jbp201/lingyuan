import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Crosshair,
  FilePlus2,
  ListFilter,
  Paperclip,
  Search,
  TextSelect,
  X,
} from 'lucide-react'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import { contextMessage, locationText } from './context'
import {
  changeNames,
  contextLength,
  contextProblem,
  issueLabel,
  lastLine,
  lineTag,
  matchesEditor,
  MAX_CONTEXT_CHARS,
  MAX_CONTEXT_PARTS,
  readContextSource,
  type CodePart,
  type ContextPart,
  type ContextSource,
  type IssuePart,
} from './context-parts'
import type { CodeState, CodeWorkspace } from './workspace'
import { dirty } from './workspace'
import type { SelectionReader } from './Editor'
import './context-picker.css'

type Props = {
  state: CodeState
  workspace: CodeWorkspace
  close: () => void
  resume: () => void
  locate: (path: string, line: number, column: number) => void
  deliver: (message: ReturnType<typeof contextMessage>) => Promise<void>
  showPicked: boolean
  selection?: ReturnType<SelectionReader>
}
type Editor = { source: ContextSource; original?: CodePart; focus?: number; issueLine?: number }
const count = (n: number) => n.toLocaleString('zh-CN')
const reasonText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))
const firstPage = 60

// Keep the software keyboard closed until a touch user chooses a field.
function useDesktopField(enabled = true) {
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!enabled || !window.matchMedia('(pointer: fine)').matches) return
    const frame = requestAnimationFrame(() => {
      if (!field.current?.getClientRects().length) return
      field.current.focus({ preventScroll: true })
      field.current.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [enabled])
  return field
}

function SourceList({
  state,
  selection,
  locked,
  loading,
  select,
  stage,
}: Pick<Props, 'state' | 'selection'> & {
  locked: boolean
  loading: string
  select: (path: string, whole: boolean) => void
  stage: (parts: CodePart[]) => void
}) {
  const [query, search] = useState('')
  const [limit, more] = useState(firstPage)
  const searchBox = useDesktopField(!locked)
  const { files, tabs, active, contextParts } = state
  const matches = useMemo(() => {
    const keys = query.toLowerCase().trim().replaceAll('\\', '/').split(/\s+/)
    const paths = [
      ...new Set([...(active ? [active] : []), ...tabs.map((t) => t.path), ...files.map((f) => f.path)]),
    ]
    return paths.filter((path) => keys.every((key) => path.toLowerCase().includes(key)))
  }, [files, tabs, active, query])
  const ranges = selection?.parts ?? []
  const missing = ranges.filter(
    (choice) =>
      !contextParts.some(
        (part) =>
          part.kind === 'code' &&
          part.path === choice.path &&
          part.text === choice.text &&
          part.fromLine === choice.fromLine &&
          part.fromColumn === choice.fromColumn,
      ),
  )
  const added = missing.length === 0
  const choices = added ? ranges : missing
  const range = choices[0]
  const list = useRef<HTMLDivElement>(null)
  return (
    <div className="lyc-ctx-sources">
      {selection?.issue && <p>{selection.issue}</p>}
      {range && (
        <button
          className="lyc-ctx-current"
          data-added={added}
          disabled={locked || added}
          title={choices.map(locationText).join('\n')}
          onClick={() => stage(choices)}
        >
          {added ? <Check size={16} /> : <TextSelect size={16} />}
          <span>
            {added ? '选区已加入' : '加入选区'} ·{' '}
            {choices.length === 1 ? lineTag(range) : choices.length + ' 处'}
            <small>{range.path}</small>
          </span>
          <small>{count(contextLength(choices))} 字符</small>
        </button>
      )}
      <div className="search-box">
        <Search size={15} />
        <input
          ref={searchBox}
          placeholder="筛选项目文件"
          aria-label="筛选上下文文件"
          value={query}
          onChange={(event) => {
            search(event.currentTarget.value)
            more(firstPage)
            if (list.current) list.current.scrollTop = 0
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.repeat &&
              !event.nativeEvent.isComposing &&
              matches.length &&
              !locked
            ) {
              event.preventDefault()
              select(matches[0], false)
            }
          }}
        />
      </div>
      <p>点文件名选择行，或点右侧加入全文。</p>
      <div ref={list} className="lyc-ctx-files">
        {matches.slice(0, limit).map((path) => {
          const tab = tabs.find((t) => t.path === path)
          const selected = contextParts.filter((p) => p.kind === 'code' && p.path === path)
          const split = path.lastIndexOf('/') + 1
          return (
            <div key={path} className="lyc-ctx-file" data-selected={selected.length > 0}>
              <button
                title={path}
                aria-label={'选择行 · ' + path}
                disabled={locked}
                onClick={() => select(path, false)}
              >
                <span>{path.slice(split)}</span>
                <small>
                  {[
                    tab && dirty(tab) ? '未保存' : path === active ? '当前' : tab ? '已打开' : '',
                    path.slice(0, split) || '项目根目录',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </button>
              {loading === path ? (
                <Spinner />
              ) : selected.length ? (
                <span>
                  <Check size={14} />
                  {selected.length} 段
                </span>
              ) : (
                <button
                  aria-label={'加入全文 · ' + path}
                  title={'加入全文 · ' + path}
                  disabled={locked}
                  onClick={() => select(path, true)}
                >
                  <FilePlus2 size={14} /> 全文
                </button>
              )}
            </div>
          )
        })}
        {matches.length > limit && (
          <button className="text-btn" onClick={() => more(limit + firstPage)}>
            查看更多文件
          </button>
        )}
        {!matches.length && <p>{query ? '没有匹配的文件。' : '项目中还没有文本文件。'}</p>}
        {state.truncated && <p>项目较大，仅列出已载入的文件。</p>}
      </div>
    </div>
  )
}

function LinePreview({ item, highlight }: { item?: CodePart; highlight?: number }) {
  const [page, move] = useState(0)
  const body = useRef<HTMLPreElement>(null)
  const size = 160
  const lines = item?.text.slice(0, MAX_CONTEXT_CHARS).split('\n') ?? []
  const offset = page * size
  const first = (item?.fromLine ?? 1) + offset
  useEffect(() => {
    const view = body.current
    const row = view?.querySelector<HTMLElement>('[data-issue]')
    if (view && row) view.scrollTop = row.offsetTop - (view.clientHeight - row.offsetHeight) / 2
  }, [first, highlight])
  return (
    <>
      {lines.length > size && (
        <div className="lyc-ctx-row lyc-ctx-pages">
          <p>
            预览第 {first}–{first + Math.min(size, lines.length - offset) - 1} 行
          </p>
          <IconButton
            icon={ArrowUp}
            label="上一页代码"
            size={14}
            onClick={() => move(page - 1)}
            disabled={!page}
          />
          <IconButton
            icon={ArrowDown}
            label="下一页代码"
            size={14}
            onClick={() => move(page + 1)}
            disabled={offset + size >= lines.length}
          />
        </div>
      )}
      <pre ref={body} className="lyc-ctx-code" tabIndex={0} aria-label="行范围预览" key={page}>
        {lines.slice(offset, offset + size).map((line, i) => (
          <span key={i} data-line={first + i} data-issue={first + i === highlight || undefined}>
            {line || '\u00a0'}
          </span>
        ))}
      </pre>
    </>
  )
}

function RangeEditor({
  editor: { source, original, focus, issueLine },
  parts,
  back,
  stage,
  locate,
}: {
  editor: Editor
  parts: ContextPart[]
  back: () => void
  stage: (part: CodePart) => void
  locate: Props['locate']
}) {
  const near = Math.max(1, Math.min(issueLine ?? focus ?? 1, source.count))
  const distance = issueLine ? 8 : 18
  const start = Math.min(original?.fromLine ?? Math.max(1, near - distance), source.count)
  const end = original?.whole
    ? source.count
    : Math.min(original ? lastLine(original) : focus || issueLine ? near + distance : 37, source.count)
  const [from, setFrom] = useState(String(start))
  const [to, setTo] = useState(String(end))
  const startField = useDesktopField()
  const endField = useRef<HTMLInputElement>(null)
  const first = Number(from)
  const last = Number(to)
  const valid =
    /^\d+$/.test(from) && /^\d+$/.test(to) && first >= 1 && first <= last && last <= source.count
  const item = valid ? source.lines(first, last) : undefined
  const problem = !item
    ? '请输入 1 到 ' + count(source.count) + ' 之间的行号，结束行不能小于起始行。'
    : item.text.length > MAX_CONTEXT_CHARS && first === last
      ? '这一行太长，请在编辑器中只选需要的部分。'
      : contextProblem(
          parts.filter((part) => part !== original),
          item,
        )
  return (
    <div className="lyc-ctx-range">
      <div className="lyc-ctx-row">
        <IconButton icon={ArrowLeft} label="返回片段列表" onClick={back} size={16} />
        <strong>{source.path}</strong>
      </div>
      <p>
        共 {count(source.count)} 行 · {count(source.length)} 字符{source.dirty && ' · 未保存'}
        {issueLine && ' · 上次检查第 ' + issueLine + ' 行'}
        {original && ' · 将用完整行替换原片段'}
      </p>
      <div className="lyc-ctx-fields">
        <label>
          从
          <input
            ref={startField}
            className="lyc-input"
            inputMode="numeric"
            enterKeyHint="next"
            aria-label="起始行"
            maxLength={8}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.repeat || event.nativeEvent.isComposing) return
              event.preventDefault()
              endField.current?.focus()
              endField.current?.select()
            }}
          />
        </label>
        <label>
          到
          <input
            ref={endField}
            className="lyc-input"
            inputMode="numeric"
            enterKeyHint="done"
            aria-label="结束行"
            maxLength={8}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.repeat || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (item && !problem) stage(item)
            }}
          />
        </label>
        <button
          className="text-btn"
          onClick={() => {
            setFrom('1')
            setTo(String(source.count))
          }}
        >
          全文
        </button>
      </div>
      {item && (
        <p>
          {count(item.text.length)} 字符
          {item.text.length > MAX_CONTEXT_CHARS && ' · 仅预览前 ' + count(MAX_CONTEXT_CHARS) + ' 个字符'}
        </p>
      )}
      <LinePreview item={item} highlight={issueLine} key={from + '-' + to} />
      {problem && (
        <div role="alert" className="lyc-error">
          {problem}
        </div>
      )}
      <div className="lyc-ctx-row">
        <button className="text-btn" onClick={() => locate(source.path, valid ? first : start, 1)}>
          <Crosshair size={14} />
          转到编辑器
        </button>
        <button className="btn primary" disabled={!!problem || !item} onClick={() => item && stage(item)}>
          {original ? '替换片段' : '加入片段'}
        </button>
      </div>
    </div>
  )
}

function caption(part: ContextPart) {
  if (part.kind === 'issue') return issueLabel(part)
  if (part.kind === 'diff') {
    const hunk = /^@@ -(\d+),\d+ \+(\d+),\d+ @@/.exec(part.text)
    return changeNames[part.origin] + (hunk ? ' · −' + hunk[1] + ' +' + hunk[2] : '')
  }
  const position = part.fromLine === part.toLine ? lineTag(part) + ':' + part.fromColumn : lineTag(part)
  return [part.whole ? '全文' : position, part.dirty && '未保存'].filter(Boolean).join(' · ')
}

function PickedList({
  state,
  locked,
  focus,
  expand,
  changed,
  locate,
  replace,
  update,
}: Pick<Props, 'state' | 'locate'> & {
  locked: boolean
  focus?: ContextPart
  expand: (item?: ContextPart) => void
  changed: Set<ContextPart>
  replace: (item: CodePart | IssuePart) => void
  update: (parts: ContextPart[]) => void
}) {
  const { contextParts: parts } = state
  const current = useRef<HTMLDivElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [focus, parts])
  function move(index: number, offset: number) {
    const next = [...parts]
    next.splice(index + offset, 0, ...next.splice(index, 1))
    update(next)
  }
  if (!parts.length)
    return (
      <div className="lyc-ctx-empty">
        <ListFilter size={24} />
        <b>选择与问题相关的代码</b>
        <p>可以从同一文件选多段，也可以组合多个文件。关闭面板后，已选内容保留到切换项目。</p>
      </div>
    )
  return (
    <div className="lyc-ctx-picked">
      <p>保留加入时的内容，按列表顺序带入草稿。</p>
      {parts.map((part, index) => {
        const opened = part === focus
        return (
          <div className="lyc-ctx-item" key={index} ref={opened ? current : undefined}>
            <div className="lyc-ctx-row">
              <button
                className="lyc-ctx-summary"
                aria-expanded={opened}
                title={part.kind === 'code' ? locationText(part) : part.path}
                onClick={() => expand(opened ? undefined : part)}
              >
                {opened ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>
                  <strong>{part.path}</strong>
                  <small>
                    {caption(part)} · {count(part.text.length)} 字符
                    {changed.has(part) && <b> · 编辑器内容已变</b>}
                  </small>
                </span>
              </button>
              <IconButton
                icon={X}
                label={'移除第 ' + (index + 1) + ' 段'}
                disabled={locked}
                onClick={() => update(parts.filter((p) => p !== part))}
                size={15}
              />
            </div>
            {opened && (
              <>
                <pre tabIndex={0}>{part.text}</pre>
                {(part.kind !== 'diff' || parts.length > 1) && (
                  <div className="lyc-ctx-row">
                    {part.kind !== 'diff' && (
                      <>
                        <button className="text-btn" disabled={locked} onClick={() => replace(part)}>
                          {part.kind === 'issue' ? '附近代码' : '调整行号'}
                        </button>
                        <button
                          className="text-btn"
                          disabled={locked}
                          onClick={() =>
                            part.kind === 'issue'
                              ? locate(part.path, part.line, part.column)
                              : locate(part.path, part.fromLine, part.fromColumn)
                          }
                        >
                          <Crosshair size={14} />
                          定位
                        </button>
                      </>
                    )}
                    {parts.length > 1 && (
                      <>
                        <IconButton
                          icon={ArrowUp}
                          label="上移片段"
                          disabled={locked || !index}
                          size={15}
                          onClick={() => move(index, -1)}
                        />
                        <IconButton
                          icon={ArrowDown}
                          label="下移片段"
                          disabled={locked || index === parts.length - 1}
                          size={15}
                          onClick={() => move(index, 1)}
                        />
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function ContextPicker({
  state,
  workspace,
  close,
  resume,
  locate,
  deliver,
  showPicked,
  selection,
}: Props) {
  const project = state.project!
  const parts = state.contextParts
  const changed = useMemo(
    () =>
      new Set(
        parts.filter((part) => {
          if (part.kind !== 'code') return false
          const tab = state.tabs.find((t) => t.path === part.path)
          return tab ? !matchesEditor(part, tab) : part.dirty
        }),
      ),
    [parts, state.tabs],
  )
  const [picked, show] = useState(showPicked)
  const [focus, expand] = useState<ContextPart | undefined>(parts.at(-1))
  const [editor, edit] = useState<Editor>()
  const [preview, review] = useState<ReturnType<typeof contextMessage>>()
  const [loading, wait] = useState('')
  const [adding, pending] = useState(false)
  const [error, warn] = useState('')
  const ticket = useRef(0)
  useEffect(
    () => () => {
      ticket.current++
    },
    [],
  )
  const locked = adding || !!loading
  const used = contextLength(parts)
  function reset() {
    ticket.current++
    wait('')
    warn('')
    edit(undefined)
    review(undefined)
  }
  function update(next: ContextPart[]) {
    workspace.setContextParts(project.lease, next)
    reset()
  }
  function stage(add: CodePart[], original?: CodePart) {
    const next = original ? parts.map((p) => (p === original ? add[0] : p)) : [...parts, ...add]
    try {
      update(next)
      expand(add.at(-1))
      if (original || editor) show(true)
    } catch (e) {
      warn(reasonText(e))
    }
  }
  async function select(path: string, whole: boolean, from?: CodePart | IssuePart) {
    if (locked) return
    const original = from?.kind === 'code' ? from : undefined
    const issueLine = from?.kind === 'issue' ? from.line : undefined
    if (!original && parts.length >= MAX_CONTEXT_PARTS)
      return warn('已选满 ' + MAX_CONTEXT_PARTS + ' 段，请先移除部分片段。')
    if (!original && used >= MAX_CONTEXT_CHARS) return warn('本次代码字符已用完，请先调整或移除片段。')
    const request = ++ticket.current
    wait(path)
    warn('')
    try {
      const source = await readContextSource(workspace, project.lease, path)
      if (request !== ticket.current) return
      if (issueLine && issueLine > source.count) return warn('诊断行超出当前文件范围，请重新检查。')
      if (whole) {
        const file = source.lines(1, source.count)
        if (!contextProblem(parts, file)) {
          stage([file])
          return
        }
        if (source.count > 1 && file.text.trim()) warn('全文超过剩余容量，请选择需要的行。')
      }
      const range = workspace.codeSelection
      edit({ source, original, issueLine, focus: range?.path === path ? range.fromLine : undefined })
      show(true)
    } catch (e) {
      if (request === ticket.current) warn(reasonText(e))
    } finally {
      if (request === ticket.current) wait('')
    }
  }
  async function confirm() {
    if (!preview || locked) return
    pending(true)
    warn('')
    try {
      workspace.assertCurrent(project.lease)
      await deliver(preview)
      workspace.assertCurrent(project.lease)
      workspace.setContextParts(project.lease, [])
      close()
    } catch (e) {
      warn(reasonText(e))
    } finally {
      pending(false)
    }
  }
  return (
    <Modal
      title="项目上下文"
      wide
      extra="lyc-modal lyc-context"
      hint="先在本机挑选代码。加入助手草稿后，发送时才会交给模型。"
      close={() => {
        if (adding) return
        ticket.current++
        close()
      }}
      foot={
        <>
          {error && (
            <div className="lyc-error" role="alert">
              {error}
            </div>
          )}
          <div className="lyc-ctx-limit" role="status">
            <span>
              已选 {parts.length} / {MAX_CONTEXT_PARTS} 段
            </span>
            <span>
              {count(used)} / {count(MAX_CONTEXT_CHARS)} 字符
            </span>
            <progress max={MAX_CONTEXT_CHARS} value={used} aria-label="已用代码字符数" />
          </div>
          {preview ? (
            <>
              <button className="btn" disabled={adding} onClick={reset}>
                返回调整
              </button>
              <button className="btn primary" disabled={adding} onClick={() => void confirm()}>
                {adding ? <Spinner /> : <Paperclip size={15} />}加入草稿
              </button>
            </>
          ) : (
            !editor && (
              <>
                {!!parts.length && state.active && (
                  <button className="btn" onClick={resume} disabled={locked}>
                    继续选代码
                  </button>
                )}
                <button
                  className="btn primary"
                  disabled={locked || !parts.length}
                  onClick={() => {
                    warn('')
                    show(true)
                    review(contextMessage(project.name, parts))
                  }}
                >
                  预览草稿
                  <ChevronRight size={15} />
                </button>
              </>
            )
          )}
        </>
      }
    >
      {preview ? (
        <div className="lyc-ctx-preview">
          <p>以下内容将追加到助手草稿，使用对话模式。请核对路径和代码，发送前可继续编辑或切换模式。</p>
          {!!changed.size && (
            <p className="lyc-ctx-warning">
              {changed.size} 段代码与当前编辑器不一致，仍将使用加入时的内容。
            </p>
          )}
          <pre tabIndex={0} aria-label="待加入的草稿内容">
            {preview.prompt}
          </pre>
        </div>
      ) : (
        <div className="lyc-ctx-body" data-picked={picked} data-editing={!!editor}>
          {!editor && (
            <div className="switch-tabs">
              <button data-active={!picked} aria-pressed={!picked} onClick={() => show(false)}>
                项目文件
              </button>
              <button data-active={picked} aria-pressed={picked} onClick={() => show(true)}>
                已选片段 · {parts.length}
              </button>
            </div>
          )}
          <SourceList
            {...{ state, selection, loading, stage }}
            locked={locked || !!editor}
            select={(path, whole) => void select(path, whole)}
          />
          {editor ? (
            <RangeEditor
              {...{ editor, parts, locate }}
              back={reset}
              stage={(part) => stage([part], editor.original)}
            />
          ) : (
            <PickedList
              {...{ state, locked, focus, expand, locate, update, changed }}
              replace={(part) => void select(part.path, false, part)}
            />
          )}
        </div>
      )}
    </Modal>
  )
}
