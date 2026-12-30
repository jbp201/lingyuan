import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, History, MapPin, Quote, Square, Users } from 'lucide-react'
import { safeError, scope, show, ui } from '../core/app'
import { Modal, Spinner, errorCaption } from '../ui/primitives'
import { Badge } from '../team/inputs'
import { states } from '../team/records'
import type { Attempt, TeamRecord } from '../team/contracts'
import type { Desk } from '../team/session'
import { append, openTeam, original } from './actions'
import {
  initialCalls,
  findingsFor,
  compare,
  prepareDraft,
  selectedRows,
  type Group,
  type Row,
} from './findings'
import { partsOf, sourceFor, type Part, type Subject } from './source'

type Props = {
  owner: string
  subject: Subject
  doc: TeamRecord
  desk: Desk
  again: () => void
  close: () => void
  history: () => void
}

function LocalSource({ subject }: { subject: Subject }) {
  const [open, reveal] = useState(false)
  return (
    <details onToggle={(e) => reveal(e.currentTarget.open)}>
      <summary>在本机对照原问答</summary>
      {open && (
        <>
          <small>仅供本机对照，未选中的文字没有附给评审。以下保留本机清理后的正文。</small>
          <pre>
            {'原问题\n' +
              (subject.question || '无可显示的文字') +
              '\n\n原回答\n' +
              (subject.answer || '无可显示的文字')}
          </pre>
        </>
      )}
    </details>
  )
}

function LiveAnswer({ text }: { text: string }) {
  const area = useRef<HTMLPreElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    const el = area.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [text])
  const preview = text.replace(/^\s{0,3}#{1,5}\s+/gm, '').replace(/^[ \t]*>[ \t]*/gm, '引句 · ')
  return (
    <pre
      ref={area}
      className="lyar-live"
      onScroll={(e) => {
        const node = e.currentTarget
        follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 32
      }}
    >
      {preview}
    </pre>
  )
}
function Receipt({ item, index, stop }: { item: Attempt; index: number; stop: () => void }) {
  const running = item.state === 'running'
  const usage = item.usage
  const reported = usage && usage.coverage !== 'unknown'
  return (
    <section className="lyar-receipt" data-state={item.state}>
      <div className="lyar-line">
        <Badge index={index} />
        <b>{item.role}</b>
        <span className="lyar-end">{running ? <Spinner /> : states[item.state]}</span>
        {running && (
          <button
            className="text-btn"
            type="button"
            onClick={stop}
            aria-label={'停止第 ' + (index + 1) + ' 名评审'}
          >
            <Square size={12} />
            停止
          </button>
        )}
      </div>
      <small>
        {item.model} · {item.channel}
      </small>
      {running ? (
        item.text ? (
          <LiveAnswer text={item.text} />
        ) : (
          <small role="status">{item.thinking ? '正在处理问题…' : '等待模型响应…'}</small>
        )
      ) : (
        <>
          {item.error && <p className="lyar-alert">{safeError(item.error)}</p>}
          {item.warning && <p className="lyar-alert">{item.warning}</p>}
          <details>
            <summary>
              {reported
                ? (usage.coverage === 'partial' ? '部分用量 ' : '') +
                  usage.total.toLocaleString('zh-CN') +
                  ' Token'
                : '用量未返回'}{' '}
              · 查看回执和回复
            </summary>
            {reported ? (
              <p>
                输入 {usage.input}，输出 {usage.output}
                {usage.cached ? '，缓存命中 ' + usage.cached : ''}。
              </p>
            ) : (
              <p>未收到完整用量不代表免费，请以所选服务的账单为准。</p>
            )}
            {item.estimate && <p>参考费用 {item.estimate}，以账单为准。</p>}
            {item.receipt && (
              <p>
                请求 ID　<code>{item.receipt}</code>
              </p>
            )}
            {item.text && <pre>{item.text}</pre>}
          </details>
        </>
      )}
    </section>
  )
}

