import { useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  FileSearch,
  Send,
  TextSelect,
} from 'lucide-react'
import { safeError, scope, toast, when } from '../core/app'
import type { Paper, Work } from '../studio/model'
import { outlineOf } from '../studio/documents/thesis/plan'
import { sourceLine } from '../studio/documents/review/notes'
import { compareText } from '../studio/documents/review/compare'
import { rawOffset } from '../writing/positions'
import { Field, Modal, Spinner, errorCaption } from '../ui/primitives'
import { outgoing } from './compare'
import { limit, responseTo, type Request } from './packet'
import type { Link } from './records'
import { savePacket, verifyVersion } from './work'

type Props = { owner: string; work: Work<Paper>; link?: Link; back: () => void; close: () => void }
type Section = { start: number; end: number; label: string }
function pieces(text: string): Section[] {
  const headings = outlineOf(text)
  return headings.map((h, i) => {
    const after = headings.slice(i + 1).find((v) => v.level <= h.level)
    return { start: h.at, end: after?.at ?? text.length, label: h.title }
  })
}
function Different({ before, after }: { before: string; after: string }) {
  const changes = useMemo(() => {
    try {
      return compareText(before, after)
    } catch {
      return undefined
    }
  }, [before, after])
  if (!changes)
    return <p className="ly-proof-warn">改动较多，原设备可能需要分段核对。下方可查看完整文字。</p>
  if (!changes.length) return <p className="ly-proof-info">正文没有修改。可以单独附上回复说明。</p>
  return (
    <details className="ly-proof-fold" open={changes.length <= 3}>
      <summary>
        改动预览 · {changes.length} 处<ChevronDown size={15} />
      </summary>
      {changes.slice(0, 20).map((item, i) => (
        <div className="ly-proof-preview" key={i}>
          <b>选段第 {item.line} 行</b>
          {item.before && <pre data-was="true">{item.before}</pre>}
          {item.after && <pre data-now="true">{item.after}</pre>}
        </div>
      ))}
      {changes.length > 20 && <p>上方只预览前 20 项，下方可查看完整文字。</p>}
    </details>
  )
}
export default function SendPaper({ owner, work, link, back, close }: Props) {
  const text = work.content.text
  const sections = useMemo(() => pieces(text), [text])
  const [part, choose] = useState<Section>()
  const [title, name] = useState('正文返修')
  const [note, write] = useState('')
  const [checking, check] = useState(!!link)
  const [comment, answer] = useState(link?.side === 'away' ? link.comment : '')
  const [busy, wait] = useState(false)
  const [issue, fail] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const [slice, select] = useState({ from: 0, to: 0 })
  const base = part ? text.slice(part.start, part.end) : ''
  const request = useMemo<Request>(
    () =>
      link?.request || {
        ticket: crypto.randomUUID(),
        issued: Date.now(),
        kind: 'request',
        title: title.trim(),
        note: note.trim(),
        base,
      },
    [link, note, title, base, part],
  )
  const returning = link?.side === 'away'
  const value = returning ? text : request.base
  const problem = !request.title
    ? '请填写交给对方看的标题。'
    : value.length > limit
      ? '一次最多 18 万个字符，请缩短选段或回稿。'
      : !value.trim()
        ? returning
          ? '回稿为空。请在文稿里补充内容。'
          : '请先选择要发送的部分。'
        : ''
  const validate = () => {
    if (problem) {
      fail(problem)
      return
    }
    fail('')
    check(true)
  }
  const send = async (device: boolean) => {
    if (busy || problem) return
    wait(true)
    fail('')
    try {
      if (!link || returning) await verifyVersion(owner, work)
      const route: Link = returning
        ? { ...link, comment: comment.trim(), last: { at: Date.now(), count: 1 } }
        : (link ?? outgoing(work, part!.start, request))
      const file = returning ? responseTo(request, text, comment.trim()) : request
      await savePacket(owner, route, file, device, close)
      if (!device && scope() === owner) {
        toast('已保存' + (returning ? '回稿' : '返修单') + '。请妥善保管明文文件。')
        close()
      }
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  const track = () => {
    const el = area.current
    if (el) select({ from: el.selectionStart, to: el.selectionEnd })
  }
  const pick = (next: Section) => {
    choose(next)
    fail('')
  }
  const picked = () => {
    pick({ start: rawOffset(text, slice.from), end: rawOffset(text, slice.to), label: '手动划选' })
  }
  const previous = () => {
    if (!link && checking) {
      fail('')
      check(false)
    } else back()
  }
  return (
    <Modal
      key={checking ? 'preview' : 'edit'}
      title={returning ? '准备回稿' : link ? '再次发送原选段' : checking ? '核对返修单' : '发起返修'}
      hint={
        checking
          ? '请先确认交给另一台设备的完整内容。'
          : '只发送指定文字，原稿里的批注、版本和图片文件仍留在本机。'
      }
      extra="ly-proof"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="text-btn ly-proof-back" disabled={busy} onClick={previous}>
            <ArrowLeft size={15} />
            返回
          </button>
          {checking ? (
            <>
              <button className="btn" disabled={busy || !!problem} onClick={() => void send(false)}>
                <Download size={15} />
                保存文件
              </button>
              <button className="btn primary" disabled={busy || !!problem} onClick={() => void send(true)}>
                {busy ? <Spinner /> : <Send size={15} />}选择设备
              </button>
            </>
          ) : (
            <button className="btn primary" disabled={!!problem} onClick={validate}>
              核对发送内容
              <ArrowRight size={15} />
            </button>
          )}
        </>
      }
    >
      {!checking ? (
        <div className="ly-proof-stack" key="range">
          <div className="ly-proof-tags" role="group" aria-label="选择范围">
            <button
              aria-pressed={part?.label === '全文'}
              onClick={() => pick({ start: 0, end: text.length, label: '全文' })}
            >
              使用全文
            </button>
            <button
              aria-pressed={part?.label === '手动划选'}
              onMouseDown={(e) => e.preventDefault()}
              disabled={slice.to <= slice.from}
              onClick={picked}
            >
              <TextSelect size={14} />
              使用划选文字
            </button>
          </div>
          {!!sections.length && (
            <Field label="按章节选取，含下级标题">
              <select
                aria-label="返修章节"
                value={part ? sections.indexOf(part) : -1}
                onChange={(e) => {
                  const item = sections[Number(e.target.value)]
                  if (item) pick(item)
                }}
              >
                <option value={-1}>选择章节</option>
                {sections.map((item, index) => (
                  <option key={item.start} value={index}>
                    {index + 1} · {item.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <section>
            <textarea
              ref={area}
              readOnly
              className="input ly-proof-select"
              value={text}
              aria-label="划选返修原文"
              onSelect={track}
            />
            <small>
              在上方选中文字后点「使用划选文字」。
              {slice.to > slice.from && ' 当前划选 ' + (slice.to - slice.from).toLocaleString() + ' 字符。'}
            </small>
          </section>
          {part && (
            <p className="ly-proof-info">
              <Check size={16} />
              {part.label} · 从第 {sourceLine(text, part.start)} 行开始 · {base.length.toLocaleString()}{' '}
              字符
            </p>
          )}
          <Field label="对外标题">
            <input maxLength={140} value={title} onChange={(e) => name(e.target.value)} />
          </Field>
          <Field label="想让对方核对什么">
            <textarea
              maxLength={1200}
              rows={3}
              value={note}
              placeholder="例如  请核实第二段的数字和末句的措辞。"
              onChange={(e) => write(e.target.value)}
            />
          </Field>
          {problem && <small>{problem}</small>}
        </div>
      ) : (
        <div className="ly-proof-stack" key="confirm">
          <div className="ly-proof-head">
            <FileSearch size={18} />
            <span>
              <b>{request.title}</b>
              <small>
                {request.ticket.slice(0, 6)} · {when(request.issued)} · 原选段{' '}
                {request.base.length.toLocaleString()} 字符
              </small>
            </span>
          </div>
          {request.note && (
            <div className="ly-proof-brief">
              <b>返修要求</b>
              <p>{request.note}</p>
            </div>
          )}
          {returning && (
            <>
              <Field label="给原设备的说明">
                <textarea
                  rows={3}
                  maxLength={1600}
                  value={comment}
                  onChange={(e) => answer(e.target.value)}
                  placeholder="简述改动和仍待核对的地方。"
                />
              </Field>
              <Different before={request.base} after={text} />
              <details className="ly-proof-fold">
                <summary>
                  回稿全文 · {text.length.toLocaleString()} 字符
                  <ChevronDown size={16} />
                </summary>
                <pre>{text}</pre>
              </details>
            </>
          )}
          <details className="ly-proof-fold" open={!returning}>
            <summary>
              {returning ? '随回稿附带的原选段' : '交给对方的正文'}
              <ChevronDown size={16} />
            </summary>
            <pre>{request.base}</pre>
          </details>
          <p className="ly-proof-warn">
            文件为明文，内含上方文字、编号和时间。正文中的姓名、链接、图片标记和引文会一起发送。文件不附嵌入图片、题录库、批注和历史。请核对接收方。
          </p>
          {!link && (
            <small>
              准备文件时会在本机保留原选段与定位信息，以便收到回稿后比对。可在返修记录里解除关联。
            </small>
          )}
          {link?.side === 'home' && (
            <small>这里保留的是当时发起返修时的文字。需要发送当前版本时，请重新发起返修。</small>
          )}
          {problem && errorCaption(problem)}
        </div>
      )}
      {errorCaption(issue)}
    </Modal>
  )
}
