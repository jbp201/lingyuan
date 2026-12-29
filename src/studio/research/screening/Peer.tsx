import { useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, Download, Files, Upload } from 'lucide-react'
import { Button, Dialog, Tabs, useStudio } from '../../shared'
import { useTask } from '../../reading/useTask'
import { errorText } from '../../model'
import type { Session } from './archive'
import { assignment, compare, reply, taskProblem } from './exchange'
import {
  accepted,
  decision,
  dropReview,
  heading,
  limits,
  messageOf,
  methods,
  resolve,
  roundNames,
  type Comparison,
  type Project,
  type RecordItem,
  type Resolution,
  type Round,
  type Vote,
} from './model'
import { statuses } from './counts'
import { Citation, Criteria, Field, Notice, Progress, searchable } from './pieces'
import { VoteForm, fromVote } from './VoteForm'

interface Props {
  p: Project
  session: Session
  initial: Round
  target?: string
  read: (round: Round, code?: string) => void
}
function Answer({ title, vote }: { title: string; vote: Vote }) {
  return (
    <section className="lysc-batch">
      <small>
        {title} · {new Date(vote.at).toLocaleDateString()}
      </small>
      <strong>{messageOf(vote)}</strong>
      {vote.note && <p>{vote.note}</p>}
    </section>
  )
}
function Discussion({
  p,
  session,
  round,
  item,
  read,
}: { round: Round; item: RecordItem } & Pick<Props, 'p' | 'session' | 'read'>) {
  const pair = p.work.checks[round]!,
    code = item.code
  const result = accepted(p, code, round)
  const fixed = round === 'title' && !!p.work.checks.full
  const [basis, explain] = useState(result.final?.basis ?? '')
  const [method, mode] = useState<Resolution['method'] | ''>('')
  const [draft, write] = useState(() => fromVote(result.final))
  const [error, fail] = useState('')
  function agree() {
    if (!method || fixed) return
    try {
      const vote =
        method === 'own'
          ? result.own!
          : method === 'other'
            ? result.other!
            : draft.choice
              ? decision(draft.choice, draft.reason)
              : undefined
      if (!vote) throw new Error('请选择商定的判断。')
      session.edit(
        resolve(p, round, code, { ...vote, at: Date.now(), basis, method }),
        '商定结论 · ' + code,
      )
      fail('')
      mode('')
    } catch (e) {
      fail(errorText(e))
    }
  }
  return (
    <div className="lysc-stack">
      <Citation row={item} p={p} />
      <Button icon={ArrowRight} onClick={() => read(round, code)}>
        回到本条核对原文
      </Button>
      <div className="lysc-split">
        <Answer title="主筛" vote={result.own!} />
        <Answer title={pair.reviewer} vote={result.other!} />
      </div>
      {result.final && (
        <div className="lysc-batch">
          <strong>
            {methods[result.final.method]} · {messageOf(result.final)}
          </strong>
          <p>{result.final.basis}</p>
          <small>{new Date(result.final.at).toLocaleString()}</small>
          {!fixed && (
            <Button
              tone="outline"
              onClick={() => session.edit(resolve(p, round, code), '撤回商定 · ' + code)}
            >
              撤回商定结论
            </Button>
          )}
        </div>
      )}
      {fixed ? (
        <Notice>已载入全文复核，初筛范围固定。如需调整，请先保留备份再撤回全文复核。</Notice>
      ) : (
        <>
          <strong>{result.differs ? '记录分歧的处理结果' : '原判断一致，如需复议可记录新结论'}</strong>
          <div className="lysc-line">
            {(['own', 'other', 'discuss'] as const).map((type) => (
              <Button
                key={type}
                aria-pressed={method === type}
                onClick={() => {
                  mode(type)
                  fail('')
                }}
              >
                {methods[type]}
              </Button>
            ))}
          </div>
          {method === 'discuss' && (
            <VoteForm value={draft} change={write} rules={p.pool.protocol} round={round} comment={false} />
          )}
          {method && (
            <>
              <Field
                label="商定依据"
                rows={3}
                max={limits.note}
                help="记录复议依据、原文位置或第三方复核意见"
                value={basis}
                change={explain}
              />
              {error && (
                <p role="alert" className="lysc-alert">
                  {error}
                </p>
              )}
              <Button tone="primary" icon={Check} disabled={!basis.trim()} onClick={agree}>
                确认商定结论
              </Button>
              <small>
                独立判断会保留，计数按商定结论更新。{round === 'full' ? '需要时请回到本条补研究标识。' : ''}
              </small>
            </>
          )}
        </>
      )}
    </div>
  )
}
function differences(p: Project, round: Round, check: Comparison) {
  const preview = { ...p, work: { ...p.work, checks: { ...p.work.checks, [round]: check } } }
  return statuses(preview, round).different.length
}
type Show = 'all' | 'conflicts' | 'same' | 'different' | 'discussed'
function Paired({
  p,
  session,
  round,
  read,
  target,
}: { round: Round } & Pick<Props, 'p' | 'session' | 'read' | 'target'>) {
  const pair = p.work.checks[round]!
  const count = useMemo(() => statuses(p, round), [p, round])
  const [active, pick] = useState(target ?? '')
  const [filter, view] = useState<Show>(target ? 'all' : count.conflicts.length ? 'conflicts' : 'all')
  const [query, search] = useState('')
  const [dropping, ask] = useState(false)
  const items = filter === 'all' ? count.items : count[filter]
  const visible = items.filter((r) => !query.trim() || searchable(r).includes(query.trim().toLowerCase()))
  const index = Math.max(
    0,
    visible.findIndex((r) => r.code === active),
  )
  const item = visible[index]
  const first = Math.floor(index / 80) * 80
  const ratio = count.items.length ? Math.round((count.same.length / count.items.length) * 1000) / 10 : 0
  return (
    <>
      <div className="lysc-between">
        <strong>
          {pair.reviewer} · {count.items.length} 条
        </strong>
        <Button disabled={round === 'title' && !!p.work.checks.full} onClick={() => ask(true)}>
          撤回本轮复核
        </Button>
      </div>
      <div className="lysc-numbers">
        <div>
          <strong>{ratio}%</strong>原始判断一致
        </div>
        <div>
          <strong>{count.different.length}</strong>原始分歧
        </div>
        <div>
          <strong>{count.conflicts.length}</strong>待商定
        </div>
      </div>
      <small>
        对比双方的选择和主要理由。仅说明不同不算分歧。未决分歧单独计数，不进入后续筛选或纳入库。
      </small>
      <div className="lysc-line">
        <select
          aria-label="复核状态"
          value={filter}
          onChange={(e) => {
            view(e.target.value as Show)
            pick('')
          }}
        >
          <option value="conflicts">待商定 · {count.conflicts.length}</option>
          <option value="different">原始分歧 · {count.different.length}</option>
          <option value="same">原判一致 · {count.same.length}</option>
          <option value="discussed">已商定 · {count.discussed.length}</option>
          <option value="all">全部 · {count.items.length}</option>
        </select>
        <input
          type="search"
          className="lyx-flex"
          aria-label="查找复核条目"
          value={query}
          placeholder="编号或题名"
          onChange={(e) => {
            search(e.target.value)
            pick('')
          }}
        />
      </div>
      {item ? (
        <>
          <div className="lysc-line">
            <Button disabled={!index} onClick={() => pick(visible[index - 1].code)}>
              上一条
            </Button>
            <select
              className="lyx-flex"
              aria-label="复核条目"
              value={item.code}
              onChange={(e) => pick(e.target.value)}
            >
              {visible.slice(first, first + 80).map((r, i) => (
                <option value={r.code} key={r.code}>
                  {first + i + 1}/{visible.length} · {r.code} · {heading(r).slice(0, 60)}
                </option>
              ))}
            </select>
            <Button disabled={index === visible.length - 1} onClick={() => pick(visible[index + 1].code)}>
              下一条
            </Button>
          </div>
          <Discussion key={item.code} p={p} session={session} item={item} round={round} read={read} />
        </>
      ) : (
        <div className="lysc-empty">
          <Check size={26} />
          <h3>{filter === 'conflicts' && !count.conflicts.length ? '本轮没有未决分歧' : '没有匹配记录'}</h3>
          <Button
            onClick={() => {
              view('all')
              search('')
            }}
          >
            查看全部
          </Button>
        </div>
      )}
      {dropping && (
        <Dialog
          title="撤回本轮复核"
          onClose={() => ask(false)}
          footer={
            <>
              <Button onClick={() => ask(false)}>取消</Button>
              <Button
                tone="danger"
                onClick={() => session.edit(dropReview(p, round), '撤回复核 · ' + roundNames[round])}
              >
                确认撤回
              </Button>
            </>
          }
        >
          <p>此操作会移除本轮复核者的回执和商定依据，恢复按你的原始判断计数。请先在项目中导出备份。</p>
        </Dialog>
      )}
    </>
  )
}
export function Peer({ p, session, initial, target, read }: Props) {
  const { save } = useStudio()
  const task = useTask()
  const assigned = p.pool.task
  const [round, stage] = useState<Round>(assigned?.round ?? initial)
  const [alias, name] = useState('')
  const [notes, share] = useState(false)
  const [agreed, agree] = useState(false)
  const [pending, preview] = useState<{ project: Project; round: Round; value: Comparison }>()
  const incoming = pending?.project === p && pending.round === round ? pending.value : undefined
  const [message, status] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const current = p.work.checks[round]
  const stats = useMemo(() => statuses(p, round), [p, round])
  const drafts = useMemo(() => {
    const affected = stats.items.map((r) => round + '/' + r.code)
    if (round === 'full' && !assigned)
      affected.push(...statuses(p, 'title').items.map((r) => 'title/' + r.code))
    return affected.filter((key) => session.drafts.has(key))
  }, [stats, p, assigned, session, round])
  const problem = useMemo(
    () => (assigned || current ? '' : taskProblem(p, round)),
    [p, round, assigned, current],
  )
  const title = roundNames[round]
  function send() {
    void task.run('整理本机文件', async (signal) => {
      const content = assigned ? reply(p, alias, notes) : await assignment(p, round)
      signal.throwIfAborted()
      if (p !== session.read().project) throw new Error('项目已变化，请核对后重新导出。')
      await save(p.pool.name + ' · ' + title + (assigned ? '复核结果' : '空白复核任务'), 'json', content)
      if (!signal.aborted)
        status(
          assigned
            ? '结果已交给系统保存。请自行转交主筛者。'
            : '任务已交给系统保存。请自行交给另一人独立判断。',
        )
    })
  }
  const load = (input: File) =>
    void task.run('核对项目、轮次、标准和题录范围', async (signal) => {
      const check = await compare(input, p, round)
      signal.throwIfAborted()
      if (p !== session.read().project) throw new Error('项目已变化，请核对后重新载入。')
      preview({ project: p, round, value: check })
    })
  return (
    <div className="lysc-content">
      <div className="lysc-stack lysc-max">
        {assigned ? (
          <strong>{title} · 返回独立复核结果</strong>
        ) : (
          <Tabs<Round>
            label="复核轮次"
            value={round}
            onChange={(r) => {
              if (task.busy) return
              stage(r)
              preview(undefined)
              agree(false)
              status('')
              task.fail('')
            }}
            options={[
              ['title', '题摘复核'],
              ['full', '全文复核'],
            ]}
          />
        )}
        {current ? (
          <Paired
            key={round}
            p={p}
            session={session}
            round={round}
            read={read}
            target={initial === round ? target : undefined}
          />
        ) : (
          <>
            <section className="lysc-batch">
              <div className="lysc-between">
                <strong>
                  {title} · {stats.items.length} 条
                </strong>
                <Button tone="soft" onClick={() => read(round)}>
                  回到判断
                </Button>
              </div>
              <small>
                已判断 {stats.items.length - stats.pending.length} 条，其中 {stats.hold.length}{' '}
                条待核实。仅统计已确认的判断。
              </small>
              <Criteria rules={p.pool.protocol} />
              {!!drafts.length && (
                <p className="lysc-warn">
                  本轮还有 {drafts.length} 张未确认的卡片。请先确认或放弃编辑，再交回或载入结果。
                </p>
              )}
            </section>
            {assigned ? (
              <>
                <Notice>
                  这是独立复核任务。所有条目都要明确记录一个判断，无法确定时可标记待核实。未完成时可从顶部「备份」继续迁移。
                </Notice>
                <Field
                  label="复核者代号"
                  value={alias}
                  max={limits.reviewer}
                  change={name}
                  help="由双方约定，可用代号代替姓名"
                />
                <label className="lyx-check">
                  <input
                    type="checkbox"
                    checked={notes}
                    onChange={(e) => {
                      share(e.target.checked)
                      agree(false)
                    }}
                  />
                  另附判断说明
                </label>
                <label className="lyx-check">
                  <input type="checkbox" checked={agreed} onChange={(e) => agree(e.target.checked)} />
                  明文回执包含代号、编号、判断、主要理由、时间{notes ? '和说明' : ''}。我已核对内容。
                </label>
                <Button
                  tone="primary"
                  icon={Download}
                  disabled={
                    task.busy || !!stats.pending.length || !!drafts.length || !agreed || !alias.trim()
                  }
                  onClick={send}
                >
                  导出复核结果
                </Button>
              </>
            ) : (
              <>
                <section className="lysc-batch">
                  <strong>1　给另一人一份空白任务</strong>
                  <p>
                    仅分发本轮独立记录。对方在灵元任一文献库打开「文献筛选」，导入任务后自行判断。全文复核只含已通过初筛的题录。
                  </p>
                  {problem && <p className="lysc-warn">{problem}</p>}
                  <label className="lyx-check">
                    <input type="checkbox" checked={agreed} onChange={(e) => agree(e.target.checked)} />
                    明文任务包含项目名、筛选标准、题录和摘要。已确认可共享，不含既有判断、私人笔记和 PDF。
                  </label>
                  <Button
                    tone="outline"
                    icon={Files}
                    onClick={send}
                    disabled={task.busy || !!problem || !agreed}
                  >
                    导出空白复核任务
                  </Button>
                </section>
                <section className="lysc-batch">
                  <strong>2　双方分别判断完，核对差异</strong>
                  <p>
                    接收复核者返回的同轮结果。导入前先核对范围和差异数量。确认后保留双方原始判断，分歧由你们协商处理。
                  </p>
                  {!!stats.pending.length && (
                    <small>你还有 {stats.pending.length} 条尚未判断，请先完成本轮。</small>
                  )}
                  <input
                    type="file"
                    hidden
                    ref={file}
                    aria-label="选择独立复核结果"
                    accept=".json,application/json"
                    onChange={(e) => {
                      const selected = e.target.files?.[0]
                      e.target.value = ''
                      if (selected) load(selected)
                    }}
                  />
                  <Button
                    tone="primary"
                    icon={Upload}
                    disabled={task.busy || !!problem || !!stats.pending.length || !!drafts.length}
                    onClick={() => file.current?.click()}
                  >
                    导入复核结果
                  </Button>
                </section>
              </>
            )}
            <small>
              文件由你自行保管和转交。范围核对用于防止错配，无法认证身份或证明双方确实独立判断。
            </small>
            <Progress task={task} />
            {message && <Notice>{message}</Notice>}
          </>
        )}
      </div>
      {incoming && (
        <Dialog
          title="核对返回的复核结果"
          onClose={() => preview(undefined)}
          footer={
            <>
              <Button onClick={() => preview(undefined)}>取消</Button>
              <Button
                tone="primary"
                onClick={() => {
                  session.edit(
                    { ...p, work: { ...p.work, checks: { ...p.work.checks, [round]: incoming } } },
                    '载入复核结果',
                  )
                  preview(undefined)
                }}
              >
                确认载入
              </Button>
            </>
          }
        >
          <div className="lysc-stack">
            <strong>
              {title} · {incoming.reviewer}
            </strong>
            <p>
              项目、标准及 {stats.items.length} 条题录的范围相符。原始判断中有{' '}
              {differences(p, round, incoming)} 条分歧。
            </p>
            <Notice>
              载入后冻结本轮判断及决定范围的前序步骤。未决分歧暂不进入后续计数，原始记录保留。
            </Notice>
          </div>
        </Dialog>
      )}
    </div>
  )
}
