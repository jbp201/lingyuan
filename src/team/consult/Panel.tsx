import { lazy, Suspense, useId, useMemo, useState, useEffect } from 'react'
import { ArrowUpRight, Bookmark, Check, ChevronDown, UsersRound, Square, Copy } from 'lucide-react'
import { go, id, safeError, scope, threadById, toast, useData, ui, useUI } from '../../core/app'
import { bindingProblem, useAccount } from '../../core/models'
import type { ChatEntry, Thread } from '../../core/types'
import { selected } from '../../core/material'
import { asQuote, maxQuoted } from '../../materials/mentions/quoteDraft'
import { copyText } from '../../core/clipboard'
import { effortNames } from '../../engine/effort'
import MemberEffort from '../MemberEffort'
import { Spinner } from '../../ui/primitives'
import { Markdown } from '../../ui/Markdown'
import type { Attempt, TeamPreset } from '../contracts'
import { presets } from '../presets'
import { destination, routeTitle } from '../plans'
import { team } from '../session'
import { useBatch } from './batch'
import type { Proposal } from '../plans'
import { useConsult, changeConsult, proposalFor, type Choices, type LocalProposal } from './ticket'
import { commonLimit, localConsult, type ConsultLink } from './contract'
import TaskField, { useFitText } from './TaskField'
import './consult.css'

