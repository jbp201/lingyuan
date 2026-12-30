import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { markSeen } from '../core/activity'
import type { ChatEntry, Thread } from '../core/types'

// While reading, keep the old page mounted. A burst of new turns can add
// one small buffer, then the existing "later" action slides the page forward.
const buffer = 16
type Edge = { id: string; index: number }

export function useReadingScroll(thread: Thread | undefined, log: readonly ChatEntry[], focus?: string) {
  const tid = thread?.id
  const scroller = useRef<HTMLDivElement>(null)
  const messages = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const lastTop = useRef(0)
  const clamped = useRef<number | undefined>(undefined)
  const [selecting, select] = useState(false)
  const [below, setBelow] = useState(false)
  const [edge, setEdge] = useState<Edge>()
  const tail = log.length - 1
  const id = log[tail]?.id
  const found =
    !edge || log[edge.index]?.id === edge.id ? edge?.index : log.findIndex((m) => m.id === edge.id)
  const boundary = found != null && found >= 0 ? found + 1 : log.length
  const end = Math.min(log.length, boundary + buffer)
  const more = end < log.length
  const later = () => {
    if (more) setEdge({ id: log[end - 1].id, index: end - 1 })
  }

  const hold = () => {
    if (!following.current || focus || !id) return
    following.current = false
    setEdge({ id, index: tail })
  }
  const latest = () => {
    following.current = true
    clamped.current = undefined
    setEdge(undefined)
    setBelow(false)
    const frame = scroller.current
    if (frame && !focus) {
      frame.scrollTop = frame.scrollHeight
      lastTop.current = frame.scrollTop
    }
  }

  const selection = () => {
    const frame = scroller.current
    if (!frame || focus) return
    const s = document.getSelection()
    const inside = !!s && !s.isCollapsed && (frame.contains(s.anchorNode) || frame.contains(s.focusNode))
    if (inside === selecting) return
    select(inside)
    if (inside) hold()
    else if (
      !more &&
      clamped.current == null &&
      frame.scrollHeight - frame.clientHeight - frame.scrollTop <= 12
    )
      latest()
  }

  // Hiding the IME can shrink the scroll range past the reader. Touching
  // that temporary bottom is not an instruction to follow the answer.
  const sync = (scroll: boolean) => {
    const frame = scroller.current
    if (!frame || focus) return
    // A new chunk can commit before the browser fires selectionchange.
    if (!scroll && following.current && !selecting) selection()
    const top = frame.scrollTop,
      max = frame.scrollHeight - frame.clientHeight
    const delta = top - lastTop.current
    if (delta < -1 && max - top > 12) hold()
    if (following.current) {
      if (!scroll) frame.scrollTop = max
    } else {
      if (max - top <= 2 && (delta < -1 || clamped.current != null)) clamped.current ??= lastTop.current
      else if (Math.abs(delta) > 1) {
        clamped.current = undefined
        if (scroll && delta > 0 && max - top <= 12 && !more && !selecting) return latest()
      }
      if (clamped.current != null) {
        frame.scrollTop = Math.min(max, clamped.current)
        if (max - clamped.current > 2) clamped.current = undefined
      }
      setBelow(more || max - frame.scrollTop > 40)
    }
    lastTop.current = frame.scrollTop
  }

  useLayoutEffect(() => {
    select(false)
    latest()
    if (focus) following.current = false
  }, [tid, focus])
  useLayoutEffect(() => {
    if (following.current) sync(false)
  }, [thread?.updated, edge])
  useLayoutEffect(() => {
    const frame = scroller.current,
      list = messages.current
    if (!frame || !list || focus) return
    const observer = new ResizeObserver(() => sync(false))
    observer.observe(frame)
    observer.observe(list)
    document.addEventListener('selectionchange', selection)
    return () => {
      document.removeEventListener('selectionchange', selection)
      observer.disconnect()
    }
  }, [tid, focus, tail, id, more, selecting])
  useEffect(() => {
    const read = () => {
      if (tid && !document.hidden && !below && !focus && following.current) markSeen(tid)
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [tid, thread?.activity, below, focus, !!edge])

  // Chromium can anchor the scrollport to the end of the text being
  // extended, even when the selection itself is near its beginning.
  const view = {
    onScroll: () => sync(true),
    style: { overflowAnchor: !focus && (!edge || selecting) ? ('none' as const) : undefined },
  }
  return { scroller, messages, below, hold, latest, view, boundary, end, later }
}
