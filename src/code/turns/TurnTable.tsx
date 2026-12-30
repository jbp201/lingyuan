import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Check,
  ChevronRight,
  FileMinus2,
  FilePenLine,
  FilePlus2,
  ListChecks,
  RefreshCw,
  Search,
  Undo2,
} from 'lucide-react'
import { go, ui, useData } from '../../core/app'
import { folderBusy } from '../../core/workspace'
import { IconButton, Modal, Spinner } from '../../ui/primitives'
import { FileTimeline, type TimelineRequest } from '../FileTimeline'
import { MAX_EDITS, BATCH_BYTES } from '../files'
import type { TurnFile, TurnMode, TurnPlan } from './contracts'
import type { ReviewProps } from './TurnReview'
import { TurnDetail } from './TurnDetail'

const batchSize = 60
const label = (mode: TurnMode) => (mode === 'revert' ? '退回' : '恢复')
const problem = (e: unknown) => (e instanceof Error ? e.message : '无法完成这次操作，请核对项目内容。')
const budget = '一次最多处理 30 个文件，前后版本合计不超过 6 MiB。'
const format = (bytes: number) =>
  bytes < 1024
    ? bytes + ' B'
    : bytes < 1024 * 1024
      ? Math.ceil(bytes / 1024) + ' KiB'
      : (bytes / 1024 / 1024).toFixed(1) + ' MiB'
const stale = '项目或对话已切换，请从原对话重新核对。'

function itemName(row: TurnFile, mode: TurnMode, check: boolean) {
  if (check)
    return mode === 'recover'
      ? row.created
        ? '放回文件'
        : '恢复写入'
      : row.created
        ? '收回文件'
        : '退回原文'
  if (row.state === 'same') return '无净变化'
  if (row.separate) return '查看记录'
  return row.created ? '新建' : '修改'
}

function pathLabel(path: string) {
  const at = path.lastIndexOf('/')
  if (at < 0 || path.length < 35) return path
  const parent = path.slice(0, at)
  const head = parent.length > 24 ? '…' + parent.slice(-24) : parent
  return (
    <>
      {path.slice(at + 1)}
      <span>{head}/</span>
    </>
  )
}