function MarkedText({ group }: { group: Group }) {
  const text = group.part?.text || ''
  const spans = group.rows
    .flatMap(({ finding, link }) => {
      if (!link.verified || !finding.quote || finding.quote.length >= text.length) return []
      const at = text.indexOf(finding.quote)
      if (at < 0 || text.indexOf(finding.quote, at + 1) >= 0) return []
      return [{ at, end: at + finding.quote.length }]
    })
    .sort((a, b) => a.at - b.at)
  let pos = 0
  const nodes = []
  for (const { at, end } of spans) {
    if (end <= pos) continue
    if (at > pos) nodes.push(text.slice(pos, at))
    nodes.push(<mark key={end}>{text.slice(Math.max(pos, at), end)}</mark>)
    pos = end
  }
  return (
    <p>
      {nodes}
      {text.slice(pos)}
    </p>
  )
}
function Quoted({ subject, group }: { subject: Subject; group: Group }) {
  const part = group.part
  if (!part)
    return (
      <div className="lyar-unlinked">
        <b>未定位到具体句段</b>
        <small>可手动指定对应句段，或只选用整体意见。</small>
      </div>
    )
  const original = sourceFor(subject, part)
  const reviewers = new Set(group.rows.map((r) => r.finding.lane)).size
  return (
    <header className="lyar-origin">
      <div className="lyar-line">
        <b>
          <MapPin size={14} />
          {part.side === 'Q' ? '问题' : '回答'} {part.tag}
        </b>
        <small>
          {original
            ? original.repeated
              ? '原文有多处相同文字'
              : subject.changed
                ? '可在清理后的正文定位'
                : '可在原文定位'
            : '已编辑的送审文字'}
        </small>
        {reviewers > 1 && <small className="lyar-end">两名评审均提及</small>}
      </div>
      <MarkedText group={group} />
      {original && (original.before || original.after) && (
        <details>
          <summary>{original.repeated ? '查看首处上下文' : '查看原文上下句'}</summary>
          <p>
            {original.before}
            <mark>{part.text}</mark>
            {original.after}
          </p>
        </details>
      )}
      {!original && <small>未在当前问答中逐字找到这段话。请与本次发送内容对照。</small>}
    </header>
  )
}
function Opinion({
  row,
  parts,
  manual,
  choose,
  checked,
  tick,
}: {
  row: Row
  parts: Part[]
  manual?: string
  choose: (value: string) => void
  checked: boolean
  tick: () => void
}) {
  const { finding: f, link } = row
  const [matching, expand] = useState(false)
  return (
    <section className="lyar-opinion" data-chosen={checked}>
      <label className="lyar-check">
        <input
          type="checkbox"
          checked={checked}
          onChange={tick}
          aria-label={'选用 ' + f.lane + ' ' + (f.title || f.text.slice(0, 35))}
        />
        <span>
          <b>
            {f.lane} · {f.name}
          </b>{' '}
          <small>{link.where}</small>
        </span>
      </label>
      {f.title && <strong>{f.title}</strong>}
      {!!f.quote && f.quote !== link.part?.text && <p className="lyar-quote">评审引句　{f.quote}</p>}
      {link.warning && <p className="lyar-alert">{link.warning}</p>}
      {link.suggestion && (
        <button type="button" className="text-btn" onClick={() => choose(link.suggestion!.tag)}>
          <MapPin size={14} />
          按引句关联 {link.suggestion.tag}
        </button>
      )}
      {f.text && <p className="lyar-body">{f.text}</p>}
      {!!parts.length && (
        <details onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>调整对应句段</summary>
          {matching && (
            <select
              className="input"
              value={manual || ''}
              aria-label={'为评审 ' + f.lane + ' 的意见选择句段'}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">按评审标注或引句定位</option>
              {parts.map((p) => (
                <option key={p.tag} value={p.tag}>
                  {p.tag + ' · ' + p.text.slice(0, 52)}
                </option>
              ))}
            </select>
          )}
          <small>手动调整只影响本次查看和回填，不修改评审原文。</small>
        </details>
      )}
    </section>
  )
}

