import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Check, Smartphone, X, Unlink, ChevronRight } from 'lucide-react'
import { isDesktop } from '../platform'
import { redactShare } from '../sync/wire'
import { slides, useSlides } from './runtime'
import type { Movement, Position } from './protocol'
import './host.css'

export function useSlideHost(
  dialog: RefObject<HTMLDialogElement | null>,
  owner: symbol,
  position: Position,
  projection: boolean,
  perform: (move: Movement) => void,
  note: () => string,
) {
  const [open, show] = useState(false)
  const active = useSlides((s) => s.current)
  const choices = useSlides((s) => s.choices)
  const reason = useSlides((s) => s.reason)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const concealed = position.black || projection || position.picking
  const stop = () => {
    slides.end()
    show(false)
  }
  useLayoutEffect(() => {
    if (!isDesktop) return
    slides.present({
      owner,
      position,
      perform,
      note: () => redactShare(note()),
      current: () => {
        const d = dialog.current
        const front = document.activeElement?.closest('dialog[open]')
        return !!d?.isConnected && d.open && (!front || front === d)
      },
    })
  })
  useLayoutEffect(() => () => slides.unmount(owner), [owner])
  useLayoutEffect(() => {
    if (concealed) {
      show(false)
      return
    }
    if (!open) return
    const dismiss = () => {
      show(false)
      trigger.current?.focus({ preventScroll: true })
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        dismiss()
      }
    }
    const outside = (e: PointerEvent) => {
      if (
        e.target instanceof Node &&
        !panel.current?.contains(e.target) &&
        !trigger.current?.contains(e.target)
      )
        show(false)
    }
    panel.current?.focus({ preventScroll: true })
    document.addEventListener('keydown', escape, true)
    document.addEventListener('pointerdown', outside, true)
    return () => {
      document.removeEventListener('keydown', escape, true)
      document.removeEventListener('pointerdown', outside, true)
    }
  }, [open, concealed])

  if (!isDesktop) return {}
  const live = active?.phase === 'live'
  const label = live ? '手机已连接' : active ? '等待手机' : '手机翻页'
  const button = (
    <button
      className="ly-slide-trigger"
      aria-label="手机翻页"
      ref={trigger}
      type="button"
      data-linked={live}
      aria-expanded={open}
      title={'手机翻页 · ' + label}
      onKeyDown={(e) => {
        if (e.key === ' ') e.stopPropagation()
      }}
      onClick={() => show((v) => !v)}
    >
      <Smartphone size={17} />
      <span>{label}</span>
    </button>
  )
  const view = active?.view
  const panelUI = concealed
    ? active && (
        <button
          type="button"
          className="ly-slide-revoke"
          title="停止手机翻页"
          aria-label="停止手机翻页"
          onClick={stop}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Unlink size={17} />
        </button>
      )
    : open && (
        <section
          role="region"
          ref={panel}
          tabIndex={-1}
          aria-label="手机翻页设置"
          className="ly-slide-panel"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <header>
            <strong>手机翻页</strong>
            <button
              type="button"
              aria-label="收起手机翻页"
              onClick={() => {
                show(false)
                trigger.current?.focus()
              }}
            >
              <X size={17} />
            </button>
          </header>
          {!active ? (
            <>
              {reason && <p role="status">{reason}</p>}
              <p>
                {choices.length
                  ? '选择一台在线手机，等对方接受。仅控制本次放映，默认只共享页码与状态。'
                  : '请先在「设备接力」配对同一局域网的手机，保持两端灵元在前台。'}
              </p>
              {choices.map((p) => (
                <button
                  className="ly-slide-pick"
                  key={p.key}
                  type="button"
                  onClick={() => slides.invite(p)}
                >
                  <Smartphone size={17} />
                  <span>{p.name}</span>
                  <b>邀请</b>
                  <ChevronRight size={14} />
                </button>
              ))}
            </>
          ) : (
            <>
              <div role="status" className="ly-slide-peer">
                <Smartphone size={16} />
                <span>{active.target.name}</span>
                <b>{live ? '已连接' : '等待接受'}</b>
              </div>
              {view ? (
                <div className="ly-slide-grants">
                  <button
                    type="button"
                    aria-pressed={view.canBlank}
                    onClick={() => slides.options('blank', !view.canBlank)}
                  >
                    <span>允许手机黑屏与恢复</span>
                    <i>{view.canBlank && <Check size={15} />}</i>
                  </button>
                  <button
                    type="button"
                    aria-pressed={view.note !== undefined}
                    onClick={() => slides.options('notes', view.note === undefined)}
                  >
                    <span>共享第 {view.page} 页演讲备注</span>
                    <i>{view.note !== undefined && <Check size={15} />}</i>
                  </button>
                  <p>仅本页前 2,400 字。换页或黑屏即关闭提词，切出放映会断开。</p>
                </div>
              ) : (
                <p>请在手机上接受本次邀请，45 秒内有效。两端需使用支持手机翻页的版本。</p>
              )}
              <button type="button" className="ly-slide-disconnect" onClick={stop}>
                <Unlink size={16} />
                {live ? '停止手机翻页' : '取消邀请'}
              </button>
            </>
          )}
        </section>
      )
  return { button, panel: panelUI }
}
