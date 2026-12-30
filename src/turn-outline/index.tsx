import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CornerUpLeft, ListOrdered } from 'lucide-react'
import { scope, threadById, toast, ui, useStoreStatus, useUI } from '../core/app'
import { available, locate, visibleMessage, type Destination, type OutlineProps } from './model'
import { destinationId, place, readingPosition, type Move, type Position } from './position'
import Directory from './Directory'
import './outline.css'

export type { OutlineProps } from './model'

type Reading = { returnTo?: Position; current?: string }
type Density = 'normal' | 'compact' | 'small' | 'hidden'

/** The host owns pagination, focusEntry, queue, primary draft and follow
 * state. The directory borrows the message viewport only for navigation. */
export default function TurnOutline(props: OutlineProps) {
  const owner = useStoreStatus((s) => (s.ready ? s.scope : ''))
  const here = useUI((s) => s.page === 'thread' && s.thread === props.thread.id)
  if (!owner || !here || props.thread.origin || !available(props.entries)) return null
  return <Navigation key={owner + '/' + props.thread.id} owner={owner} {...props} />
}
function Navigation({
  owner,
  thread,
  entries,
  scroller,
  focus,
  jump,
  latest,
}: OutlineProps & { owner: string }) {
  const [menu, toggle] = useState<Reading>()
  const [bookmark, keep] = useState<Position>()
  const [move, request] = useState<Move>()
  const [density, fit] = useState<Density>('normal')
  const tray = useRef<HTMLDivElement>(null)
  const tid = thread.id
  const actual = useCallback(() => {
    const live = threadById(tid)
    return scope() === owner &&
      useStoreStatus.getState().ready &&
      ui().page === 'thread' &&
      ui().thread === tid &&
      live &&
      !live.origin
      ? live
      : undefined
  }, [tid, owner])

  useLayoutEffect(() => {
    const frame = scroller.current,
      dock = tray.current?.parentElement
    if (!frame || !dock) return
    const sync = () => {
      const width = dock.clientWidth
      fit(
        frame.clientHeight < 52 || width < 190
          ? 'hidden'
          : width < 304
            ? 'small'
            : width < 500
              ? 'compact'
              : 'normal',
      )
    }
    const observer = new ResizeObserver(sync)
    observer.observe(frame)
    observer.observe(dock)
    sync()
    return () => observer.disconnect()
  }, [scroller])

  useLayoutEffect(() => {
    if (!move) return
    const frame = scroller.current
    if (focus !== destinationId(move)) {
      // A native search result, sent draft or the host's latest action
      // takes precedence over an earlier drawer jump.
      request(undefined)
      keep(undefined)
      return
    }
    if (frame)
      return place(frame, move, () => {
        if (actual()) toast('这条记录的位置已变化，请在原回复中核对。', 'alert')
      })
  }, [move, focus, scroller, actual])

  const close = () => toggle(undefined)
  const open = () => {
    const frame = scroller.current
    if (!frame || !actual() || frame.clientHeight < 52) return
    const mark = readingPosition(frame)
    const point = mark && visibleMessage(entries, mark.id) ? mark : undefined
    let current = point?.id
    if (focus) {
      const found = frame.querySelector('.ly-found-message')
      const box = found?.getBoundingClientRect(),
        view = frame.getBoundingClientRect()
      if (box && box.bottom > view.top + 8 && box.top < view.bottom - 8) current = focus
    }
    toggle({ current, returnTo: point })
  }
  const go = (m: Move) => {
    const entry = destinationId(m),
      live = actual()
    close()
    if (!live) return
    if (
      !entries.some((e) => e.id === entry && e.state !== 'queued') ||
      (m.to ? !locate(live.entries, m.to) : !visibleMessage(live.entries, entry))
    ) {
      if (m.restore) keep(undefined)
      toast('这条消息或交付已变化，请重新打开目录。', 'alert')
      return
    }
    if (m.restore) keep(undefined)
    else if (!bookmark && menu?.returnTo) keep(menu.returnTo)
    request(m)
    jump(entry)
  }
  const back = bookmark ? () => go({ restore: bookmark }) : undefined
  const visit = (to: Destination) => go({ to })
  const end = () => {
    close()
    if (!actual()) return
    keep(undefined)
    request(undefined)
    latest()
  }
  return (
    <>
      <div className="lyto-tray" ref={tray} data-density={density}>
        {back && (
          <button type="button" title="回到阅读处" aria-label="回到阅读处" onClick={back}>
            <CornerUpLeft size={16} />
            <span>原位置</span>
          </button>
        )}
        <button
          type="button"
          title="对话目录"
          aria-label="对话目录"
          aria-haspopup="dialog"
          aria-expanded={!!menu}
          onClick={open}
        >
          <ListOrdered size={17} />
          <span>目录</span>
        </button>
      </div>
      {menu &&
        scroller.current &&
        createPortal(
          <Directory
            entries={entries}
            frame={scroller.current}
            here={menu.current}
            close={close}
            visit={visit}
            back={back}
            latest={end}
          />,
          document.body,
        )}
    </>
  )
}