function returnToDraft(owner: string, subject: Subject, next: string) {
  requestAnimationFrame(() => {
    if (owner !== scope() || ui().thread !== subject.target.thread || ui().draft !== next) return
    const input = document.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
    if (input?.value === next) {
      input.focus({ preventScroll: true })
      input.setSelectionRange(next.length, next.length)
    }
  })
}

function Backfill({
  owner,
  subject,
  rows,
  back,
  close,
}: {
  owner: string
  subject: Subject
  rows: Row[]
  back: () => void
  close: () => void
}) {
  const expected = useRef(ui().draft)
  const committed = useRef(false)
  const [quote, include] = useState(false)
  const [edited, edit] = useState<string>()
  const [problem, fail] = useState('')
  const generated = useMemo(() => prepareDraft(subject, rows, quote), [subject, rows, quote])
  const text = edited ?? generated
  const finish = () => {
    if (committed.current) return
    try {
      if (expected.current !== ui().draft) {
        expected.current = ui().draft
        fail('原草稿已更新。再次确认会保留最新草稿，并在末尾追加。')
        return
      }
      const next = append(owner, subject, expected.current, text)
      committed.current = true
      close()
      returnToDraft(owner, subject, next)
    } catch (e) {
      fail(safeError(e))
    }
  }
  return (
    <Modal
      title="编辑复核意见"
      close={back}
      extra="lyar"
      foot={
        <>
          <button className="btn" type="button" onClick={back}>
            返回选择
          </button>
          <button
            className="btn primary"
            type="button"
            disabled={!text.trim() || text.length > 60000}
            onClick={finish}
          >
            追加到草稿
          </button>
        </>
      }
    >
      <div className="lyar-stack">
        <p>已选 {rows.length} 条意见。可修改下方文字，确认后作为引用追加，保留原草稿和附件。</p>
        <label className="lyar-check">
          <input
            type="checkbox"
            disabled={edited !== undefined}
            checked={quote}
            onChange={(e) => include(e.target.checked)}
          />
          同时附上关联的送审句段
        </label>
        <textarea
          rows={11}
          className="input"
          aria-label="待回填的意见"
          value={text}
          onChange={(e) => edit(e.target.value)}
        />
        <div className="lyar-line">
          <small>{text.length.toLocaleString('zh-CN')} 字符</small>
          {edited !== undefined && (
            <button className="text-btn lyar-end" type="button" onClick={() => edit(undefined)}>
              恢复所选意见
            </button>
          )}
        </div>
        <small>不会自动发送。内容中仍可能含原句，发送后会进入主对话并按该对话的同步设置处理。</small>
        {errorCaption(problem || (text.length > 60000 ? '文字过长，请先缩短。' : ''))}
      </div>
    </Modal>
  )
}

