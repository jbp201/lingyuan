import { useEffect, useMemo, useState, type RefObject } from 'react'
import {
  ArrowLeft,
  Check,
  ClipboardCheck,
  Columns2,
  Copy,
  Download,
  Files,
  FileText,
  FolderPlus,
  Library,
  Settings2,
  Undo2,
  X,
} from 'lucide-react'
import { Button, Dialog, useStudio } from '../../shared'
import { useTask } from '../../reading/useTask'
import type { ReadingSeed } from '../../reading/contract'
import { create, useSession, type Session } from './archive'
import { isPrimary, roundNames, titleOf, type Project, type Round } from './model'
import { clusters } from './duplicates'
import { statuses } from './counts'
import { backup } from './exchange'
import { canExpand } from './material'
import { Criteria, Notice, Progress } from './pieces'
import { Setup, type Input } from './Setup'
import { DuplicateDesk } from './DuplicateDesk'
import { ReviewQueue } from './ReviewQueue'
import { Peer } from './Peer'
import { Results, type Destination } from './Results'

type Tab = 'duplicates' | 'title' | 'full' | 'peer' | 'results'
type Exit = { kind: 'home' | 'close' } | Destination
type Panel = 'details' | 'source' | 'rules' | 'backup'
interface Props {
  input: Input
  session: Session
  close: () => void
  home: () => void
  read: (seed: ReadingSeed) => void
  back: RefObject<() => void>
  start: (session: Session) => void
}
export function Workspace({ input, session, back, close, home, read, start }: Props) {
  const state = useSession(session),
    p = state.project,
    base = p.pool
  const { scope, save, open } = useStudio()
  const task = useTask()
  const activeTask = base.task
  const title = useMemo(() => statuses(p, 'title'), [p])
  const full = useMemo(() => statuses(p, 'full'), [p])
  const suspects = useMemo(() => (isPrimary(p) ? clusters(p).filter((c) => !c.kept).length : 0), [p])
  const conflicts = title.conflicts.length + full.conflicts.length
  const [tab, go] = useState<Tab>(
    () =>
      activeTask?.round ??
      (suspects
        ? 'duplicates'
        : title.pending.length
          ? 'title'
          : conflicts
            ? 'peer'
            : full.pending.length
              ? 'full'
              : title.hold.length
                ? 'title'
                : full.hold.length
                  ? 'full'
                  : 'results'),
  )
  const [target, choose] = useState<string>()
  const [epoch, refresh] = useState(0)
  const [round, set] = useState<Round>(activeTask?.round ?? (full.conflicts.length ? 'full' : 'title'))
  const [panel, show] = useState<Panel>()
  const [next, guard] = useState<Exit>()
  const [message, report] = useState('')
  const [positions, includePositions] = useState(false)
  const primary = isPrimary(p)
  function nav(view: Tab, code?: string, stage?: Round) {
    go(view)
    choose(code)
    if (stage) set(stage)
  }
  function dismiss() {
    if (!task.busy) {
      show(undefined)
      guard(undefined)
      task.fail('')
    }
  }
  function route(value: Exit) {
    if (value.kind === 'home') home()
    else if (value.kind === 'close') close()
    else if (value.kind === 'reading')
      read({ kind: 'research', id: value.id, keys: value.keys, style: p.pool.style })
    else if (value.kind === 'library') {
      close()
      open(value.id)
    }
  }
  function leave(value: Exit, force = false) {
    if (task.busy) return
    if (!force && (session.drafts.size || state.failure)) {
      guard(value)
      return
    }
    if (force && state.failure) {
      session.abandon()
      route(value)
      return
    }
    void task.run('保存本机记录', async (signal) => {
      await session.flush()
      if (!signal.aborted) route(value)
    })
  }
  back.current = () => leave({ kind: 'home' })
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => report(''), 5000)
    return () => clearTimeout(timer)
  }, [message])
  function saveCopy() {
    void task.run('保存独立副本', async (signal) => {
      const copy = await session.saveCopy()
      if (signal.aborted) return
      session.abandon()
      for (const [id, draft] of session.drafts) copy.drafts.set(id, draft)
      start(copy)
    })
  }
  function exportArchive() {
    void task.run('导出项目备份', async (signal) => {
      const content = backup(p, positions)
      signal.throwIfAborted()
      await save(titleOf(p) + ' · 筛选备份', 'json', content)
      if (!signal.aborted) {
        show(undefined)
        report('已交给系统保存。请妥善保管未加密的项目备份。')
      }
    })
  }
  async function setup(project: Project, skipped: number, signal: AbortSignal) {
    if (project.id !== p.id) {
      await session.flush()
      signal.throwIfAborted()
      const fresh = await create(scope, project)
      if (!signal.aborted) start(fresh)
    } else {
      session.edit(project, '补充题录')
      show(undefined)
      nav(clusters(project).some((c) => !c.kept) ? 'duplicates' : 'title')
      report(
        `已增加 ${project.pool.records.length - p.pool.records.length} 条题录。${skipped ? '同一库已有 ' + skipped + ' 条，已跳过。' : ''}`,
      )
    }
  }
  const tags = {
    duplicates: [Files, '查重', suspects + ' 组候选'],
    title: [FileText, '初筛', title.pending.length + ' 条未判'],
    full: [Columns2, '全文', full.pending.length + ' 条待查'],
    peer: [
      ClipboardCheck,
      activeTask ? '交回结果' : '复核',
      activeTask
        ? '独立任务'
        : conflicts
          ? conflicts + ' 条分歧'
          : Object.keys(p.work.checks).length
            ? '已比对'
            : '独立任务',
    ],
    results: [Library, '汇总', full.pass.length + ' 份纳入'],
  } as const
  const tabs: Tab[] = activeTask
    ? [activeTask.round, 'peer']
    : ['duplicates', 'title', 'full', 'peer', 'results']
  const hasError = !!state.failure
  return (
    <>
      <header className="lysc-top">
        <Button
          label="返回筛选项目"
          icon={ArrowLeft}
          disabled={task.busy}
          onClick={() => leave({ kind: 'home' })}
        />
        <div className="lysc-name">
          <strong>{titleOf(p)}</strong>
          <small>
            {hasError ? '本机保存失败' : state.dirty ? '正在保存…' : '已存本机'} ·{' '}
            {base.demo ? '教学演练 · ' : ''}
            {base.records.length.toLocaleString()} 条
          </small>
        </div>
        <Button
          icon={Undo2}
          label={state.undo ? '撤销' + state.undo.label : '撤销上次操作'}
          disabled={!state.undo || task.busy}
          onClick={() => {
            const review = session.undo()
            if (review) {
              nav(review.round, review.code)
              refresh((n) => n + 1)
            }
            report('已撤销上一次操作。')
          }}
        />
        <Button icon={Settings2} label="标准与来源" disabled={task.busy} onClick={() => show('details')}>
          <span>标准与来源</span>
        </Button>
        <Button
          icon={Download}
          label="导出项目备份"
          onClick={() => {
            includePositions(false)
            show('backup')
          }}
          disabled={task.busy}
        >
          <span>备份</span>
        </Button>
        <Button
          icon={X}
          label="关闭文献筛选"
          onClick={() => leave({ kind: 'close' })}
          disabled={task.busy}
        />
      </header>
      <nav className="lysc-tabs" aria-label="筛选环节">
        {tabs.map((id) => {
          const [Icon, label, desc] = tags[id]
          return (
            <button key={id} aria-pressed={tab === id} aria-label={label} onClick={() => nav(id)}>
              <Icon size={17} />
              <span>
                <strong>{label}</strong>
                <small>{desc}</small>
              </span>
            </button>
          )
        })}
      </nav>
      {!panel && !next && <Progress task={task} />}
      {hasError ? (
        <div className="lysc-error-row" role="alert">
          <span className="lyx-flex">{state.failure}</span>
          <Button tone="outline" onClick={() => session.background()}>
            重试
          </Button>
          <Button tone="outline" onClick={saveCopy}>
            另存副本
          </Button>
        </div>
      ) : message ? (
        <div className="lysc-message" role="status">
          <Check size={15} />
          {message}
        </div>
      ) : null}
      <div className="lysc-desk" inert={task.busy}>
        {tab === 'duplicates' && <DuplicateDesk p={p} session={session} next={() => nav('title')} />}
        {(tab === 'title' || tab === 'full') && (
          <ReviewQueue
            key={tab + (target ?? '') + epoch}
            p={p}
            round={tab}
            session={session}
            target={target}
            compare={(code) => nav('peer', code, tab)}
            finish={() => nav(activeTask ? 'peer' : tab === 'title' ? 'full' : 'results')}
          />
        )}
        {tab === 'peer' && <Peer p={p} session={session} initial={round} target={target} read={nav} />}
        {tab === 'results' && <Results p={p} session={session} read={nav} leave={leave} />}
      </div>
      {panel === 'details' && (
        <Dialog
          title="标准与来源"
          wide
          onClose={dismiss}
          footer={
            <>
              <Button onClick={dismiss}>关闭</Button>
              {primary && (
                <Button
                  tone="outline"
                  icon={Copy}
                  disabled={!!session.drafts.size}
                  onClick={() => show('rules')}
                >
                  依新标准另建
                </Button>
              )}
              {canExpand(p) && (
                <Button tone="primary" icon={FolderPlus} onClick={() => show('source')}>
                  补充题录
                </Button>
              )}
            </>
          }
        >
          <div className="lysc-stack">
            <strong>{base.name}</strong>
            {activeTask && (
              <Notice>
                独立复核任务只包含{roundNames[activeTask.round]}
                。请按照收到的标准判断，完成后点「交回结果」。
              </Notice>
            )}
            {base.demo && <Notice>模拟记录用于学习操作，不能当作研究证据。</Notice>}
            <Criteria rules={base.protocol} open />
            <strong>来源批次</strong>
            {base.batches.map((b) => (
              <section className="lysc-batch" key={b.id}>
                <b>
                  {b.id} · {b.label}　{base.records.filter((r) => r.batch === b.id).length} 条
                </b>
                <small>{b.date ? '检索于 ' + b.date : '未记录检索日期'}</small>
                {b.raw && (
                  <small>
                    {b.raw.kind} 原文件共 {b.raw.total} 项 · 题录 {b.raw.total - b.raw.skipped} 条 ·
                    略过非书目 {b.raw.skipped} 项
                  </small>
                )}
                {b.strategy && <p>{b.strategy}</p>}
              </section>
            ))}
            <small>
              录入数量从选入本轮的题录开始。文献库在入库时可能已合并部分重复记录。题摘通过后一条题录按一份全文报告跟进。
            </small>
            {primary && !canExpand(p) && !base.demo && (
              <small>载入复核结果后，来源与标准固定。可按新标准另建独立项目。</small>
            )}
            {session.drafts.size > 0 && <small>仍有未确认卡片，请先确认或放弃编辑，再切换新项目。</small>}
          </div>
        </Dialog>
      )}
      {(panel === 'source' || panel === 'rules') && (
        <Setup
          input={input}
          current={p}
          mode={panel === 'source' ? 'sources' : 'rules'}
          close={dismiss}
          finish={setup}
        />
      )}
      {panel === 'backup' && (
        <Dialog
          title="导出项目备份"
          onClose={dismiss}
          footer={
            <>
              <Button onClick={dismiss} disabled={task.busy}>
                取消
              </Button>
              <Button tone="primary" icon={Download} disabled={task.busy} onClick={exportArchive}>
                导出明文 JSON
              </Button>
            </>
          }
        >
          <div className="lysc-stack">
            <Notice>
              用于换设备继续工作。包含题录、摘要、标准、来源、检索说明、已确认的判断、主要理由、说明、复核结果和商定依据。请只交给可信接收者。
            </Notice>
            <p>不包含 PDF、文件名、本机路径或未确认的卡片草稿。</p>
            {Object.values(p.work.rows).some((r) => r.pdf) && (
              <>
                <label className="lyx-check">
                  <input
                    type="checkbox"
                    checked={positions}
                    onChange={(e) => includePositions(e.target.checked)}
                  />
                  附原件定位信息
                </label>
                <small>
                  包含文件指纹、页码，以及标记过的文字范围和页面指纹。接收者可据此匹配同一份文件。只在需要换设备找回位置时勾选。
                </small>
              </>
            )}
            {primary && <small>让另一人独立复核时，请改用「复核 → 导出空白复核任务」。</small>}
            <Progress task={task} />
          </div>
        </Dialog>
      )}
      {next && (
        <Dialog
          title={hasError ? '本机保存未成功' : '还有未确认的卡片'}
          onClose={dismiss}
          footer={
            <>
              <Button onClick={dismiss} disabled={task.busy}>
                继续编辑
              </Button>
              {hasError && (
                <Button
                  icon={Download}
                  onClick={() => {
                    guard(undefined)
                    includePositions(false)
                    show('backup')
                  }}
                >
                  导出备份
                </Button>
              )}
              <Button tone="danger" disabled={task.busy} onClick={() => leave(next, true)}>
                {hasError ? '放弃未保存内容' : '放弃草稿并继续'}
              </Button>
            </>
          }
        >
          <p>
            {hasError
              ? state.failure
              : `有 ${session.drafts.size} 张判断卡尚未确认。离开会丢弃这些草稿，已确认的判断会保留。`}
          </p>
          <Progress task={task} />
        </Dialog>
      )}
    </>
  )
}
