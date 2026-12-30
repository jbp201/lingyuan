import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, FileCode2, FolderOpen, LoaderCircle } from 'lucide-react'
import { scope, safeError, threadById, ui, useStoreStatus } from '../../core/app'
import { ensureFolderReady, useCode } from '../../core/workspace'
import { useProjectChat } from '../../core/project-chat'
import { priorRequest } from '../../core/recovery'
import { protectedTurn } from '../../conversation-context/policy'
import { redact } from '../../engine/common'
import { suspectedSecret } from '../../folder-guides/model'
import type { ChatEntry, Thread } from '../../core/types'
import type { AuditEntry } from '../../engine/contracts'
import type { CodeWorkspace } from '../workspace'
import type { SavedLocation } from '../lookup/locations'
import { localPage, parse, projectOf, type Group, type Results, type Reading } from './parse'
import { ReadButton } from '../../text-reader'
import './records.css'

type Props = { entry: ChatEntry; thread: Thread; step: AuditEntry }
type To = (spot: SavedLocation) => void
const noChanges = () => () => {}
const number = (n: number) => n.toLocaleString('zh-CN')
const unavailable = '请在原设备的本机对话中查看项目记录。'
function eligible(thread: Thread, entry: ChatEntry) {
  const q = priorRequest(thread, entry)
  return (
    !!q &&
    !thread.origin &&
    !thread.originNode &&
    !thread.remoteSpace &&
    !protectedTurn(q) &&
    !protectedTurn(entry) &&
    entry.role === 'assistant'
  )
}

function live({ entry, thread, step }: Props, owner: string) {
  const page = ui()
  if (
    !useStoreStatus.getState().ready ||
    scope() !== owner ||
    (page.page === 'code'
      ? useProjectChat.getState().session?.active !== thread.id
      : page.thread !== thread.id)
  )
    return false
  const current = threadById(thread.id)
  const answer = current?.entries.find((m) => m.id === entry.id)
  return (
    !!current &&
    !!answer &&
    current.workspace?.id === thread.workspace?.id &&
    eligible(current, answer) &&
    !!answer.steps?.some(
      (s) =>
        s.id === step.id &&
        s.name === step.name &&
        s.reference === step.reference &&
        s.result === step.result,
    )
  )
}
function display(text: string) {
  return suspectedSecret(text) || redact(text) !== text ? '〔疑似敏感内容，已遮盖〕' : text
}