export function Results({ owner, subject, doc, desk, again, close, history }: Props) {
  const calls = useMemo(() => initialCalls(doc), [doc])
  const active = calls.filter((c) => c.state === 'running')
  const working = active.length > 0
  const [selection, pick] = useState(new Set<string>())
  const [choices, link] = useState<Record<string, string>>({})
  const [review, stage] = useState<Row[]>()
  const [problem, report] = useState('')
  const parts = useMemo(() => partsOf(doc), [doc])
  const findings = useMemo(() => (working ? [] : findingsFor(doc)), [doc, working])
  const groups = useMemo(() => compare(doc, findings, choices), [doc, findings, choices])
  const selected = selectedRows(groups, selection)
  const expected = useRef(ui().draft)
  const committed = useRef(false)
  function addSelected() {
    if (committed.current || !selected.length) return
    act(() => {
      if (expected.current !== ui().draft) {
        expected.current = ui().draft
        report('主草稿刚刚更新。再次点加入草稿，会保留已有文字并在末尾追加。')
        return
      }
      const next = append(owner, subject, expected.current, prepareDraft(subject, selected, false))
      committed.current = true
      close()
      returnToDraft(owner, subject, next)
    })
  }
  function act(task: () => void) {
    try {
      report('')
      task()
    } catch (e) {
      report(safeError(e))
    }
  }
  const locate = () =>
    act(() => {
      original(owner, subject)
      close()
      show({ focusEntry: subject.target.answer })
    })
  const continueTeam = () =>
    act(() => {
      openTeam(owner, subject, desk, doc)
      close()
    })
  return (
    <>
      <Modal
        title={working ? '正在复核' : '交叉复核意见'}
        close={close}
        extra="lyar"
        wide
        foot={
          working ? (
            <>
              <button type="button" className="btn" onClick={close}>
                关闭并停止
              </button>
              <button
                type="button"
                className="btn negative"
                onClick={() => active.forEach((c) => desk.stop(c.id))}
              >
                停止本次复核
              </button>
            </>
          ) : (
            <>
              {selected.length ? (
                <button className="btn" type="button" onClick={() => stage(selected)}>
                  先编辑
                </button>
              ) : (
                <button className="btn" type="button" onClick={again}>
                  重新复核
                </button>
              )}
              <button
                className="btn primary"
                type="button"
                disabled={!selected.length}
                onClick={addSelected}
              >
                <Quote size={15} />
                {selected.length ? '加入草稿 · ' + selected.length : '请勾选意见'}
                <ArrowRight size={14} />
              </button>
            </>
          )
        }
      >
        <div className="lyar-stack">
          {!working && (
            <div className="lyar-line lyar-tools">
              <button type="button" className="text-btn" onClick={history}>
                <History size={15} />
                复核记录
              </button>
              <button type="button" className="text-btn" onClick={locate}>
                定位原回答
                <ArrowUpRight size={14} />
              </button>
              <button type="button" className="text-btn" onClick={continueTeam}>
                <Users size={15} />
                在团队中继续
              </button>
            </div>
          )}
          <details className="lyar-sent">
            <summary>
              查看复核原文 · {parts.length} 段 · {calls.length} 名评审
            </summary>
            <small>
              来自 {new Date(subject.at).toLocaleString('zh-CN', { hour12: false })} 的本机回答
              {subject.model ? ' · ' + subject.model : ''}
            </small>
            <pre>{doc.prompt}</pre>
            <LocalSource subject={subject} />
          </details>
          {working ? (
            <p role="status" className="lyar-alert">
              关闭会停止本次尚未完成的请求。已收到的部分保留在本机，停止后仍可能产生费用。
            </p>
          ) : (
            <p className="lyar-note">引句定位只核对文字。评审没有看到原文件，也没有联网查证。</p>
          )}
          <div className="lyar-people" data-count={calls.length}>
            {calls.map((item, i) => (
              <Receipt key={item.id} item={item} index={i} stop={() => desk.stop(item.id)} />
            ))}
          </div>
          {errorCaption(problem)}
          {!working && (
            <>
              {findings.length ? (
                <div className="lyar-line">
                  <h3>逐条核对 · {findings.length} 条</h3>
                  <small className="lyar-end">已选 {selected.length}</small>
                  {!!selection.size && (
                    <button className="text-btn" type="button" onClick={() => pick(new Set())}>
                      清除选择
                    </button>
                  )}
                </div>
              ) : (
                <p className="lyar-alert">还没有完整意见。点上方评审卡可查看已收到的文字。</p>
              )}
              {groups.map((group) => (
                <article className="lyar-group" key={group.part?.tag || 'unlinked'}>
                  <Quoted subject={subject} group={group} />
                  {group.rows.map((row) => {
                    const id = row.finding.id
                    return (
                      <Opinion
                        key={id}
                        row={row}
                        parts={parts}
                        manual={choices[id]}
                        choose={(v) => link({ ...choices, [id]: v })}
                        checked={selection.has(id)}
                        tick={() => {
                          const next = new Set(selection)
                          if (next.has(id)) next.delete(id)
                          else next.add(id)
                          pick(next)
                        }}
                      />
                    )
                  })}
                </article>
              ))}
            </>
          )}
        </div>
      </Modal>
      {review && (
        <Backfill
          owner={owner}
          subject={subject}
          rows={review}
          back={() => stage(undefined)}
          close={close}
        />
      )}
    </>
  )
}
