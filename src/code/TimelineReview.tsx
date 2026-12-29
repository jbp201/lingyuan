import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Eye, FileCode2, FileDiff, RefreshCw, Search } from 'lucide-react'
import { TimelineOriginal } from './TimelineOriginal'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { CodeWorkspace, TimelineSnapshot } from './workspace'
import {
  compareRevision,
  editedBlocks,
  planRestore,
  readWindow,
  type Comparison,
  type Region,
  type RestoreBlock,
  type RestorePlan,
  type TextPage,
} from './timeline'

export type TimelineSource = { key: string; title: string; text: string }
type Props = {
  snapshot: TimelineSnapshot
  source: TimelineSource
  workspace: CodeWorkspace
  refresh: () => void
  staged: () => void
}
type Details = { kind: 'inspect'; index: number } | { kind: 'restore'; plan: RestorePlan }
const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))
const pageSize = 24

function location(region: Region) {
  return region.count > 1
    ? '第 ' + region.line + '–' + (region.line + region.count - 1) + ' 行'
    : '第 ' + region.line + ' 行'
}

export function VersionLines({
  text,
  region,
  side,
  full = false,
}: {
  text: string
  region: Region
  side: 'before' | 'after'
  full?: boolean
}) {
  const [history, visit] = useState<TextPage[]>([])
  const list = useRef<HTMLDivElement>(null)
  const page = useMemo(
    () =>
      readWindow(
        text,
        region,
        full ? (matchMedia('(min-width:731px)').matches ? 6 : 2) : 0,
        history.at(-1),
        full ? 90 : 3,
        full ? 14000 : 280,
      ),
    [text, region, history, full],
  )
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [page])
  return (
    <div className="lyc-time-code" data-side={side} data-full={full}>
      <div dir="ltr" ref={list}>
        {!page.rows.length && <p>{text ? '此处没有代码行' : '空文件'}</p>}
        {page.rows.map((row, index) => (
          <div key={index} data-mark={row.changed}>
            <small aria-hidden>{row.partial ? '↪' : row.line}</small>
            <code>
              {row.text || <em>空行</em>}
              {row.continues && <em>…</em>}
              {row.noNewline && <em>无行尾换行</em>}
            </code>
          </div>
        ))}
      </div>
      {full && (history.length > 0 || page.next) && (
        <footer>
          <IconButton
            icon={ChevronLeft}
            size={14}
            label="上一页代码"
            disabled={!history.length}
            onClick={() => visit(history.slice(0, -1))}
          />
          <small>第 {history.length + 1} 页</small>
          <IconButton
            icon={ChevronRight}
            size={14}
            label="下一页代码"
            disabled={!page.next}
            onClick={() => {
              if (page.next) visit([...history, page.next])
            }}
          />
        </footer>
      )}
      {!full && page.next && <small>其余内容可在「对照」中查看</small>}
    </div>
  )
}

function BlockCard({
  block,
  diff,
  picked,
  edited,
  disabled,
  toggle,
  inspect,
}: {
  block: RestoreBlock
  diff: Comparison
  picked: boolean
  edited: boolean
  disabled: boolean
  toggle: () => void
  inspect: () => void
}) {
  const { before, after } = block
  return (
    <article className="lyc-time-block" data-restore-block={block.id} data-picked={picked}>
      <header>
        <label>
          <input
            type="checkbox"
            aria-label={'选择片段 ' + (block.id + 1)}
            checked={picked}
            disabled={disabled}
            onChange={toggle}
          />
          <b>{diff.current === null ? '新建草稿' : location(before)}</b>
          {!!before.count && <span className="lyc-time-minus">−{before.count}</span>}
          {!!after.count && <span className="lyc-time-plus">+{after.count}</span>}
        </label>
        {edited && <small>涉及草稿</small>}
        <button
          className="text-btn"
          type="button"
          onClick={inspect}
          aria-label={'对照片段 ' + (block.id + 1)}
        >
          <Eye size={14} />
          对照
        </button>
      </header>
      {before.count > 0 && <VersionLines text={diff.current ?? ''} region={before} side="before" />}
      {after.count > 0 && <VersionLines text={diff.source} region={after} side="after" />}
      {!after.count && !before.count && <p className="lyc-inset">恢复为空文件。</p>}
    </article>
  )
}