function Matches({ group, open, disabled }: { group: Group; open: To; disabled: boolean }) {
  const [shown, toggle] = useState(true)
  const { path, hits, version } = group
  return (
    <section aria-label={path}>
      <button
        type="button"
        className="ly-record-file"
        onClick={() => toggle(!shown)}
        aria-expanded={shown}
        title={path}
      >
        {shown ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <bdi dir="ltr">{path}</bdi>
        <small>{hits.length} 处</small>
      </button>
      {shown &&
        hits.map(({ line, column, snippet, offset, length }, i) => {
          const visible = display(snippet)
          const selected = visible === snippet && offset !== undefined && length !== undefined
          return (
            <button
              type="button"
              key={i}
              className="ly-record-hit"
              disabled={disabled || !version}
              aria-label={'定位 ' + path + ' 第 ' + line + ' 行第 ' + column + ' 列'}
              onClick={() =>
                version &&
                open({ path, version, line, column, length: selected ? length : 0, label: '查找结果' })
              }
            >
              <code>
                {line}:{column}
              </code>
              <span dir="ltr">
                {selected ? (
                  <>
                    {snippet.slice(0, offset)}
                    <mark>{snippet.slice(offset, offset + length)}</mark>
                    {snippet.slice(offset + length)}
                  </>
                ) : (
                  visible
                )}
              </span>
              <ArrowUpRight size={13} />
            </button>
          )
        })}
    </section>
  )
}

function SearchRecord({
  result,
  step,
  open,
  disabled,
}: {
  result: Results
  step: AuditEntry
  open: To
  disabled: boolean
}) {
  const query = typeof step.args?.query === 'string' ? display(step.args.query.trim()) : ''
  return (
    <div className="ly-record-search">
      <div className="ly-record-caption">
        {query && <bdi title={query}>{query}</bdi>}
        <span>{result.count + ' 处 · ' + result.groups.length + ' 个文件'}</span>
      </div>
      <small>
        本页已查 {number(result.scanned)} 个文件{step.args?.matchCase === true ? ' · 区分大小写' : ''}
        {step.args?.whole === true ? ' · 全词' : ''}
      </small>
      {!!result.notes.length && <p className="ly-record-note">{result.notes.join('')}</p>}
      {!!result.groups.length && (
        <div className="ly-record-scroll">
          {result.groups.map((g) => (
            <Matches key={g.path} group={g} open={open} disabled={disabled} />
          ))}
        </div>
      )}
    </div>
  )
}

function Reader({
  page,
  local,
  open,
  load,
  disabled,
}: {
  page: Reading
  local?: string
  open: To
  load: () => void
  disabled: boolean
}) {
  const { path, version, start, end, next } = page
  const [focus, setFocus] = useState(0)
  const [wrap, changeWrap] = useState(true)
  const value = local ?? page.retained
  const rows = useMemo(() => value.split('\n').map(display), [value])
  const displayed = useMemo(() => rows.join('\n'), [rows])
  const excerpt = page.clipped && local === undefined
  const point = start.line + ':' + start.column
  const go = (i: number) =>
    open({ path, version, line: start.line + i, column: i ? 1 : start.column, label: '阅读位置' })
  return (
    <div className="ly-record-read">
      <button
        className="ly-record-file"
        type="button"
        disabled={disabled}
        onClick={() => go(0)}
        title={'在编程台打开 ' + path + ' · ' + point}
      >
        <FileCode2 size={15} />
        <bdi dir="ltr">{path}</bdi>
        <ArrowUpRight size={15} />
      </button>
      <div className="ly-record-caption">
        <span>
          {start.line === end.line
            ? '第 ' + number(start.line) + ' 行'
            : '第 ' + number(start.line) + '–' + number(end.line) + ' 行'}
          {start.column > 1 ? ' · 从第 ' + number(start.column) + ' 列起' : ''}
          {page.total ? ' · 共 ' + number(page.total) + ' 行' : ''}
        </span>
        <ReadButton
          name={path}
          text={displayed}
          firstLine={start.line}
          firstColumn={start.column}
          origin={local !== undefined ? '已核对的本机片段' : '文件阅读回执'}
          note={
            (excerpt ? '操作记录仅保留了本页前段。' : '仅显示本次读取范围。') +
            (displayed !== value || value.includes('[已隐藏]') ? '部分内容已遮盖，列按显示文字计算。' : '')
          }
        />
        {rows.some((line) => line.length > 96) && (
          <button
            type="button"
            className="ly-record-wrap"
            aria-pressed={wrap}
            onClick={() => changeWrap(!wrap)}
          >
            自动换行
          </button>
        )}
      </div>
      {page.clipped && (
        <div className="ly-record-more">
          <small>{excerpt ? '操作记录仅保留本页前段。' : '以下为同版本本机片段，仅在此显示。'}</small>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setFocus(0)
              load()
            }}
          >
            {excerpt ? '核对本机片段' : '返回留存片段'}
          </button>
        </div>
      )}
      {value || !excerpt ? (
        <div
          className="ly-record-scroll ly-record-lines"
          data-wrap={wrap}
          data-wide={end.line >= 100000}
          key={String(excerpt)}
          role="group"
          aria-label="点击行号在编程台定位"
        >
          {rows.map((line, i) => {
            const n = start.line + i
            const canOpen = n <= end.line
            return (
              <div key={n} className="ly-record-line">
                <button
                  type="button"
                  disabled={disabled || !canOpen}
                  tabIndex={focus === i ? 0 : -1}
                  title={'在编程台打开第 ' + n + ' 行'}
                  aria-label={'定位到第 ' + n + ' 行'}
                  onClick={() => go(i)}
                  onFocus={() => setFocus(i)}
                  onKeyDown={(event) => {
                    const direction = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
                    if (!direction || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    const items = event.currentTarget
                      .closest('.ly-record-lines')
                      ?.querySelectorAll('button')
                    items?.[i + direction]?.focus()
                  }}
                >
                  {n}
                </button>
                <code dir="ltr">{line || ' '}</code>
              </div>
            )
          })}
        </div>
      ) : null}
      <small>
        {!page.size ? '本页无文字。 ' : ''}
        {next ? '下页从 ' + next.line + ':' + next.column + ' 继续。' : '已读至文件末尾。'}{' '}
        点行号在编程台定位。
      </small>
    </div>
  )
}

function Original({ step }: { step: AuditEntry }) {
  const [open, show] = useState(false)
  return (
    <details className="ly-record-raw" onToggle={(event) => show(event.currentTarget.open)}>
      <summary>
        查看原始记录
        <ChevronDown size={13} />
      </summary>
      {open && <pre>{step.result || JSON.stringify(step.args, null, 2)}</pre>}
    </details>
  )
}

