import { useMemo, useState } from 'react'
import { AlertCircle, ArrowLeft, Check, ChevronDown, Copy, Pencil, Square, Undo2 } from 'lucide-react'
import { safeError, toast } from '../core/app'
import { stopEntry } from '../core/runner'
import { copyText } from '../core/clipboard'
import type { Thread } from '../core/types'
import { createWork } from '../studio/library'
import type { Draft } from '../studio/session'
import type { Paper, Work } from '../studio/model'
import { Confirm, Spinner, errorCaption } from '../ui/primitives'
import { activeDocument } from './submit'
import { changeTarget, choosePaper, rememberChoice } from './state'
import { actions, type Pair } from './contracts'
import {
  comparePiece,
  lineOf,
  notices,
  proposalText,
  resolveSpot,
  revisePiece,
  selectionPreview,
} from './changes'

type Props = {
  draft: Draft
  work: Work<Paper>
  pair: Pair
  thread: Thread
  back: () => void
  reveal: (start: number, len: number) => void
}
export default function Revision(props: Props) {
  const { pair, thread, back } = props
  const waiting = pair.reply.state === 'running' || pair.reply.state === 'review'
  const value = pair.reply.text
  return (
    <div className="ly-writing-revision">
      <header className="ly-writing-review-title">
        <button className="text-btn" onClick={back}>
          <ArrowLeft size={15} />
          回到文稿
        </button>
        <span>
          {actions[pair.target.direction]} · {pair.quote.length.toLocaleString()} 字符
        </span>
        <button className="text-btn" onClick={() => changeTarget({ mobile: 'chat' })}>
          对话
        </button>
      </header>
      {waiting || pair.reply.state !== 'done' || !value.trim() ? (
        <div className="ly-writing-stage">
          {waiting ? (
            <>
              <Spinner />
              正在准备修改建议…
              <button className="btn sm" onClick={() => stopEntry(thread, pair.reply.id)}>
                <Square size={13} fill="currentColor" />
                停止
              </button>
            </>
          ) : (
            <p className="ly-writing-caution">
              <AlertCircle size={16} />
              {pair.reply.error || '这次没有生成完整建议。原文未改动。'}
            </p>
          )}
          <pre>{value}</pre>
          <details>
            <summary>原文</summary>
            <pre>{pair.quote}</pre>
          </details>
        </div>
      ) : (
        <Review key={pair.reply.id} {...props} />
      )}
    </div>
  )
}
function Review({ work, draft, pair, thread, back, reveal }: Props) {
  const { reply, quote } = pair
  const paper = work.content
  const spot = resolveSpot(work, pair)
  const recorded = reply.writingResult?.acceptedText
  const [candidate, set] = useState(() => recorded ?? proposalText(reply.text))
  const [editing, edit] = useState(false)
  const [removed, omit] = useState<Set<number>>(new Set())
  const [busy, wait] = useState(false)
  const [ask, confirm] = useState<'copy' | 'apply'>()
  const [error, fail] = useState('')
  const format = (text: string) => (quote.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text)
  const changes = useMemo(() => comparePiece(quote, format(candidate)), [quote, candidate])
  const chosen = changes.filter((_, i) => !removed.has(i))
  const after = selectionPreview(quote, chosen)
  const messages = spot ? notices(paper, spot.start, quote, after) : []
  const reset = (next: string) => {
    set(next)
    omit(new Set())
    fail('')
  }
  const apply = async (copy: boolean) => {
    if (!spot || busy || !chosen.length) return
    wait(true)
    fail('')
    try {
      const current = () => {
        if (!activeDocument(thread.id, work.id, draft.scope)) throw Error('请回到原对话重新核对。')
        if (draft.read().work.revision !== work.revision) throw Error('文稿已有新编辑，请重新核对。')
      }
      current()
      if (!copy) await draft.flush()
      current()
      const replacement = revisePiece(
        copy ? { ...paper, review: undefined } : paper,
        spot.start,
        quote,
        chosen,
      )
      if (copy) {
        const saved = await createWork(
          work.title.slice(0, 128) + ' · 修改副本',
          { ...replacement, review: undefined },
          draft.scope,
        )
        if (activeDocument(thread.id, work.id, draft.scope)) {
          rememberChoice(thread.id, reply.id, {
            resolution: 'copy',
            copy: saved.id,
            count: chosen.length,
            acceptedText: after,
          })
          choosePaper(thread.id, saved.id)
          toast('已另存副本，原件未改动。')
        }
      } else {
        draft.change(replacement)
        await draft.flush()
        if (activeDocument(thread.id, work.id, draft.scope)) {
          rememberChoice(thread.id, reply.id, {
            resolution: 'applied',
            count: chosen.length,
            acceptedText: after,
          })
          reveal(spot.start, after.length)
          toast('已采用 ' + chosen.length + ' 处建议，修改前的正文可在审阅中找回。')
        }
      }
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const finished =
    reply.writingResult?.resolution === 'applied' || reply.writingResult?.resolution === 'copy'
  return (
    <>
      <div className="ly-writing-diff-scroll">
        <div className="ly-writing-review-line">
          <b>
            {finished
              ? '历史修订'
              : changes.length
                ? '已选 ' + chosen.length + ' / ' + changes.length + ' 处'
                : '建议和选段相同'}
          </b>
          <div className="row wrap">
            {!finished && !!changes.length && !editing && (
              <button
                className="text-btn"
                onClick={() => omit(removed.size ? new Set() : new Set(changes.map((_, i) => i)))}
              >
                {removed.size ? '全部选择' : '全部取消'}
              </button>
            )}
            {!finished && (
              <button className="text-btn" onClick={() => edit(!editing)}>
                <Pencil size={14} />
                {editing ? '核对差异' : '编辑建议'}
              </button>
            )}
            <button
              className="text-btn"
              onClick={() =>
                void copyText(after)
                  .then(() => toast('已复制选段预览。'))
                  .catch((e) => fail(safeError(e)))
              }
            >
              <Copy size={14} />
              复制
            </button>
          </div>
        </div>
        {finished ? (
          <p className="ly-writing-caution">
            {recorded === undefined
              ? '此处保留了模型的原建议。'
              : '这里展示当时采用的内容，已计入你的编辑和取舍。'}
            文稿后来可能有变动。
          </p>
        ) : !spot ? (
          <p className="ly-writing-caution">
            <AlertCircle size={16} />
            原选段或周围文字已改变，无法确认唯一位置。请回到文稿重新选段，或复制核对后的建议手动处理。
          </p>
        ) : spot.moved ? (
          <p className="ly-writing-caution">
            <AlertCircle size={16} />
            文稿已编辑，在{lineOf(paper, spot.start)}重新匹配到原选段与前后文。请确认位置后再采用。
          </p>
        ) : (
          <small>原文位置 · {lineOf(paper, spot.start)}</small>
        )}
        {editing ? (
          <section className="ly-writing-adjust">
            <label>
              修改建议文字
              <textarea
                value={candidate}
                aria-label="修改建议文字"
                rows={11}
                onChange={(e) => reset(e.target.value)}
              />
            </label>
            <button className="text-btn" onClick={() => reset(proposalText(reply.text))}>
              <Undo2 size={14} />
              恢复模型原建议
            </button>
          </section>
        ) : (
          changes.map((change, i) => (
            <article className="ly-writing-change" key={i} data-skipped={removed.has(i)}>
              <label>
                {!finished && (
                  <input
                    type="checkbox"
                    checked={!removed.has(i)}
                    disabled={busy}
                    aria-label={'采用第 ' + (i + 1) + ' 处建议'}
                    onChange={(e) => {
                      const next = new Set(removed)
                      if (e.target.checked) next.delete(i)
                      else next.add(i)
                      omit(next)
                    }}
                  />
                )}
                <span>
                  第 {i + 1} 处 · 选段第 {change.line} 行
                </span>
              </label>
              {!!change.before && (
                <div data-side="before">
                  <span>− 原文</span>
                  <p>{change.before}</p>
                </div>
              )}
              {!!change.after && (
                <div data-side="after">
                  <span>＋ 建议</span>
                  <p>{change.after}</p>
                </div>
              )}
            </article>
          ))
        )}
        {!finished &&
          messages.map((message) => (
            <p key={message} className="ly-writing-caution">
              <AlertCircle size={15} />
              {message}
            </p>
          ))}
        <details className="ly-writing-excerpt" open={!changes.length}>
          <summary>
            原选段
            <ChevronDown size={14} />
          </summary>
          <pre>{quote}</pre>
        </details>
        <details className="ly-writing-excerpt">
          <summary>
            {finished ? (recorded === undefined ? '原建议全文' : '当时采用的选段') : '应用后选段预览'}
            <ChevronDown size={14} />
          </summary>
          <pre>{after}</pre>
        </details>
        {finished && recorded !== undefined && recorded !== proposalText(reply.text) && (
          <details className="ly-writing-excerpt">
            <summary>
              模型原建议
              <ChevronDown size={14} />
            </summary>
            <pre>{reply.text}</pre>
          </details>
        )}
        {errorCaption(error)}
      </div>
      {!finished && (
        <footer className="ly-writing-confirm">
          <button
            className="text-btn"
            disabled={busy}
            onClick={() => {
              rememberChoice(thread.id, reply.id, { resolution: 'dismissed' })
              back()
            }}
          >
            保留原文
          </button>
          <button
            className="btn sm"
            disabled={busy || !spot || !chosen.length || editing}
            onClick={() => confirm('copy')}
          >
            另存副本
          </button>
          <button
            className="btn sm primary"
            disabled={busy || !spot || !chosen.length || editing}
            onClick={() => (messages.length || spot?.moved ? confirm('apply') : void apply(false))}
          >
            {busy ? <Spinner /> : <Check size={14} />}采用 {chosen.length} 处
          </button>
        </footer>
      )}
      {ask && (
        <Confirm
          title={ask === 'copy' ? '另建一份文稿副本？' : '确认应用这些改动？'}
          action={ask === 'copy' ? '生成副本' : '确认采用'}
          confirm={() => apply(ask === 'copy')}
          close={() => confirm(undefined)}
        >
          {ask === 'copy'
            ? '在当前稿基础上采用选中的建议，保留版式、图表和引文，不附带批注和旧版本。原稿不变。'
            : '将替换「' + work.title + '」中已核对的原选段，其他正文保持不变。'}
          {messages.map((m) => (
            <p key={m}>{m}</p>
          ))}
        </Confirm>
      )}
    </>
  )
}
