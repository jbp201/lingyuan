import { useState } from 'react'
import { ArrowUpRight, Check, Link2, MessageCircle, Plus, Undo2, X } from 'lucide-react'
import { Button, Empty } from '../../shared'
import { uid, type Paper, type ReviewThread } from '../../model'
import {
  addThread,
  anchorAt,
  anchored,
  decide,
  origins,
  reviewOf,
  reviseThread,
  selectedRange,
  sourceLine,
  statuses,
} from './notes'

export type ReviewActions = {
  paper: Paper
  range: number[]
  focus: (at: number, end: number) => void
  apply: (task: () => Paper, message?: string) => boolean
}

const moment = (created: number) =>
  created
    ? new Date(created).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
    : '日期未知'
export function AddComment({ paper, range, apply, cancel }: { cancel: () => void } & ReviewActions) {
  const selected = selectedRange(paper.text, range[0], range[1])
  const [author, by] = useState('')
  const [message, write] = useState('')
  const [offer, toggle] = useState(false)
  const [suggestion, replace] = useState(selected.quote)
  const submit = () => {
    const thread: ReviewThread = {
      id: uid(),
      author: author.trim() || paper.author.trim() || '我',
      message: message.trim(),
      created: Date.now(),
      origin: 'manual',
      original: selected.quote,
      anchor: anchorAt(paper.text, selected.start, selected.quote.length),
      status: 'open',
      replies: [],
      suggestion: offer ? suggestion : undefined,
    }
    if (apply(() => addThread(paper, thread), '批注已保存。')) cancel()
  }
  return (
    <div className="lyx-stack">
      <section className="lyx-review-quote">
        <strong>
          {range[0] === range[1] ? '光标所在行' : '选中原文'} · 第 {sourceLine(paper.text, selected.start)}{' '}
          行
        </strong>
        <p>{selected.quote || '请返回文稿，选中一段正文或将光标放在段内。'}</p>
      </section>
      <label className="lyx-field">
        批注人
        <input
          placeholder={paper.author || '我'}
          value={author}
          maxLength={80}
          onChange={(e) => by(e.target.value)}
        />
      </label>
      <label className="lyx-field">
        审阅意见
        <textarea
          rows={3}
          value={message}
          maxLength={12000}
          onChange={(e) => write(e.target.value)}
          placeholder="例如，说明数据来自哪个学期，并补充样本是否完整。"
        />
      </label>
      <label className="lyx-check">
        <input type="checkbox" checked={offer} onChange={(e) => toggle(e.target.checked)} />
        同时提出具体替换建议
      </label>
      {offer && (
        <label className="lyx-field">
          建议改为
          <textarea
            rows={4}
            value={suggestion}
            onChange={(e) => replace(e.target.value)}
            placeholder="留空表示建议删除选区"
          />
          <small className="lyx-muted">
            {suggestion ? '保存后还需手动采纳，正文暂时不变。' : '采纳这条建议时会删除所选文字。'}
          </small>
        </label>
      )}
      <div className="lyx-wrap lyx-end">
        <Button onClick={cancel}>取消</Button>
        <Button
          icon={Check}
          tone="primary"
          onClick={submit}
          disabled={!selected.quote || !message.trim() || (offer && suggestion === selected.quote)}
        >
          保存批注
        </Button>
      </div>
    </div>
  )
}