export default function TurnTable(props: ReviewProps) {
  const { workspace, lease, data, query, title, reload, close, valid, notice } = props
  const state = useSyncExternalStore(workspace.subscribe, workspace.getState)
  const occupied = useData((s) =>
    s.threads.some((t) => !t.origin && t.workspace?.id === query.projectId && folderBusy(t)),
  )
  const inUse = occupied || state.running || state.opening || state.writing
  const all = data.files
  const available = all.filter((f) => !f.returned)
  const returned = all.filter((f) => f.returned)
  const requested = all.find((file) => file.path === props.initialPath)
  const startMode =
    requested?.returned || !available.length || (notice?.prefer === 'recover' && returned.length)
      ? 'recover'
      : 'revert'
  const [mode, selectMode] = useState<TurnMode>(startMode)
  const [filter, search] = useState('')
  const initialIndex = (startMode === 'recover' ? returned : available).findIndex(
    (f) => f.path === requested?.path,
  )
  const [limit, more] = useState(Math.max(batchSize, initialIndex + 1))
  const [focused, focus] = useState(requested?.path ?? '')
  const [selection, choose] = useState(new Set<string>())
  const [plan, preview] = useState<TurnPlan>()
  const [confirmation, confirm] = useState(false)
  const [expired, expire] = useState(false)
  const [message, alert] = useState('')
  const [pending, wait] = useState(false)
  const [timeline, openTimeline] = useState<TimelineRequest>()
  const active = useRef(true)
  const executing = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!props.initialPath) return
    const box = list.current
    const item = box?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
    if (box && item) box.scrollTop += item.getBoundingClientRect().top - box.getBoundingClientRect().top
  }, [props.initialPath])
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (!plan) return
    const timer = setTimeout(() => expire(true), Math.max(0, plan.expires - Date.now()))
    return () => {
      clearTimeout(timer)
      void workspace.discard(plan).catch(() => {})
    }
  }, [plan, workspace])
  const bucket = mode === 'revert' ? available : returned
  const reason = (f: TurnFile) => workspace.turnBlocker(f.path) || f.reason || ''
  const eligible = (f: TurnFile) => (f.state === 'ready' || f.state === 'returned') && !reason(f)
  const candidates = bucket.filter((f) => selection.has(f.path))
  const picked = candidates.length
  const invalid = candidates.some((f) => !eligible(f))
  const bytes = candidates.reduce((n, f) => n + f.bytes, 0)
  const word = filter.trim().toLowerCase()
  const matching = plan
    ? candidates
    : word
      ? bucket.filter((f) => f.path.toLowerCase().includes(word))
      : bucket
  const rows = matching.slice(0, limit)
  const checked = matching.filter(eligible)
  const allChecked = checked.length > 0 && checked.every((f) => selection.has(f.path))
  const current = rows.find((f) => f.path === focused) ?? rows[0]
  const file = plan?.files.find((f) => f.path === current?.path)
  const canSee = valid() && state.project?.lease === lease
  const blocked =
    pending || !canSee || inUse || invalid || !picked || bytes > BATCH_BYTES || picked > MAX_EDITS
  const creates = candidates.filter((f) => f.created).length
  const op = label(mode)
  function validNow() {
    if (!active.current || !valid()) throw Error(stale)
    workspace.assertCurrent(lease)
  }
  function toggle(row: TurnFile) {
    if (!eligible(row) || plan || pending) return
    focus(row.path)
    alert('')
    const next = new Set(selection)
    if (next.has(row.path)) next.delete(row.path)
    else if (picked >= MAX_EDITS || bytes + row.bytes > BATCH_BYTES) {
      alert(budget)
      return
    } else next.add(row.path)
    choose(next)
  }
  function selectMatches() {
    const next = new Set(selection)
    let size = bytes
    for (const row of checked) {
      if (allChecked) next.delete(row.path)
      else if (!next.has(row.path) && next.size < MAX_EDITS && size + row.bytes <= BATCH_BYTES) {
        next.add(row.path)
        size += row.bytes
      }
    }
    choose(next)
    alert(!allChecked && checked.some((r) => !next.has(r.path)) ? '已选择本批可容纳的文件。' + budget : '')
  }
  function reset(next: TurnMode) {
    selectMode(next)
    choose(new Set())
    focus('')
    search('')
    more(batchSize)
    alert('')
    list.current?.scrollTo(0, 0)
  }
  function back() {
    preview(undefined)
    confirm(false)
    expire(false)
    alert('')
  }
  async function prepare() {
    if (executing.current || blocked || plan) return
    executing.current = true
    alert('')
    wait(true)
    let next: TurnPlan | undefined
    try {
      validNow()
      next = await workspace.turnPreview(
        { query, mode, paths: candidates.map((f) => f.path), records: data.records.map((c) => c.id) },
        lease,
      )
      validNow()
      confirm(false)
      expire(false)
      preview(next)
      search('')
      more(batchSize)
      focus(next.files[0].path)
      list.current?.scrollTo(0, 0)
    } catch (e) {
      if (next) void workspace.discard(next).catch(() => {})
      if (active.current) reload({ message: problem(e), failure: true, prefer: mode })
    } finally {
      executing.current = false
      if (active.current) wait(false)
    }
  }
  async function apply() {
    if (!plan || executing.current || blocked || !confirmation || expired) return
    executing.current = true
    alert('')
    wait(true)
    try {
      validNow()
      const outcome = await workspace.turnCommit(plan)
      validNow()
      const count = outcome.files.length + outcome.removed.length
      const addition = outcome.removed.length
        ? '，其中 ' + outcome.removed.length + ' 个新建文件可在「已退回」中放回'
        : ''
      reload({
        message: '已' + op + ' ' + count + ' 个文件' + addition + '。',
        prefer: mode === 'recover' && returned.length > count ? 'recover' : 'revert',
      })
    } catch (e) {
      if (active.current)
        reload({ message: problem(e) + ' 请检查最新状态后再选择文件。', failure: true, prefer: mode })
    } finally {
      executing.current = false
      if (active.current) wait(false)
    }
  }
  function finish() {
    if (!executing.current) close()
  }
  if (!canSee)
    return (
      <Modal title="本轮项目变更" close={finish} small>
        <p className="lyc-turn-alert" role="alert">
          {stale}
        </p>
      </Modal>
    )
  const reminder = expired
    ? '预览已过期，返回后可以重新预览。'
    : invalid
      ? '所选文件有草稿或版本变化，请刷新后重新选择。'
      : !pending && inUse
        ? '项目还有运行中或待确认的任务，完成后才能退回。'
        : message
  const note = plan
    ? mode === 'revert'
      ? creates
        ? '将从项目收回 ' + creates + ' 个新建文件。副本随本机最近至多 32 批记录保留，重要文件请先另存。'
        : '将恢复到本轮第一次写入前的版本。'
      : '将恢复本轮最后写入的版本。原路径被占用或内容已变化时不会覆盖。'
    : data.incomplete
      ? '部分早期记录已移出保留范围，只能查看已有差异。'
      : '勾选后预览这轮的项目文件改动，包含直接写入的文件。命令、Git 操作与另存文件不随之退回。'
  const action = plan ? '确认' + op : '预览' + op
  return (
    <Modal
      wide
      extra="lyc-turn-modal"
      title={plan ? '核对' + op + '内容' : '本轮项目变更'}
      hint={
        title +
        ' · ' +
        (plan
          ? picked + ' 个文件 · ' + format(bytes) + ' · 预览两分钟内有效'
          : all.length + ' 个文件 · ' + data.records.length + ' 批写入')
      }
      close={finish}
      foot={
        <>
          {pending && <Spinner />}
          {plan ? (
            <label className="lyc-turn-confirm">
              <input
                type="checkbox"
                checked={confirmation}
                disabled={blocked || expired}
                onChange={(e) => confirm(e.target.checked)}
              />
              已核对所选内容
            </label>
          ) : (
            <span className="lyc-turn-total">
              {picked ? '已选 ' + picked + ' 项 · ' + format(bytes) : '尚未选择'}
            </span>
          )}
          <button type="button" className="btn" disabled={pending} onClick={plan ? back : finish}>
            {plan ? '返回' : '关闭'}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={blocked || (!!plan && (!confirmation || expired))}
            onClick={() => void (plan ? apply() : prepare())}
          >
            {plan ? <Check size={15} /> : <ListChecks size={15} />}
            {action}
            {picked ? ' ' + picked : ''}
          </button>
        </>
      }
    >
      {!plan && (
        <div className="lyc-turn-toolbar">
          <div role="group" aria-label="选择变更范围">
            {(['revert', 'recover'] as const).map((item) => (
              <button
                type="button"
                key={item}
                disabled={pending}
                aria-pressed={mode === item}
                onClick={() => {
                  if (item !== mode) reset(item)
                }}
              >
                {item === 'revert' ? '未退回 ' + available.length : '已退回 ' + returned.length}
              </button>
            ))}
          </div>
          <IconButton
            label="刷新本轮记录"
            icon={RefreshCw}
            disabled={pending}
            size={16}
            onClick={() => reload({ message: '已重新核对当前项目。', prefer: mode })}
          />
        </div>
      )}
      {reminder ? (
        <p role="alert" className="lyc-turn-alert">
          {reminder}
        </p>
      ) : !plan && notice ? (
        <p
          role={notice.failure ? 'alert' : 'status'}
          className={notice.failure ? 'lyc-turn-alert' : 'lyc-turn-done'}
        >
          {notice.message}
        </p>
      ) : null}
      <p className="lyc-turn-note">{note}</p>
      {!bucket.length ? (
        <div className="lyc-turn-empty">
          <Undo2 size={21} />
          <p>
            {mode === 'recover' ? '还没有退回的文件。退回后，可在这里重新放回。' : '本轮文件都已退回。'}
          </p>
          <button
            type="button"
            className="text-btn"
            onClick={() => reset(mode === 'recover' ? 'revert' : 'recover')}
          >
            {mode === 'recover' ? '查看本轮写入' : '查看已退回的文件'}
          </button>
        </div>
      ) : (
        <div className="lyc-turn-layout">
          <aside className="lyc-turn-files">
            {!plan && bucket.length > 5 && (
              <label className="search-box">
                <Search size={15} />
                <input
                  type="search"
                  placeholder="查找文件"
                  aria-label="查找本轮文件"
                  value={filter}
                  onChange={(e) => {
                    search(e.target.value)
                    focus('')
                    more(batchSize)
                    list.current?.scrollTo(0, 0)
                  }}
                />
              </label>
            )}
            {!plan && (
              <div className="lyc-turn-bulk">
                <button
                  type="button"
                  className="text-btn"
                  disabled={pending || !checked.length || inUse}
                  onClick={selectMatches}
                >
                  {allChecked ? '取消全选' : word ? '选择匹配项' : '选择可' + op + '项'}
                </button>
                {picked ? (
                  <button
                    type="button"
                    className="text-btn"
                    disabled={pending}
                    onClick={() => {
                      choose(new Set())
                      alert('')
                    }}
                  >
                    清空选择
                  </button>
                ) : (
                  <small>{checked.length} 项可选</small>
                )}
              </div>
            )}
            <div
              className="lyc-turn-list"
              role="group"
              ref={list}
              aria-label={plan ? '待确认文件' : '项目文件列表'}
            >
              {rows.map((row) => {
                const issue = reason(row)
                const Icon = row.created
                  ? plan && mode === 'revert'
                    ? FileMinus2
                    : FilePlus2
                  : FilePenLine
                return (
                  <div key={row.path} data-selected={row === current} data-blocked={!!issue}>
                    {!plan && (
                      <label title={issue || row.path}>
                        <input
                          type="checkbox"
                          checked={selection.has(row.path)}
                          aria-label={'选择' + op + ' ' + row.path}
                          disabled={!eligible(row) || pending || inUse || !canSee}
                          onChange={() => toggle(row)}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      title={row.path + (issue ? ' · ' + issue : '')}
                      aria-pressed={row === current}
                      onClick={() => focus(row.path)}
                    >
                      <span>
                        <b dir="ltr">{pathLabel(row.path)}</b>
                        <small>
                          <Icon size={13} />
                          {itemName(row, mode, !!plan)}
                          {issue ? (
                            <em>{workspace.turnBlocker(row.path) ? '有草稿' : '需核对'}</em>
                          ) : row.points.length > 1 ? (
                            ' · ' + row.points.length + ' 次'
                          ) : (
                            ''
                          )}
                        </small>
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )
              })}
              {matching.length > limit && (
                <button type="button" className="text-btn" onClick={() => more(limit + batchSize)}>
                  显示更多文件
                </button>
              )}
              {!rows.length && <p className="lyc-turn-absent">没有匹配的文件。</p>}
            </div>
          </aside>
          {current && (
            <TurnDetail
              key={current.path + (plan?.id ?? '')}
              review={props}
              entry={current}
              reason={reason(current)}
              busy={pending || inUse}
              plan={file && plan ? { mode: plan.mode, file } : undefined}
              timeline={() => openTimeline({ path: current.path, checkpoint: current.points.at(-1) })}
            />
          )}
        </div>
      )}
      {timeline && (
        <FileTimeline
          workspace={workspace}
          state={state}
          request={timeline}
          close={() => openTimeline(undefined)}
          staged={() => {
            close()
            if (ui().page !== 'code') go('code')
          }}
        />
      )}
    </Modal>
  )
}