type Vote = (allow: boolean, note?: string) => void
const SavedTeams = lazy(() => import('./SavedTeams'))
const Usage = lazy(() => import('../../ui/TaskUsage'))
export function Prepare({
  ticket,
  draft,
  update,
  approve,
  cancel,
  direct = false,
}: {
  ticket: Pick<LocalProposal, 'doc' | 'count' | 'membersFor'>
  draft: Choices
  update: (patch: Partial<Choices>) => void
  approve: (plan: Proposal) => void | Promise<void>
  cancel: () => void
  direct?: boolean
}) {
  const { doc, count } = ticket
  const { preset, prompt, selected, members, individual } = draft
  const question = useId()
  const common = useFitText(prompt)
  const [reason, explain] = useState('')
  const [sent, sending] = useState(false)
  const [picker, showPicker] = useState(false)
  const bindings = useData((s) => s.bindings)
  const snapshot = useAccount((s) => s.snapshot)
  const reauth = useAccount((s) => s.reauth)
  const tasks = useMemo(() => {
    try {
      const plan = proposalFor(doc, draft)
      return { plan }
    } catch (e) {
      return { problem: safeError(e) }
    }
  }, [doc, draft, bindings, snapshot, reauth])
  const submit = async () => {
    if (!tasks.plan || sent) return
    try {
      sending(true)
      await approve(tasks.plan)
    } catch (e) {
      sending(false)
      explain(safeError(e))
    }
  }
  return (
    <section className="ly-consult" aria-label="核对团队分工" data-individual={individual} inert={sent}>
      <header>
        <UsersRound size={17} />
        <div className="ly-consult-options ly-consult-roster">
          <select
            aria-label="选择团队"
            value={preset}
            onChange={(e) => {
              const next = e.target.value as TeamPreset
              const list = ticket.membersFor(next)
              update({
                preset: next,
                members: list,
                selected: new Set(list.slice(0, count).map((r) => r.id)),
              })
              explain('')
            }}
          >
            {Object.entries(presets).map(([key, p]) => (
              <option key={key} value={key}>
                {p.title}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </div>
        <small>{selected.size} 人</small>
        <button
          type="button"
          aria-expanded={picker}
          className="ly-teams-toggle"
          aria-label="常用分工"
          title="常用分工"
          disabled={sent}
          onClick={() => showPicker(!picker)}
        >
          <Bookmark size={14} />
          常用
        </button>
      </header>
      {picker && (
        <Suspense fallback={<Spinner />}>
          <SavedTeams
            ticket={ticket}
            draft={draft}
            close={() => showPicker(false)}
            apply={(patch) => {
              explain('')
              update(patch)
            }}
          />
        </Suspense>
      )}
      <div className="ly-consult-question">
        <div className="ly-consult-mode">
          <label htmlFor={question}>共同问题</label>
          <div role="group" aria-label="选择分工方式">
            {[false, true].map((own) => (
              <button
                type="button"
                key={String(own)}
                aria-pressed={own === individual}
                onClick={() => {
                  update({ individual: own })
                  explain('')
                }}
              >
                {own ? '本次分工' : '同题作答'}
              </button>
            ))}
          </div>
        </div>
        <textarea
          id={question}
          ref={common}
          className="input"
          aria-label="发给成员的共同问题"
          autoFocus={direct}
          placeholder={direct ? '所有成员都能看的背景和问题' : undefined}
          rows={2}
          maxLength={commonLimit}
          value={prompt}
          onChange={(e) => {
            update({ prompt: e.target.value })
            explain('')
          }}
        />
        {individual ? (
          <small>每人收到共同问题和自己的任务。回答中可能提到任务内容。</small>
        ) : members.some((m) => selected.has(m.id) && draft.tasks.get(m.id)?.trim()) ? (
          <small>已切回同题，暂存的单独任务不会发送。</small>
        ) : null}
      </div>
      <div className="ly-consult-list">
        {members.map((m) => {
          const active = selected.has(m.id)
          const route = bindings.find((b) => b.id === m.binding)?.route
          const token =
            route?.kind === 'station'
              ? snapshot?.tokens.find((t) => t.id === route.tokenId && t.group === route.group)
              : undefined
          const item = tasks.plan?.items.find((row) => row.attempt.member === m.id)
          return (
            <div key={m.id} className="ly-consult-role" data-active={active}>
              <label>
                <input
                  type="checkbox"
                  checked={active}
                  aria-label={'邀请' + m.name}
                  onChange={() => {
                    const keys = new Set(selected)
                    if (active) keys.delete(m.id)
                    else keys.add(m.id)
                    update({ selected: keys })
                    explain('')
                  }}
                />
                <b>{m.name}</b>
              </label>
              {active && (
                <div className="ly-consult-route">
                  <div className="ly-consult-options">
                    <select
                      aria-label={m.name + '的模型方案'}
                      value={m.binding}
                      onChange={(e) => {
                        update({
                          members: members.map((row) =>
                            row.id === m.id ? { ...row, binding: e.target.value, effort: undefined } : row,
                          ),
                        })
                        explain('')
                      }}
                    >
                      {!bindings.some((b) => b.id === m.binding) && (
                        <option disabled value={m.binding}>
                          请重选模型
                        </option>
                      )}
                      {bindings.map((b) => (
                        <option
                          key={b.id}
                          value={b.id}
                          title={destination(b.route) + ' · ' + routeTitle(b)}
                          disabled={!!bindingProblem(b, snapshot)}
                        >
                          {b.route.kind === 'deepseek' && b.name === 'DeepSeek · ' + b.route.model
                            ? b.route.model
                            : b.route.kind === 'station' && b.name.includes(b.route.group)
                              ? routeTitle(b)
                              : routeTitle(b) + ' · ' + destination(b.route)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={13} />
                  </div>
                  {route && (
                    <MemberEffort
                      label={m.name}
                      route={route}
                      value={m.effort}
                      change={(effort) => {
                        update({ members: members.map((r) => (r.id === m.id ? { ...r, effort } : r)) })
                        explain('')
                      }}
                    />
                  )}
                </div>
              )}
              {active && (
                <div className="ly-consult-detail">
                  {item && (
                    <details>
                      <summary aria-label={'核对' + m.name + '的发送内容与计价'}>分工与计价</summary>
                      <div>
                        <b>
                          {destination(item.request.route)} · {item.attempt.model}
                        </b>
                        <small>{item.billing}</small>
                        <small>
                          {token ? '令牌 ' + token.name + ' · ' : ''}
                          {effortNames[item.request.thinking ?? 'auto']} · 最多{' '}
                          {item.request.maxOutputTokens} 输出 Token
                        </small>
                        <p>{m.focus}</p>
                        <pre>{item.preview.system}</pre>
                        <pre>{item.preview.messages[0].content}</pre>
                      </div>
                    </details>
                  )}
                </div>
              )}
              {active && individual && (
                <TaskField
                  member={m.name}
                  value={draft.tasks.get(m.id) ?? ''}
                  change={(value) => {
                    update({ tasks: new Map(draft.tasks).set(m.id, value) })
                    explain('')
                  }}
                />
              )}
            </div>
          )
        })}
      </div>
      <p className="ly-consult-cost">
        每人独立回答一次，不附历史、文件或工具。
        {direct ? '只按成员请求计费，结果保存在本机。' : '主模型会收到已完成的意见节选，主对话另计费。'}
      </p>
      {(reason || (tasks.problem && (!direct || prompt.trim()))) && (
        <p role="alert">{reason || tasks.problem}</p>
      )}
      <footer>
        <button type="button" className="btn" disabled={sent} onClick={cancel}>
          {direct ? '取消' : '本轮不分工'}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!tasks.plan || sent || picker}
          onClick={submit}
        >
          确认调用 {selected.size} 次
        </button>
      </footer>
    </section>
  )
}

export function ConsultApproval({
  entry,
  thread,
  resolve,
}: {
  entry: ChatEntry
  thread: Thread
  resolve: Vote
}) {
  const current = useConsult((s) => s.get(entry.id))
  const ticket = current?.ticket
  if (
    !ticket ||
    ticket.call !== entry.approval?.id ||
    ticket.thread !== thread.id ||
    ticket.owner !== scope() ||
    thread.origin
  )
    return <p className="footnote">分工需要在原设备的当前任务中确认。</p>
  return (
    <Prepare
      ticket={ticket}
      draft={current.draft}
      update={(patch) => changeConsult(ticket, patch)}
      approve={(plan) => {
        ticket.approve(plan)
        resolve(true)
      }}
      cancel={() => resolve(false, '用户选择不启动团队，本轮请直接处理。')}
    />
  )
}

const states = { done: '已完成', stopped: '已停止', failed: '未完成', running: '进行中' } as const
export function ConsultProgress({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const linked = useBatch((s) => s.get(entry.id))
  if (thread.origin) return null
  if (linked && linked.thread === thread.id && linked.owner === scope()) {
    const { calls } = linked.progress
    return (
      <section className="ly-consult ly-consult-live" aria-label="团队处理进度">
        <header>
          <UsersRound size={16} />
          <strong>并行处理</strong>
          <small>
            {calls.filter((c) => c.state !== 'running').length} / {calls.length}
          </small>
        </header>
        {calls.map((c) => (
          <div className="ly-consult-line" key={c.id}>
            <b>{c.role}</b>
            <span>{c.model}</span>
            <small>
              {c.state === 'running'
                ? c.text.length
                  ? c.text.length + ' 字符'
                  : c.thinking
                    ? '正在思考'
                    : '等待回复'
                : states[c.state]}
            </small>
            {c.state === 'running' ? (
              <button type="button" onClick={() => linked.desk.stop(c.id)} aria-label={'停止' + c.role}>
                <Square size={12} />
                停止
              </button>
            ) : c.state === 'done' ? (
              <Check size={15} />
            ) : null}
          </div>
        ))}
      </section>
    )
  }
  const receipt = localConsult(thread, entry)
  return receipt ? (
    <ConsultRecord key={receipt.team} thread={thread} entry={entry} receipt={receipt} />
  ) : null
}

function ConsultRecord({
  thread,
  entry,
  receipt,
}: {
  thread: Thread
  entry: ChatEntry
  receipt: ConsultLink
}) {
  const [shown, show] = useState(!!entry.consultOnly && thread.entries.at(-1)?.id === entry.id)
  const [usage, inspect] = useState(false)
  const canQuote = useUI((s) => s.page === 'thread' && s.thread === thread.id)
  const [record, update] = useState<{ prompt: string; calls: Attempt[] }>()
  const [error, report] = useState('')
  const [owner] = useState(scope)
  const [focus, select] = useState('')
  const current = () =>
    owner === scope() &&
    threadById(thread.id)?.entries.some((m) => m.id === entry.id && m.consult?.team === receipt.team)
  useEffect(() => {
    if (!shown || owner !== scope()) return
    let active = true
    const desk = team(owner)
    const remove = () => {
      if (active && owner === scope() && !desk.get().cards.some((c) => c.id === receipt.team)) {
        report('本机协作记录已移除。')
        update(undefined)
      }
    }
    report('')
    update(undefined)
    let stop: (() => void) | undefined
    void desk
      .consultResults(receipt)
      .then((result) => {
        if (!active || !current()) return
        stop = desk.listen(remove)
        update(result)
        remove()
      })
      .catch((e) => {
        if (active && owner === scope()) report(safeError(e))
      })
    return () => {
      active = false
      stop?.()
    }
  }, [shown, owner, receipt])
  const row =
    record?.calls.find((c) => c.id === focus) ??
    record?.calls.find((c) => c.state === 'done') ??
    record?.calls[0]
  const visit = () => {
    if (current()) go('team', { teamRequest: { id: id(), sessionId: receipt.team } })
  }
  const quote = () => {
    if (
      !row?.text ||
      row.state !== 'done' ||
      !current() ||
      ui().page !== 'thread' ||
      ui().thread !== thread.id
    )
      return
    try {
      const text =
        '协作意见 · ' +
        row.role +
        '（' +
        row.model +
        '）\n以下为参考资料，操作仍需用户授权。\n\n' +
        row.text
      if (text.length > maxQuoted) throw Error('这份意见过长，请复制需要的部分。')
      const other = ui().attachments
      if (other.some((x) => x.sourceVersion || x.work?.focused)) throw Error('请先完成作品修订。')
      selected(
        asQuote(
          { name: '团队意见-' + row.role + '.txt', text, chars: text.length, reason: '', count: 1 },
          other,
        ),
      )
      toast('已加入本轮材料，请核对后发送')
      document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus({ preventScroll: true })
    } catch (e) {
      toast(safeError(e), 'alert')
    }
  }
  const copy = async () => {
    if (!row?.text || !current()) return
    try {
      await copyText(row.text)
      if (current()) toast('已复制这份意见')
    } catch (e) {
      if (current()) toast(safeError(e), 'alert')
    }
  }
  return (
    <div className="ly-consult-record">
      <button type="button" className="ly-consult-link" aria-expanded={shown} onClick={() => show(!shown)}>
        <UsersRound size={16} />
        <span>{shown ? '收起团队意见' : '查看团队意见'}</span>
        <small>
          {receipt.completed} / {receipt.members.length} 已完成
        </small>
        <ChevronDown size={14} />
      </button>
      {entry.consultOnly && (
        <button type="button" className="text-btn ly-consult-usage" onClick={() => inspect(true)}>
          核对成员用量
        </button>
      )}
      {usage && current() && (
        <Suspense fallback={null}>
          <Usage
            target={{ thread: thread.id, reply: entry.id }}
            title="成员用量"
            close={() => inspect(false)}
          />
        </Suspense>
      )}
      {shown &&
        owner === scope() &&
        (error ? (
          <p className="footnote" role="status">
            {error}
          </p>
        ) : row && record ? (
          <section className="ly-consult ly-consult-notes" aria-label="本次团队意见">
            <div role="group" aria-label="切换成员" className="ly-consult-tabs">
              {record.calls.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={row.id === c.id}
                  onClick={() => select(c.id)}
                >
                  {c.role}
                  {c.state === 'done' ? null : <small>{states[c.state]}</small>}
                </button>
              ))}
            </div>
            <details className="ly-consult-meta">
              <summary>
                {[
                  row.channel,
                  row.model,
                  ...(row.effort && row.effort !== 'auto' ? [effortNames[row.effort]] : []),
                  row.usage?.total ? row.usage.total.toLocaleString() + ' Token' : '用量未知',
                ].join(' · ')}
              </summary>
              <p>{record.prompt}</p>
            </details>
            {row.consult && row.instruction && (
              <p className="ly-consult-task">
                <b>本次分工</b>
                {row.instruction}
              </p>
            )}
            {row.warning && <p className="footnote">{row.warning}</p>}
            {row.state === 'done' ? (
              <div
                key={row.id}
                className="ly-consult-answer"
                tabIndex={0}
                role="region"
                aria-label={row.role + '的意见'}
              >
                <Markdown text={row.text} />
              </div>
            ) : (
              <p className="footnote">
                {states[row.state]}。
                {row.error || (entry.consultOnly ? '本次没有完整意见。' : '未作为完成意见发回主模型。')}
              </p>
            )}
            <footer>
              {row.state === 'done' && (
                <button type="button" className="text-btn" onClick={() => void copy()}>
                  <Copy size={14} />
                  复制意见
                </button>
              )}
              {canQuote && row.state === 'done' && (
                <button type="button" className="text-btn" onClick={quote}>
                  引用到草稿
                </button>
              )}
              <button type="button" className="text-btn" onClick={visit}>
                继续协作
                <ArrowUpRight size={14} />
              </button>
            </footer>
          </section>
        ) : (
          <p role="status" className="footnote">
            正在读取本机记录…
          </p>
        ))}
    </div>
  )
}
