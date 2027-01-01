import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, Pause, Send, ShieldCheck } from 'lucide-react'
import type { Approval } from '../core/types'
import { currentGrant, pauseComputer, useComputer } from './session'
import { currentForm, useFormRecords } from './form-store'
import { marks, stopReasons } from './batch'
import './form-review.css'

type Props = {
  request: Approval
  owner: string
  thread: string
  resolve: (allowed: boolean, note?: string) => void
}

/** Require both ends of each selected row to have appeared in the viewport.
 * A long value remains fully selectable, with no ellipsis or nested scroller. */
export default function FormReview({ request, owner, thread, resolve }: Props) {
  const status = useComputer((s) => s.status)
  const form =
    status === 'active'
      ? currentForm(owner, thread, currentGrant(owner, thread), {
          runId: request.runId,
          callId: request.id,
        })
      : undefined
  const list = useRef<HTMLDivElement>(null)
  const [note, feedback] = useState('')
  const [omit, change] = useState(new Set<string>())
  const [seen, mark] = useState(new Set<number>())
  const [now, tick] = useState(Date.now)
  const remaining = form
    ? Math.max(0, Math.ceil((Math.min(form.expiresAt, request.at + 73000) - now) / 1000))
    : 0
  useEffect(() => {
    if (!form || !list.current) return
    const ends = Array.from(list.current.querySelectorAll('[data-ly-form-target],[data-ly-form-position]'))
    const observer = new IntersectionObserver(
      (entries) => {
        const shown = entries
          .filter((e) => e.isIntersecting && e.intersectionRatio >= 0.98)
          .map((e) => ends.indexOf(e.target))
        if (shown.length) mark((previous) => new Set([...previous, ...shown]))
      },
      { threshold: [0.98, 1] },
    )
    for (const item of ends) observer.observe(item)
    const timer = setInterval(() => tick(Date.now()), 500)
    return () => {
      clearInterval(timer)
      observer.disconnect()
    }
  }, [form])
  useEffect(() => {
    if (form && !remaining && currentGrant(owner, thread)) pauseComputer('本页核对已到期，请重新观察。')
  }, [form, remaining, owner, thread])
  if (!form || !remaining)
    return (
      <section className="approval ly-form-approval" role="status">
        这份表单核对已失效，未继续填写。请在本机重新确认授权和窗口。
        <button type="button" className="btn" onClick={() => resolve(false)}>
          结束本次请求
        </button>
      </section>
    )
  const chosen = form.rows.length - omit.size
  const next = form.rows.findIndex(
    (r, i) => !omit.has(r.control) && (!seen.has(2 * i) || !seen.has(2 * i + 1)),
  )
  const select = (id: string, checked: boolean) =>
    change((previous) => {
      const result = new Set(previous)
      if (checked) result.delete(id)
      else result.add(id)
      return result
    })
  function reveal() {
    const row = list.current?.children.item(next)
    row?.querySelector('input')?.focus({ preventScroll: true })
    const node = row?.querySelector(
      !seen.has(next * 2) ? '[data-ly-form-target]' : '[data-ly-form-position]',
    )
    node?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  }
  return (
    <section className="approval ly-form-approval" data-ly-form={form.nonce}>
      <div className="row">
        <ShieldCheck size={17} />
        <strong>核对同页表单</strong>
        <time>{remaining} 秒</time>
        <button type="button" className="text-btn" onClick={() => pauseComputer()}>
          <Pause size={14} />
          暂停
        </button>
      </div>
      <bdi className="ly-form-window" data-ly-form-window="">
        {form.window}
      </bdi>
      <p>只处理勾选项。文字将整体替换，不读回原文或新值。不会点击提交，应用可能自动保存。</p>
      <div ref={list} className="ly-form-fields" role="group" aria-label="选择允许填写的字段">
        {form.rows.map((item, index) => (
          <label key={item.control} data-ly-form-row="" data-omit={omit.has(item.control)}>
            <input
              type="checkbox"
              data-ly-form-control={item.control}
              checked={!omit.has(item.control)}
              onChange={(e) => select(item.control, e.currentTarget.checked)}
            />
            <span>
              <span className="ly-form-title">
                <strong>{index + 1}.</strong>
                <bdi data-ly-form-target="">{item.target}</bdi>
              </span>
              <bdi data-ly-form-change="">{item.change}</bdi>
              <small data-ly-form-position="">{item.position}</small>
            </span>
          </label>
        ))}
      </div>
      <div className="ly-form-hint">
        批准后会短暂切到目标窗口。复选框已符合时不切换。遇到变化或失败就停止，已送达的操作不会自动撤销。
      </div>
      <details>
        <summary>附加反馈（可选）</summary>
        <input
          className="input"
          aria-label="表单核对反馈"
          maxLength={500}
          value={note}
          onChange={(e) => feedback(e.target.value)}
        />
      </details>
      <div className="row wrap end">
        <small aria-live="polite">
          已选 {chosen} / {form.rows.length} 项
        </small>
        <button type="button" className="btn" onClick={() => resolve(false, note)}>
          拒绝全部
        </button>
        {next !== -1 ? (
          <button key="locate" type="button" className="btn" onClick={reveal}>
            查看第 {next + 1} 项
          </button>
        ) : (
          <button
            key="confirm"
            type="button"
            className="btn primary"
            disabled={!chosen}
            data-ly-computer-approve={request.id}
            data-ly-computer-run={request.runId}
            onClick={() => {
              if (chosen) resolve(true, note)
            }}
          >
            {chosen ? '批准填写 ' + chosen + ' 项' : '请先选择字段'}
          </button>
        )}
      </div>
    </section>
  )
}

export function FormStatus({ owner, thread, run }: { owner: string; thread: string; run: string }) {
  const record = useFormRecords((s) =>
    s.rows.find((item) => item.owner === owner && item.runId === run && item.thread === thread),
  )
  if (!record) return null
  const { states, targets } = record
  const live = states.includes('working') || states.includes('waiting')
  const interrupted = states.some((m) => m === 'uncertain' || m === 'notRun' || m === 'blocked')
  return (
    <section className="ly-form-result" role="status" aria-live="polite">
      <strong>{live ? '正在处理选中项' : interrupted ? '已中止本页填写' : '本页填写回执'}</strong>
      <ol>
        {states.map((value, i) => (
          <li key={i} data-state={value}>
            <bdi>{targets?.[i] ? i + 1 + '. ' + targets[i] : '第 ' + (i + 1) + ' 项'}</bdi>
            <span>
              {value === 'sent' ? (
                <Send size={14} />
              ) : ['verified', 'satisfied'].includes(value) ? (
                <Check size={14} />
              ) : ['uncertain', 'blocked'].includes(value) ? (
                <AlertCircle size={14} />
              ) : null}
              {marks[value]}
            </span>
          </li>
        ))}
      </ol>
      {!live && (
        <small>
          {record.reason && stopReasons[record.reason]}请在目标应用核对。回执不代表已经保存或提交。
        </small>
      )}
    </section>
  )
}