type Bound = Props & { work: CodeWorkspace; lease: string; owner: string }
function BoundRecord(props: Bound) {
  const { thread, entry, step, work, lease, owner } = props
  const [ready, mark] = useState(false)
  const [busy, wait] = useState(false)
  const [failure, fail] = useState('')
  const [local, view] = useState<string>()
  const alive = useRef(false)
  const current = () =>
    alive.current &&
    live(props, owner) &&
    useCode.getState().workspace === work &&
    work.project?.lease === lease &&
    !work.getState().opening
  useEffect(() => {
    alive.current = true
    let detached = false
    void work
      .checkFolder()
      .then(() => {
        if (!detached) {
          if (current()) mark(true)
          else fail('请回到原对话核对项目记录。')
        }
      })
      .catch((e) => {
        if (!detached) fail(current() ? safeError(e) : '当前项目已变化。')
      })
    return () => {
      alive.current = false
      detached = true
    }
  }, [lease, work, step.status])
  const parsed = useMemo(() => (ready ? parse(step) : undefined), [ready, step])
  const run = async (action: () => Promise<void>) => {
    if (busy || !current()) return
    fail('')
    wait(true)
    try {
      await action()
    } catch (error) {
      if (current()) fail(safeError(error))
    } finally {
      if (alive.current) wait(false)
    }
  }
  const open: To = (spot) =>
    void run(async () => {
      const { jump } = await import('../lookup/jump')
      if (current()) await jump(thread, entry.id, spot)
    })
  function load() {
    if (local !== undefined) {
      view(undefined)
      return
    }
    if (parsed?.kind !== 'read' || !parsed.clipped) return
    void run(async () => {
      await work.checkFolder()
      if (!current()) return
      const file = await work.read(parsed.path, lease)
      if (current()) view(localPage(file, parsed))
    })
  }
  return (
    <div className="ly-project-record" aria-busy={(!ready && !failure) || busy}>
      {!ready && !failure && <LoaderCircle className="spin" size={14} />}
      {ready && (
        <>
          {step.note && <p>{step.note}</p>}
          {parsed?.kind === 'search' ? (
            <SearchRecord result={parsed} step={step} open={open} disabled={busy} />
          ) : parsed?.kind === 'read' ? (
            <Reader page={parsed} local={local} open={open} load={load} disabled={busy} />
          ) : step.status === 'success' ? (
            <small>旧记录或不完整记录，无法按版本定位。</small>
          ) : step.result ? (
            <p>{step.result}</p>
          ) : null}
          <Original step={step} />
        </>
      )}
      {failure && (
        <p className="ly-record-error" role="alert">
          {failure}
        </p>
      )}
    </div>
  )
}

export default function FileRecord(props: Props) {
  const { thread, step, entry } = props
  const project = projectOf(step)
  const owner = useStoreStatus((s) => (s.ready ? s.scope : undefined))
  const work = useCode((s) => (owner && s.owner === owner ? s.workspace : null))
  const folder = thread.workspace
  const [busy, wait] = useState(false)
  const [failure, fail] = useState('')
  const lease = useSyncExternalStore(work?.subscribe ?? noChanges, () => {
    if (work?.project && work.project.id === folder?.id && !work.getState().opening)
      return work.project.lease
  })
  if (!owner || !eligible(thread, entry)) return <p className="footnote">{unavailable}</p>
  if (!folder || (project && project !== folder.id) || (step.reference && !project))
    return <p className="footnote">项目关联已变化。请回到原项目查看记录。</p>
  if (!work || !lease) {
    const reopen = async () => {
      if (busy || !live(props, owner)) return
      wait(true)
      fail('')
      try {
        await ensureFolderReady(folder)
      } catch (error) {
        if (live(props, owner)) fail(safeError(error))
      } finally {
        wait(false)
      }
    }
    return (
      <div className="ly-project-record">
        <button type="button" className="text-btn" disabled={busy} onClick={() => void reopen()}>
          <FolderOpen size={15} />
          打开关联项目后查看
        </button>
        {failure && (
          <p className="ly-record-error" role="alert">
            {failure}
          </p>
        )}
      </div>
    )
  }
  return (
    <BoundRecord
      {...props}
      key={[owner, lease, thread.id, entry.id, step.id, step.reference].join(':')}
      work={work}
      lease={lease}
      owner={owner}
    />
  )
}