function BlockReview({
  details,
  diff,
  edited,
  selected,
  toggle,
  close,
  source,
  snapshot,
  workspace,
  staged,
  refresh,
}: Props & {
  details: Details
  diff: Comparison
  edited: ReadonlySet<number>
  selected: ReadonlySet<number>
  toggle: (id: number) => void
  close: () => void
}) {
  const [index, move] = useState(() =>
    details.kind === 'inspect'
      ? details.index
      : Math.max(
          0,
          details.plan.preview.blocks.findIndex((block) => edited.has(block.id)),
        ),
  )
  const [accepted, accept] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const controller = useRef<AbortController | null>(null)
  const plan = details.kind === 'restore' ? details.plan : undefined
  const show = plan?.preview ?? diff
  const block = show.blocks[index]
  const overwritten = plan ? show.blocks.filter((b) => edited.has(b.id)).length : 0
  const confirm = !!plan && (overwritten > 0 || show.whole)
  useEffect(() => () => controller.current?.abort(), [])
  async function apply() {
    if (!plan || controller.current || (confirm && !accepted)) return
    if (error) {
      refresh()
      return
    }
    const control = new AbortController()
    controller.current = control
    wait(true)
    try {
      const name = snapshot.path.split('/').at(-1)!
      await workspace.stageRestore(
        snapshot,
        plan.change,
        '恢复 ' + name + ' · ' + source.title,
        control.signal,
      )
      staged()
    } catch (reason) {
      if (!control.signal.aborted) warn(message(reason))
    } finally {
      controller.current = null
      if (!control.signal.aborted) wait(false)
    }
  }
  return (
    <Modal
      title={plan ? '预览恢复草稿' : '片段对照'}
      close={close}
      wide
      extra="lyc-modal lyc-time-review"
      hint={snapshot.path + ' · ' + source.title}
      foot={
        <>
          <button className="btn" type="button" onClick={close}>
            {plan ? '返回选择' : '关闭对照'}
          </button>
          {plan ? (
            <button
              className="btn primary"
              type="button"
              disabled={busy || (confirm && !accepted)}
              onClick={() => void apply()}
            >
              {busy ? <Spinner /> : error ? <RefreshCw size={14} /> : <Check size={15} />}
              {error ? '重新读取' : busy ? '正在核对' : '应用到草稿'}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={!!snapshot.conflict}
              onClick={() => toggle(block.id)}
            >
              {selected.has(block.id) ? '取消此片段' : '选中此片段'}
            </button>
          )}
        </>
      }
    >
      <div className="lyc-time-step">
        <span>
          {plan ? '所选片段' : '片段'} {index + 1} / {show.blocks.length}
        </span>
        {edited.has(block.id) && <small>涉及未保存编辑</small>}
        <IconButton
          icon={ChevronLeft}
          size={16}
          label="上一片段"
          disabled={!index}
          onClick={() => move(index - 1)}
        />
        <IconButton
          icon={ChevronRight}
          size={16}
          label="下一片段"
          disabled={index + 1 >= show.blocks.length}
          onClick={() => move(index + 1)}
        />
      </div>
      <div key={block.id} className="lyc-time-pair">
        <section>
          <header>
            <b>{snapshot.current === null ? '文件不存在' : snapshot.dirty ? '当前草稿' : '当前文件'}</b>
            <span>{block.before.count ? location(block.before) : '此处没有原行'}</span>
          </header>
          <VersionLines full text={show.current ?? ''} region={block.before} side="before" />
        </section>
        <section>
          <header>
            <b>{plan ? '恢复后草稿' : '历史版本'}</b>
            <span>{block.after.count ? location(block.after) : '此处没有新行'}</span>
          </header>
          <VersionLines full text={show.source} region={block.after} side="after" />
        </section>
      </div>
      {plan && (
        <div className="lyc-time-check">
          <p>
            {snapshot.current === null
              ? '将在原路径新建草稿。'
              : '仅替换选中的 ' + show.blocks.length + ' 个片段。'}
            保留未选内容，保存前可撤销。
          </p>
          {workspace.getState().draftBatch && <p>本次操作会结束上一批草稿的整批撤销，已有内容保留。</p>}
          {confirm && (
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={accepted}
                onChange={(event) => accept(event.target.checked)}
              />
              {show.whole
                ? '已核对整份文件，将替换当前内容'
                : '已核对将被替换的 ' + overwritten + ' 处未保存编辑'}
            </label>
          )}
        </div>
      )}
      {error && (
        <p className="lyc-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}

function Blocks({ diff, edited, ...props }: Props & { diff: Comparison; edited: Set<number> }) {
  const { snapshot } = props
  const [selected, pick] = useState<Set<number>>(() => new Set())
  const [query, search] = useState('')
  const [page, move] = useState(0)
  const [details, show] = useState<Details>()
  const [original, openOriginal] = useState(false)
  const [error, warn] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const all = useRef<HTMLInputElement>(null)
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase()
    return !term
      ? diff.blocks
      : diff.blocks.filter(
          ({ before, after }) =>
            (diff.current ?? '').slice(before.from, before.to).toLowerCase().includes(term) ||
            diff.source.slice(after.from, after.to).toLowerCase().includes(term),
        )
  }, [query, diff])
  const shown = matches.slice(page * pageSize, (page + 1) * pageSize)
  const pages = Math.ceil(matches.length / pageSize)
  const selectedMatches = matches.filter((block) => selected.has(block.id)).length
  const checked = !!selectedMatches && selectedMatches === matches.length
  const available = matches.filter((block) => !edited.has(block.id))
  useEffect(() => {
    if (all.current) all.current.indeterminate = !!selectedMatches && !checked
  }, [selectedMatches, checked])
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [page, matches])
  function toggle(ids: number[]) {
    const next = new Set(selected)
    const remove = ids.every((id) => next.has(id))
    for (const id of ids) {
      if (remove) next.delete(id)
      else next.add(id)
    }
    warn('')
    pick(next)
  }
  function preview() {
    try {
      show({ kind: 'restore', plan: planRestore(snapshot.path, diff, selected) })
    } catch (reason) {
      warn(message(reason))
    }
  }
  const readOriginal = (
    <button type="button" className="text-btn" aria-label="查看历史原文" onClick={() => openOriginal(true)}>
      <FileCode2 size={14} />
      原文
    </button>
  )
  const documentView = original && (
    <TimelineOriginal
      diff={diff}
      title={snapshot.path + ' · ' + props.source.title}
      inspect={(index) => show({ kind: 'inspect', index })}
      close={() => openOriginal(false)}
    />
  )
  if (!diff.blocks.length)
    return (
      <div className="lyc-time-empty">
        <Check size={23} />
        <p>所选版本与{snapshot.dirty ? '当前草稿' : '当前文件'}一致。</p>
        {readOriginal}
        {documentView}
      </div>
    )
  return (
    <>
      {diff.whole && (
        <p className="lyc-time-warning">变更跨度较大，无法安全拆成多个片段。本次只支持整份核对后恢复。</p>
      )}
      {diff.blocks.length > 5 && (
        <div className="search-box">
          <Search size={14} />
          <input
            aria-label="筛选差异片段"
            placeholder="按变更内容筛选"
            value={query}
            maxLength={160}
            onChange={(event) => {
              search(event.currentTarget.value)
              move(0)
            }}
          />
        </div>
      )}
      <div className="lyc-time-choose">
        <label>
          <input
            ref={all}
            type="checkbox"
            checked={checked}
            disabled={!matches.length || !!snapshot.conflict}
            onChange={() => toggle(matches.map((block) => block.id))}
          />
          {query.trim() ? '选择匹配项' : '全选片段'}
        </label>
        {!!edited.size && !!available.length && (
          <button
            className="text-btn"
            type="button"
            disabled={!!snapshot.conflict}
            title="只选择当前结果中不涉及未保存修改的片段"
            onClick={() => {
              pick(new Set(available.map((block) => block.id)))
              warn('')
            }}
          >
            避开草稿
          </button>
        )}
        {readOriginal}
        <span>
          已选 {selected.size} / {diff.blocks.length}
        </span>
      </div>
      {selectedMatches < selected.size && (
        <p className="lyc-time-note">
          已选的 {selected.size - selectedMatches} 处不在当前筛选结果中。
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              search('')
              move(0)
            }}
          >
            清除筛选
          </button>
        </p>
      )}
      <div className="lyc-time-blocks" ref={list}>
        {!shown.length && <p className="lyc-inset">没有匹配的差异。</p>}
        {shown.map((block) => (
          <BlockCard
            key={block.id}
            block={block}
            diff={diff}
            edited={edited.has(block.id)}
            picked={selected.has(block.id)}
            disabled={!!snapshot.conflict}
            toggle={() => toggle([block.id])}
            inspect={() => show({ kind: 'inspect', index: block.id })}
          />
        ))}
      </div>
      {pages > 1 && (
        <div className="lyc-time-pages">
          <IconButton
            icon={ChevronLeft}
            size={14}
            label="上一页片段"
            disabled={!page}
            onClick={() => move(page - 1)}
          />
          <span>
            第 {page + 1} / {pages} 页
          </span>
          <IconButton
            icon={ChevronRight}
            size={14}
            label="下一页片段"
            disabled={page + 1 >= pages}
            onClick={() => move(page + 1)}
          />
        </div>
      )}
      {error && (
        <p className="lyc-error" role="alert">
          {error}
        </p>
      )}
      <footer className="lyc-time-foot">
        <span>
          {snapshot.conflict ? '只读对照' : snapshot.current === null ? '将新建草稿' : '未选内容保持原样'}
        </span>
        <button
          type="button"
          className="btn primary"
          disabled={!selected.size || !!snapshot.conflict}
          onClick={preview}
        >
          <FileDiff size={15} />
          预览恢复{selected.size ? ' · ' + selected.size : ''}
        </button>
      </footer>
      {documentView}
      {details && (
        <BlockReview
          {...props}
          diff={diff}
          edited={edited}
          selected={selected}
          toggle={(id) => toggle([id])}
          details={details}
          close={() => show(undefined)}
        />
      )}
    </>
  )
}

export function RevisionChanges(props: Props) {
  const { snapshot, source } = props
  const [value, ready] = useState<{ diff: Comparison; edited: Set<number> }>()
  const [error, warn] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const diff = compareRevision(snapshot.current, source.text)
        const saved = snapshot.saved?.text ?? ''
        const draft = snapshot.dirty
          ? source.text === saved
            ? diff
            : compareRevision(snapshot.current, saved)
          : undefined
        ready({ diff, edited: editedBlocks(diff, draft) })
      } catch (reason) {
        warn(message(reason))
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [snapshot, source.text])
  if (error)
    return (
      <p role="alert" className="lyc-error">
        {error}
      </p>
    )
  if (!value)
    return (
      <div className="lyc-time-empty" role="status">
        <Spinner />
        正在逐行比较…
      </div>
    )
  return <Blocks {...props} {...value} />
}
