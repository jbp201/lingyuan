import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ListFilter, RotateCcw } from 'lucide-react'
import type { Thread } from '../core/types'
import { checkpoint, collect, compose, inspectNote, recommend, type Collection } from './extract'
import { noteLimit, number, occupied } from './policy'
import { forecast, type PreviewOptions, type Report } from './inspect'
import { pageOf, Paging } from './Report'

export type Editing = {
  base: Thread
  source: Collection
  selected: Set<number>
  carry: boolean
  full: boolean
  manual?: string
}
export function begin(thread: Thread): Editing {
  const source = collect(thread)
  return { base: thread, source, selected: recommend(source), carry: !!source.carry, full: false }
}
export function noteFor(edit: Editing) {
  const auto = compose(edit.source, edit.selected, edit.carry, edit.full)
  const text = edit.manual ?? auto
  return { auto, raw: text, ...inspectNote(text) }
}
export type Note = ReturnType<typeof noteFor>
export function outdated(thread: Thread, edit: Editing) {
  return (
    thread.entries !== edit.base.entries ||
    thread.localContext !== edit.base.localContext ||
    thread.id !== edit.base.id
  )
}

export function Editor({
  thread,
  edit,
  change,
  info,
  options,
  before,
}: {
  thread: Thread
  edit: Editing
  change: (edit: Editing) => void
  info: Note
  options: PreviewOptions
  before?: Report
}) {
  const [page, go] = useState(0)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    let frame = 0
    const adjust = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const el = area.current
        if (!el || document.activeElement !== el || window.innerHeight > 525) return
        const scroller = el.closest<HTMLElement>('.modal-scroll')
        if (!scroller) return
        const box = scroller.getBoundingClientRect(),
          field = el.getBoundingClientRect()
        if (field.bottom > box.bottom - 4 || field.top < box.top + 4)
          scroller.scrollTop += field.top - box.top - Math.max(6, (box.height - field.height) / 2)
      })
    }
    const el = area.current
    window.addEventListener('resize', adjust)
    window.visualViewport?.addEventListener('resize', adjust)
    el?.addEventListener('focus', adjust)
    return () => {
      window.removeEventListener('resize', adjust)
      window.visualViewport?.removeEventListener('resize', adjust)
      el?.removeEventListener('focus', adjust)
      cancelAnimationFrame(frame)
    }
  }, [])
  const { source, selected, full, carry } = edit
  const stale = outdated(thread, edit)
  const locked = occupied(thread)
  const after = useMemo(() => {
    if (info.error || !options.binding || locked || stale) return
    try {
      const localContext = checkpoint(thread, info.text, 'preview', 0)
      return forecast({ ...thread, localContext, historyRange: undefined }, options)
    } catch {
      return
    }
  }, [options, thread, info, locked, stale])
  const manual = edit.manual !== undefined && edit.manual !== info.auto
  const update = (patch: Partial<Editing>) => change({ ...edit, ...patch })
  const toggle = (i: number) => {
    const next = new Set(selected)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    update({ selected: next })
  }
  return (
    <>
      <div className="ly-cctx-recapping">
        <div className="ly-cctx-line">
          <b>原消息 {number(edit.base.entries.length)} 条</b>
          <strong>摘录 {number(info.text.length)} 字符</strong>
        </div>
        {before && after && (
          <p>
            首个请求预计 {number(before.measure.used)} → {number(after.measure.used)} 字符
            {after.measure.used >= before.measure.used ? '。本次未减少预计占用。' : '。'}
          </p>
        )}
        <small>原对话和草稿保留。应用后，下次提问会带上摘录。</small>
      </div>
      {(stale || locked) && (
        <div className="ly-cctx-warning" role="alert">
          {locked ? '请等待当前任务与排队消息结束。' : '对话已更新，不能应用先前的摘录。'}
          {!locked && (
            <button
              className="text-btn"
              type="button"
              onClick={() => {
                change(begin(thread))
                go(0)
              }}
            >
              按新记录重新摘取
            </button>
          )}
        </div>
      )}
      {source.stale && (
        <div className="ly-cctx-warning">
          原消息已变化，旧摘录停用。请勾选要保留的问答或直接填写，未自动选入任何旧消息。
        </div>
      )}
      <details className="ly-cctx-picker">
        <summary>
          <ListFilter size={16} />
          <span>
            取材范围 · 已选 {selected.size} / {source.rows.length} 组问答{carry ? ' · 沿用旧摘录' : ''}
          </span>
          <ChevronDown size={15} />
        </summary>
        <div>
          <small>
            选用本机完成的问答。优先保留最初目标、最近进展和含限制或结果的原句。省略处用省略号标出，请核对前后意思。
          </small>
          {source.prior > 0 && (
            <small>前 {source.prior} 条只从已核准的摘录接续，不再从旧消息自动补回删掉的原文。</small>
          )}
          {!!source.skipped && (
            <small>另有 {source.skipped} 组受限、未完成或无可摘取正文的消息未列入。</small>
          )}
          {!!source.carry && (
            <label className="ly-cctx-check">
              <input
                type="checkbox"
                checked={carry}
                onChange={(e) => update({ carry: e.target.checked })}
              />
              沿用已核准的旧摘录
            </label>
          )}
          {!!source.rows.length && (
            <>
              <div className="ly-cctx-line">
                <label className="ly-cctx-check">
                  <input
                    type="checkbox"
                    checked={full}
                    onChange={(e) => update({ full: e.target.checked })}
                  />
                  保留更多原句
                </label>
                <button type="button" className="text-btn" onClick={() => update({ selected: new Set() })}>
                  取消勾选
                </button>
                {!source.stale && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => update({ selected: recommend(source, full) })}
                  >
                    推荐选择
                  </button>
                )}
              </div>
              <Paging size={source.rows.length} per={8} page={page} change={go} />
              {pageOf(source.rows, page, 8).map((r) => (
                <label key={r.index} className="ly-cctx-option">
                  <input
                    type="checkbox"
                    aria-label={'选入问答 ' + r.order}
                    checked={selected.has(r.index)}
                    onChange={() => toggle(r.index)}
                  />
                  <span>
                    <b>
                      {r.order} · {r.question}
                    </b>
                    <small>{r.answer}</small>
                  </span>
                </label>
              ))}
            </>
          )}
        </div>
      </details>
      {manual && (
        <div className="ly-cctx-line">
          <small>只应用下方校正文字，调整勾选不会覆盖它。</small>
          <button
            type="button"
            className="text-btn"
            disabled={!info.auto}
            onClick={() => update({ manual: undefined })}
          >
            <RotateCcw size={13} />
            用勾选内容替换
          </button>
        </div>
      )}
      <label className="ly-cctx-noteinput">
        <span className="ly-cctx-line">
          <b>校正摘录</b>
          <small>
            {number(info.raw.length)} / {number(noteLimit)}
          </small>
        </span>
        <textarea
          ref={area}
          className="input"
          rows={6}
          aria-label="校正摘录"
          value={info.raw}
          placeholder="写下已确认的事实、约束和下一步"
          onChange={(e) => update({ manual: e.target.value })}
        />
      </label>
      {info.error ? (
        <p role="alert" className="ly-cctx-warning">
          {info.error}
        </p>
      ) : (
        info.changed && (
          <div className="ly-cctx-clean">
            <b>以下为实际保留的摘录</b>
            <small>已隐藏识别到的敏感片段、网址或代码。请检查清理是否影响原意。</small>
            <p>{info.text}</p>
          </div>
        )
      )}
      {after && !after.measure.note && (
        <p className="ly-cctx-warning">当前问题较长，预计放不下整段摘录。请缩短问题或摘录。</p>
      )}
      <div className="ly-cctx-notes">
        <p>请先检查文字和隐私信息。旧附件、工具调用和思考记录不会自动带入。</p>
        <details className="ly-cctx-recap-info">
          <summary>
            哪些内容会发送
            <ChevronDown size={14} />
          </summary>
          <p>
            应用后会在本机保存摘录。普通提问将带上摘录与后续完整的本机问答正文。新添附件、指定资料、项目设置和现有权限按原规则处理。
          </p>
          {!thread.private && <p>允许同步时，已授权设备可能看到后续回答中复述的摘录。</p>}
        </details>
      </div>
    </>
  )
}
