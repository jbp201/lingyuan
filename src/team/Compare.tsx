import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  CircleStop,
  FileCheck2,
  GitMerge,
  Maximize2,
  MessageSquarePlus,
  NotebookPen,
  RefreshCw,
} from 'lucide-react'
import type { Attachment } from '../core/types'
import { effortNames } from '../engine/effort'
import { Markdown } from '../ui/Markdown'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { Attempt, TeamMember, TeamRecord } from './contracts'
import { AddMark, CopyButton, Delivery, MarkList, type WorkProps } from './Delivery'
import { Badge, Materials } from './inputs'
import type { Action } from './Review'
import {
  byId,
  citations,
  completed,
  excerpt,
  forSeat,
  label,
  latest,
  references,
  states,
  type Topic,
} from './records'
import { letters, mergeSeat } from './presets'
import type { Desk } from './session'

type Page = Topic | 'marks' | 'delivery'
type Props = WorkProps & { act: (action: Action) => void; view: (file: Attachment) => void }
type LaneProps = {
  doc: TeamRecord
  seat: TeamMember
  index: number
  active: boolean
  topic: Topic
  source?: number
  desk: Desk
  adopt: (reply: Attempt) => void
  read: (reply: Attempt) => void
  mark: (reply: Attempt, text: string) => void
  view: (file: Attachment) => void
  act: (action: Action) => void
}