function Thread({ thread, paper, range, apply, focus }: ReviewActions & { thread: ReviewThread }) {
  const [reply, write] = useState('')
  const [show, comment] = useState(false)
  const { anchor, status, suggestion } = thread
  const attached = anchored(paper.text, anchor)
  const pending = status === 'open'
  const different = thread.original !== anchor.quote
  const selected = range[0] !== range[1]
  const linkable = selected || !thread.original || (status === 'accepted' && suggestion === '')
  const reattach = () => {
    const next = anchorAt(paper.text, range[0], range[1] - range[0])
    apply(() => {
      if (status === 'accepted' && next.quote !== suggestion)
        throw new Error('撤回采纳前，请准确选中之前采用的正文。')
      return reviseThread(paper, thread.id, { anchor: next })
    }, '已重新关联，批注时的原文仍保留。')
  }
  const post = () => {
    if (!reply.trim()) return
    const entry = { author: paper.author || '我', text: reply.trim(), created: Date.now() }
    if (
      apply(() => reviseThread(paper, thread.id, { replies: [...thread.replies, entry] }), '回复已保存。')
    ) {
      comment(false)
      write('')
    }
  }
  return (
    <article className="lyx-review-item">
      <div className="lyx-line">
        <div className="lyx-flex">
          <strong>{thread.author}</strong>{' '}
          <span className="lyx-muted">
            {origins[thread.origin]} · {moment(thread.created)}
          </span>
        </div>
        <span className="lyx-review-status" data-open={pending}>
          {statuses[status]}
        </span>
      </div>
      <p className="lyx-review-message">{thread.message}</p>
      <div className="lyx-review-quote">
        <div className="lyx-line">
          <strong>批注时原文</strong>
          {attached ? (
            <button
              className="lyx-jump-note"
              onClick={() => focus(anchor.start, anchor.start + anchor.quote.length)}
            >
              第 {sourceLine(paper.text, anchor.start)} 行 <ArrowUpRight size={14} />
            </button>
          ) : (
            <span className="lyx-error">需要重新关联</span>
          )}
        </div>
        <p>{thread.original || '〔插入点〕'}</p>
        {different && attached && (
          <>
            <strong>当前文字</strong>
            <p>{anchor.quote || '〔已删除〕'}</p>
          </>
        )}
        {suggestion !== undefined && (!different || !attached || anchor.quote !== suggestion) && (
          <>
            <strong>建议改为</strong>
            <p className="lyx-added">{suggestion || '〔删除这段文字〕'}</p>
          </>
        )}
      </div>
      {!attached && (
        <div className="lyx-caution">
          <p>原句已变化或有多个匹配位置。请先在文稿中选中对应文字，再打开审阅关联。</p>
          <Button icon={Link2} tone="outline" disabled={!linkable} onClick={reattach}>
            {selected ? '关联当前选区' : '关联光标位置'}
          </Button>
        </div>
      )}
      {thread.replies.map((entry, i) => (
        <div className="lyx-reply" key={i}>
          <strong>{entry.author}</strong> <small>{moment(entry.created)}</small>
          <p>{entry.text}</p>
        </div>
      ))}
      {show && (
        <div className="lyx-stack">
          <textarea
            aria-label="回复内容"
            rows={3}
            maxLength={10000}
            value={reply}
            onChange={(e) => write(e.target.value)}
            placeholder="记录修改方式、页码或保留原文的理由。"
          />
          <div className="lyx-wrap lyx-end">
            <Button onClick={() => comment(false)}>取消</Button>
            <Button tone="primary" disabled={!reply.trim()} onClick={post}>
              保存回复
            </Button>
          </div>
        </div>
      )}
      <div className="lyx-wrap">
        {!show && (
          <Button icon={MessageCircle} onClick={() => comment(true)}>
            回复
          </Button>
        )}
        {pending ? (
          <>
            {suggestion !== undefined && (
              <>
                <Button
                  icon={Check}
                  tone="soft"
                  disabled={!attached}
                  onClick={() =>
                    apply(() => decide(paper, thread, 'accepted'), '已采纳，原文和批注均已保留。')
                  }
                >
                  {suggestion ? '采纳建议' : '采纳删除'}
                </Button>
                <Button
                  icon={X}
                  onClick={() => apply(() => decide(paper, thread, 'declined'), '已保留原文。')}
                >
                  不采纳
                </Button>
              </>
            )}
            <Button
              tone="outline"
              onClick={() => apply(() => decide(paper, thread, 'resolved'), '已标记处理完成。')}
            >
              标记完成
            </Button>
          </>
        ) : (
          <Button
            icon={Undo2}
            disabled={status === 'accepted' && !attached}
            onClick={() =>
              apply(
                () => decide(paper, thread, 'open'),
                status === 'accepted' ? '已撤回采纳并恢复原句。' : '已重新打开。',
              )
            }
          >
            {status === 'accepted' ? '撤回采纳' : '重新处理'}
          </Button>
        )}
      </div>
    </article>
  )
}

export function ThreadList({ create, ...actions }: ReviewActions & { create: () => void }) {
  const { threads } = reviewOf(actions.paper)
  const [filter, choose] = useState<'all' | 'open' | 'closed' | 'detached'>('all')
  const [query, search] = useState('')
  const [limit, more] = useState(16)
  const rows = threads.filter((thread) => {
    if (
      (filter === 'open' && thread.status !== 'open') ||
      (filter === 'closed' && thread.status === 'open')
    )
      return false
    if (filter === 'detached' && anchored(actions.paper.text, thread.anchor)) return false
    return [
      thread.author,
      thread.original,
      thread.message,
      thread.suggestion,
      ...thread.replies.map((r) => r.text),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim())
  })
  return (
    <section className="lyx-stack">
      <div className="lyx-wrap">
        <Button icon={Plus} tone="primary" onClick={create}>
          新建批注
        </Button>
        <span className="lyx-muted">
          待处理 {threads.filter((t) => t.status === 'open').length} / {threads.length}
        </span>
      </div>
      {threads.length > 0 && (
        <div className="lyx-wrap">
          <input
            type="search"
            className="lyx-flex"
            placeholder="查找意见、原句或批注人"
            aria-label="查找批注"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="批注筛选"
            value={filter}
            onChange={(e) => choose(e.target.value as typeof filter)}
          >
            <option value="all">全部意见</option>
            <option value="open">待处理</option>
            <option value="closed">已处理</option>
            <option value="detached">待定位</option>
          </select>
        </div>
      )}
      {!rows.length ? (
        <Empty title={threads.length ? '没有匹配的意见' : '还没有批注'} icon={MessageCircle}>
          <p>
            在正文中选择文字或把光标放到目标行，点击「新建批注」。也可以从版本对照中导入导师返回的 Word。
          </p>
        </Empty>
      ) : (
        rows.slice(0, limit).map((thread) => <Thread key={thread.id} {...actions} thread={thread} />)
      )}
      {rows.length > limit && <Button onClick={() => more((n) => n + 20)}>显示更多</Button>}
    </section>
  )
}
