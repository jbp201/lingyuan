import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ListFilter, RotateCcw } from 'lucide-react'
import type { Thread } from '../core/types'
import {
  checkpoint,
  collect,
  compose,
  inspectNote,
  recommend,
  split,
  withoutRepeats,
  type Collection,
} from './extract'
import { freshRequest } from './fresh'
import { Recent } from './Recent'
import { noteLimit, number, occupied } from './policy'
import { forecast, type PreviewOptions, type Report } from './inspect'
import { pageOf, Paging } from './Report'

export type Editing = {
  base: Thread
  source: Collection
  selected: Set<number>
  carry: boolean
  full: boolean
  keep: number
  manual?: string
}
export function begin(thread: Thread): Editing {
  const source = collect(thread)
  return {
    base: thread,
    source,
    selected: recommend(source),
    carry: !!source.carry,
    full: false,
    keep: source.keep,
  }
}
export function noteFor(edit: Editing) {
  const { early, recent } = split(edit.source, edit.keep)
  const auto = compose(early, edit.selected, edit.carry, edit.full)
  const text = edit.manual ?? auto
  const selected = early.rows.filter((r) => edit.selected.has(r.index)).length
  const deduped = withoutRepeats(edit.source, recent, edit.manual)
  return { auto, raw: text, early, recent, selected, deduped, ...inspectNote(text) }
}
export type Note = ReturnType<typeof noteFor>
export function outdated(thread: Thread, edit: Editing) {
  return (
    thread.entries !== edit.base.entries ||
    thread.localContext !== edit.base.localContext ||
    thread.brief !== edit.base.brief ||
    thread.historyRange !== edit.base.historyRange ||
    thread.project !== edit.base.project ||
    thread.workspace?.id !== edit.base.workspace?.id ||
    thread.private !== edit.base.private ||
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
        const viewport = window.visualViewport
        const height = Math.min(window.innerHeight, viewport?.height ?? Infinity)
        if (!el || document.activeElement !== el || height > 525) return
        const scroller = el.closest<HTMLElement>('.modal-scroll')
        if (!scroller) return
        const box = scroller.getBoundingClientRect(),
          field = el.getBoundingClientRect()
        const top = Math.max(box.top, viewport?.offsetTop ?? 0)
        const bottom = Math.min(box.bottom, (viewport?.offsetTop ?? 0) + height)
        if (field.bottom > bottom - 4 || field.top < top + 4)
          scroller.scrollTop += field.top - top - Math.max(6, (bottom - top - field.height) / 2)
      })
    }
    const el = area.current
    window.addEventListener('resize', adjust)
    window.visualViewport?.addEventListener('resize', adjust)
    el?.addEventListener('focus', adjust)
    // Editing can reveal local review actions above the field.
    el?.addEventListener('input', adjust)
    return () => {
      window.removeEventListener('resize', adjust)
      window.visualViewport?.removeEventListener('resize', adjust)
      el?.removeEventListener('focus', adjust)
      el?.removeEventListener('input', adjust)
      cancelAnimationFrame(frame)
    }
  }, [])
  const { selected, full, carry, keep } = edit
  const source = info.early
  const fresh = freshRequest(options.draft.draft)
  const stale = outdated(thread, edit)
  const locked = occupied(thread)
  const after = useMemo(() => {
    if (info.error || !options.binding || locked || stale) return
    try {
      const localContext = checkpoint(thread, info.text, 'preview', 0, info.recent)
      return forecast({ ...thread, localContext, historyRange: undefined }, options)
    } catch {
      return
    }
  }, [options, thread, info, locked, stale])
  const manual = edit.manual !== undefined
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
        {fresh ? (
          <p>当前是独立提问，不带上文、摘录或固定要点。下次连续提问时再使用。</p>
        ) : after ? (
          <p>
            首个请求预计 {before && number(before.measure.used) + ' → '}
            {number(after.measure.used)} / {number(after.measure.limit)} 字符。
            {before && after.measure.used >= before.measure.used && '预计占用未减少。'}
            {after.measure.brief ? '已计入固定要点。' : ''}
          </p>
        ) : (
          !info.error && !stale && !locked && <p>暂时无法估算首个请求，仍可在本机整理。</p>
        )}
        <small>原对话和草稿保留，费用以服务方为准。</small>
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
          原消息或关联范围已变化，旧摘录停用。请勾选要保留的问答或直接填写，未自动选入任何旧消息。
        </div>
      )}
      {!!source.recent.length && !stale && !locked && (
        <Recent
          max={source.recent.length}
          turns={info.recent}
          after={after}
          fresh={fresh}
          choose={(keep) => {
            update({ keep })
            go(0)
          }}
        />
      )}
      <details className="ly-cctx-picker">
        <summary>
          <ListFilter size={16} />
          <span>
            取材范围 · {carry && '旧摘录'}
            {carry && source.rows.length > 0 && ' + '}
            {source.rows.length > 0
              ? info.selected + '/' + source.rows.length + ' 组问答'
              : !carry && '未选问答'}
            {source.skipped > 0 && ' · 跳过 ' + source.skipped + ' 组'}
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
            <small>
              跳过 {source.skipped} 组 ·{' '}
              {Array.from(source.excluded, ([reason, count]) => reason + ' ' + count).join('、')}
            </small>
          )}
          {!!source.carry && (
            <>
              <label className="ly-cctx-check">
                <input
                  type="checkbox"
                  checked={carry}
                  onChange={(e) => update({ carry: e.target.checked })}
                />
                沿用已核准的旧摘录
              </label>
              <details className="ly-cctx-note">
                <summary>
                  查看上次摘录 · {number(source.carry.length)} 字符
                  <ChevronDown size={15} />
                </summary>
                <p>{source.carry}</p>
              </details>
            </>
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
          <small>
            调整勾选不覆盖手写摘录。{keep > 0 && '所选原文会另行带入，请核对重复和删去的内容。'}
          </small>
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
      {manual && info.deduped && (
        <div className="ly-cctx-line">
          <small>摘录中还包含所选原文的完整摘句。</small>
          <button type="button" className="text-btn" onClick={() => update({ manual: info.deduped })}>
            从摘录去掉重复问答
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
          onChange={(e) => update({ manual: e.target.value === info.auto ? undefined : e.target.value })}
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
      {after && !fresh && !after.measure.note && (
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