function Receipt({ item }: { item: Attempt }) {
  const amount = item.usage
  return (
    <div className="lyt-receipt">
      <span>
        {item.channel} · {item.model}
      </span>
      {item.ended && <span>{((item.ended - item.started) / 1000).toFixed(1)} 秒</span>}
      {amount?.total ? (
        <span>
          输入 {amount.input.toLocaleString()} · 输出 {amount.output.toLocaleString()} Token
          {amount.cached > 0 ? ' · 缓存 ' + amount.cached.toLocaleString() : ''}
        </span>
      ) : (
        <span>服务未返回用量</span>
      )}
      {item.estimate && <span>参考费用 {item.estimate}，以账单为准</span>}
      {item.receipt && <code>请求 ID {item.receipt}</code>}
    </div>
  )
}
function ReadReply({ doc, row, close }: { doc: TeamRecord; row: Attempt; close: () => void }) {
  return (
    <Modal
      title={label(doc, row)}
      hint={states[row.state] + ' · ' + row.model}
      close={close}
      wide
      extra="lyt-modal"
    >
      {row.instruction && <div className="lyt-notice">本轮要求 · {row.instruction}</div>}
      {row.error && <div className="lyt-caution">{row.error}</div>}
      <Markdown text={row.text} />
      <Receipt item={row} />
    </Modal>
  )
}
function Lane({ doc, seat, index, active, topic, source, desk, adopt, read, mark, view, act }: LaneProps) {
  const [versionId, select] = useState<string>()
  const rows = forSeat(doc, seat.id)
  const current = rows.at(-1)!
  const row = rows.find((entry) => entry.id === versionId) ?? current
  const streaming = row.state === 'running'
  const text = source
    ? row.text
        .split('\n')
        .filter((line) => line.includes('[D' + source + ']'))
        .join('\n\n')
    : excerpt(row.text, topic)
  const entries = references(doc)
  const citationsUsed = citations(row.text)
  const body = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const choice = useRef('')
  useEffect(() => select(undefined), [current.id])
  useEffect(() => {
    follow.current = true
    choice.current = ''
    if (body.current) body.current.scrollTop = 0
  }, [row.id, topic, source])
  useEffect(() => {
    const element = body.current
    if (streaming && element && follow.current) element.scrollTop = element.scrollHeight
  }, [streaming, row.text, active])
  function pick() {
    const selection = window.getSelection()
    if (
      !selection?.isCollapsed &&
      body.current?.contains(selection?.anchorNode ?? null) &&
      body.current?.contains(selection?.focusNode ?? null)
    ) {
      choice.current = selection?.toString().trim().slice(0, 2400) ?? ''
    }
  }
  return (
    <article className="lyt-lane" data-show={active} data-seat={index} data-state={row.state}>
      <header>
        <Badge index={index} />
        <div>
          <strong title={row.role}>{row.role}</strong>
          <small title={row.channel + ' · ' + row.model}>
            {doc.mode === 'roles' ? row.model : row.channel}
            {row.effort && row.effort !== 'auto' ? ' · ' + effortNames[row.effort] : ''}
          </small>
        </div>
        <IconButton
          icon={Maximize2}
          label={'展开 ' + letters[index] + ' 的回答'}
          disabled={!row.text}
          size={15}
          onClick={() => read(row)}
        />
      </header>
      <div className="lyt-line-info">
        <span data-state={row.state}>
          {streaming ? (
            <Spinner />
          ) : row.state === 'done' ? (
            <Check size={13} />
          ) : row.state === 'failed' ? (
            <AlertCircle size={13} />
          ) : (
            <CircleStop size={13} />
          )}
          {streaming && row.thinking ? '思考中' : states[row.state]}
        </span>
        {rows.length > 1 && (
          <select
            value={row.id}
            aria-label={letters[index] + ' 的回答版本'}
            onChange={(event) => select(event.target.value)}
          >
            {rows.map((answer, i) => (
              <option key={answer.id} value={answer.id}>
                第 {i + 1} 版{answer.retryOf ? ' · 重试' : answer.action === 'follow' ? ' · 追问' : ''}
              </option>
            ))}
          </select>
        )}
        {current.state === 'running' && (
          <button
            className="lyt-halt"
            aria-label={'停止 ' + letters[index]}
            onClick={() => desk.stop(current.id)}
          >
            停止
          </button>
        )}
        {row.usage?.total ? (
          <small title="Token 用量">{row.usage.total.toLocaleString()} Token</small>
        ) : null}
      </div>
      <div
        className="lyt-answer"
        ref={body}
        onScroll={(event) => {
          const el = event.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
        onPointerUp={pick}
        onKeyUp={pick}
      >
        {row.instruction && <p className="lyt-follow-up">{row.instruction}</p>}
        {row.warning && <div className="lyt-notice">{row.warning}</div>}
        {row.error && <div className="lyt-caution">{row.error}</div>}
        {text ? (
          streaming ? (
            <div className="lyt-stream">{text}</div>
          ) : (
            <Markdown text={text} />
          )
        ) : streaming ? (
          <p className="lyt-placeholder">{topic === 'full' ? '等待回答…' : '等待相关段落…'}</p>
        ) : (
          <p className="lyt-placeholder">
            {source
              ? '此版未直接引用 [D' + source + ']。'
              : topic !== 'full'
                ? '未识别出相关段落，请查看全文。'
                : row.state === 'failed'
                  ? '可单独重试这一位成员。'
                  : '没有收到正文。'}
          </p>
        )}
        {!!citationsUsed.length && (
          <div className="lyt-cited">
            <small>文中引用</small>
            {citationsUsed.map((n) => {
              const file = entries[n - 1]
              return (
                <button
                  key={n}
                  title={file?.name ?? '未提供对应材料'}
                  disabled={!file}
                  onClick={() => view(file)}
                >
                  [D{n}]{file ? '' : ' 缺失'}
                </button>
              )
            })}
          </div>
        )}
        {!streaming && (
          <details className="lyt-turn-detail">
            <summary>本次请求</summary>
            <Receipt item={row} />
          </details>
        )}
      </div>
      <footer>
        <CopyButton text={row.text} warn={desk.warn} />
        <button
          disabled={streaming || !row.text}
          onPointerDown={(e) => {
            pick()
            e.preventDefault()
          }}
          onClick={() => {
            mark(row, choice.current || text.slice(0, 2400) || row.text.slice(0, 2400))
            choice.current = ''
          }}
        >
          <NotebookPen size={14} />
          摘录
        </button>
        <button
          disabled={streaming || !row.text}
          title="免费采用此版本作为可编辑文稿"
          onClick={() => adopt(row)}
        >
          <FileCheck2 size={14} />
          采用
        </button>
        <IconButton
          label={'追问 ' + letters[index]}
          icon={MessageSquarePlus}
          size={15}
          disabled={current.state === 'running'}
          onClick={() => act({ type: 'follow', member: seat.id })}
        />
        <IconButton
          label={'重试 ' + letters[index]}
          icon={RefreshCw}
          size={15}
          disabled={current.state === 'running'}
          onClick={() => act({ type: 'retry', source: row })}
        />
      </footer>
    </article>
  )
}

export function Compare({ doc, desk, act, view, ...handoff }: Props) {
  const [page, show] = useState<Page>(doc.delivery ? 'delivery' : 'full')
  const [single, select] = useState(doc.members[0].id)
  const [expanded, read] = useState<Attempt>()
  const [mark, quote] = useState<{ row: Attempt; text: string }>()
  const [question, open] = useState(false)
  const [source, filter] = useState<number>()
  const sources = references(doc)
  const accepted = doc.members.filter((member) => completed(doc, member.id)).length
  const running = doc.calls.filter((row) => row.state === 'running').length
  const editor = latest(doc, mergeSeat)
  const editing = editor?.state === 'running'
  const allBusy = doc.members.every((row) => latest(doc, row.id)?.state === 'running')
  const tabs = [
    ['full', '全文'],
    ['reasons', '依据'],
    ['concerns', '保留意见'],
    ['marks', '摘录'],
    ['delivery', '文稿'],
  ] as const
  const visible = page === 'full' || page === 'reasons' || page === 'concerns'
  useEffect(() => {
    if (doc.delivery) show('delivery')
  }, [doc.delivery])
  function adopt(row: Attempt) {
    desk.delivery(row.id)
    show('delivery')
  }
  return (
    <div className="lyt-compare" data-team-board="" data-columns={doc.members.length}>
      <section className="lyt-question" data-open={question}>
        <button onClick={() => open(!question)} aria-expanded={question}>
          <strong>{doc.prompt}</strong>
          <ChevronDown size={15} />
        </button>
        {question ? (
          <Materials doc={doc} view={view} />
        ) : (
          !!doc.attachments.length && <small>{doc.attachments.length} 份材料</small>
        )}
      </section>
      <div className="lyt-board-line">
        <nav className="lyt-tabs">
          {tabs.map(([key, name]) => (
            <button key={key} data-active={page === key} onClick={() => show(key)}>
              {name}
              {key === 'marks' && doc.marks.length > 0 && <small>{doc.marks.length}</small>}
              {key === 'delivery' && editing && <Spinner />}
            </button>
          ))}
        </nav>
        <span>
          {accepted} / {doc.members.length} 人已答
        </span>
      </div>
      {visible && (
        <>
          {page === 'concerns' && (
            <p className="lyt-explain">
              按原文标题与关键词筛选，留意不同成员的假设和例外。可摘录有分歧的说法。
            </p>
          )}
          {page === 'reasons' &&
            (sources.length ? (
              <div className="lyt-source-filter">
                <button aria-pressed={!source} onClick={() => filter(undefined)}>
                  全部依据
                </button>
                {sources.map((file, index) => (
                  <button
                    key={file.id}
                    title={file.name}
                    aria-pressed={source === index + 1}
                    onClick={() => filter(index + 1)}
                  >
                    <span>
                      [D{index + 1}] {file.name}
                    </span>
                  </button>
                ))}
                {source && (
                  <button className="lyt-text" onClick={() => view(sources[source - 1])}>
                    查看原件
                  </button>
                )}
              </div>
            ) : (
              <p className="lyt-explain">未附上文字材料。依据来自回答原文，请核实出处。</p>
            ))}
          <nav className="lyt-role-nav">
            {doc.members.map((seat, i) => {
              const row = latest(doc, seat.id)!
              return (
                <button
                  key={seat.id}
                  aria-pressed={seat.id === single}
                  onClick={() => select(seat.id)}
                  data-state={row.state}
                >
                  <Badge index={i} />
                  <span>{row.role}</span>
                  {row.state === 'running' && <Spinner />}
                </button>
              )
            })}
          </nav>
          <div className="lyt-lanes" style={{ '--columns': doc.members.length } as CSSProperties}>
            {doc.members.map((seat, i) => (
              <Lane
                key={seat.id}
                doc={doc}
                desk={desk}
                active={seat.id === single}
                seat={seat}
                index={i}
                topic={page}
                source={page === 'reasons' ? source : undefined}
                view={view}
                act={act}
                adopt={adopt}
                read={read}
                mark={(row, text) => quote({ row, text })}
              />
            ))}
          </div>
        </>
      )}
      {page === 'marks' && <MarkList doc={doc} desk={desk} read={read} />}
      {page === 'delivery' && <Delivery doc={doc} desk={desk} {...handoff} />}
      {(page !== 'delivery' || !doc.delivery || !!running || (!!editor && editor.state !== 'done')) && (
        <div className="lyt-board-actions">
          <div>
            {running > 0 ? (
              <button className="text-btn danger" onClick={() => desk.stopAll(doc.id)}>
                <CircleStop size={15} />
                全部停止
              </button>
            ) : (
              <span>
                {doc.calls.length} 次请求 · {doc.marks.length} 条摘录
              </span>
            )}
          </div>
          {editing ? (
            <button className="btn sm" onClick={() => desk.stop(editor.id)}>
              停止合稿
            </button>
          ) : page === 'delivery' && editor && editor.state !== 'done' ? (
            <button className="btn sm" onClick={() => act({ type: 'retry', source: editor })}>
              重试合稿
            </button>
          ) : null}
          <button className="btn sm" disabled={allBusy} onClick={() => act({ type: 'follow' })}>
            <MessageSquarePlus size={15} />
            追加指令
          </button>
          <button
            className="btn primary sm"
            data-team-merge=""
            disabled={!accepted || editing}
            onClick={() => act({ type: 'merge' })}
          >
            <GitMerge size={15} />
            综合成稿
          </button>
        </div>
      )}
      {expanded && (
        <ReadReply doc={doc} row={byId(doc, expanded.id) ?? expanded} close={() => read(undefined)} />
      )}
      {mark && (
        <AddMark
          doc={doc}
          desk={desk}
          source={mark.row}
          excerpt={mark.text}
          close={() => quote(undefined)}
        />
      )}
    </div>
  )
}
