import { useEffect, useRef, useState, type PointerEvent as DragEvent } from 'react'
import { clamp, distance, moveCorner } from './geometry'
import type { Point, Quad } from './contract'

type Size = { width: number; height: number }
type View = Point & { scale: number }
type Gesture =
  | { kind: 'draw' }
  | { kind: 'corner'; index: number; start: Point; base: Quad; last: Quad }
  | { kind: 'pan'; start: Point; view: View }
  | { kind: 'zoom'; mid: Point; distance: number; view: View }
const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const initial: View = { x: 0, y: 0, scale: 1 }

function fit(host: Size, image: Size) {
  const scale = Math.max(0.01, Math.min((host.width - 48) / image.width, (host.height - 46) / image.height))
  return { width: image.width * scale, height: image.height * scale }
}
function clampView(host: Size, page: Size, v: View) {
  const scale = clamp(v.scale, 1, 6)
  const x = Math.max(0, (page.width * scale - host.width) / 2 + 24)
  const y = Math.max(0, (page.height * scale - host.height) / 2 + 23)
  return { scale, x: clamp(v.x, -x, x), y: clamp(v.y, -y, y) }
}
function zoomed(host: Size, page: Size, view: View, anchor: Point, to: Point, scale: number) {
  const ratio = clamp(scale, 1, 6) / view.scale
  const cx = host.width / 2,
    cy = host.height / 2
  return clampView(host, page, {
    x: to.x - cx - (anchor.x - cx - view.x) * ratio,
    y: to.y - cy - (anchor.y - cy - view.y) * ratio,
    scale,
  })
}

type Drawing = {
  begin: (p: Point, width: number, height: number) => void
  move: (p: Point) => void
  end: (commit: boolean) => void
}
type Options = { crop?: { corners: Quad; apply: (corners: Quad) => void }; draw?: Drawing }
export function useImageGesture(size: Size, { crop, draw }: Options) {
  const host = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<Gesture | null>(null)
  const [drag, setDrag] = useState<{ index: number; corners: Quad }>()
  const [bounds, setBounds] = useState<Size>({ width: 1, height: 1 })
  const [transform, setTransform] = useState(initial)
  const page = fit(bounds, size)
  const view = clampView(bounds, page, transform)
  const width = page.width * view.scale,
    height = page.height * view.scale
  const left = (bounds.width - width) / 2 + view.x,
    top = (bounds.height - height) / 2 + view.y

  useEffect(() => {
    const target = host.current
    if (!target) return
    const measure = () => setBounds({ width: target.clientWidth, height: target.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    measure()
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const target = host.current
    if (!target) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (gesture.current) return
      const rect = target.getBoundingClientRect()
      const point = { x: e.clientX - rect.left, y: e.clientY - rect.top }
      setTransform((prev) =>
        zoomed(bounds, page, prev, point, point, prev.scale * Math.exp(-e.deltaY * 0.0019)),
      )
    }
    target.addEventListener('wheel', wheel, { passive: false })
    return () => target.removeEventListener('wheel', wheel)
  }, [bounds, page.width, page.height])

  const relative = (event: DragEvent<HTMLDivElement>) => {
    const r = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - r.left, y: event.clientY - r.top }
  }
  const point = (p: Point) => ({
    x: clamp((p.x - left) / width, 0, 1),
    y: clamp((p.y - top) / height, 0, 1),
  })
  function down(event: DragEvent<HTMLDivElement>) {
    if (event.button !== 0 || pointers.current.size >= 2) return
    const p = relative(event)
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, p)
    if (pointers.current.size === 2) {
      const before = gesture.current
      if (before?.kind === 'corner' && before.base !== before.last) crop?.apply(before.last)
      if (before?.kind === 'draw') draw?.end(false)
      setDrag(undefined)
      const [a, b] = pointers.current.values()
      gesture.current = { kind: 'zoom', mid: middle(a, b), distance: Math.max(2, distance(a, b)), view }
      return
    }
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-scan-corner]') : null
    if (target && crop) {
      const quad = crop.corners
      const index = Number(target.dataset.scanCorner)
      gesture.current = { kind: 'corner', index, start: p, base: quad, last: quad }
      setDrag({ index, corners: quad })
    } else if (draw && p.x >= left && p.x <= left + width && p.y >= top && p.y <= top + height) {
      gesture.current = { kind: 'draw' }
      draw.begin(point(p), width, height)
    } else gesture.current = { kind: 'pan', start: p, view }
  }

  function move(event: DragEvent<HTMLDivElement>) {
    const current = gesture.current
    if (!current || !pointers.current.has(event.pointerId)) return
    const p = relative(event)
    pointers.current.set(event.pointerId, p)
    if (current.kind === 'draw') {
      const samples = event.nativeEvent.getCoalescedEvents?.()
      if (samples?.length) {
        const rect = event.currentTarget.getBoundingClientRect()
        for (const sample of samples)
          draw?.move(point({ x: sample.clientX - rect.left, y: sample.clientY - rect.top }))
      } else draw?.move(point(p))
    } else if (current.kind === 'corner') {
      const a = current.base[current.index]
      current.last = moveCorner(current.last, current.index, {
        x: a.x + (p.x - current.start.x) / width,
        y: a.y + (p.y - current.start.y) / height,
      })
      setDrag({ index: current.index, corners: current.last })
    } else if (current.kind === 'zoom') {
      const [a, b] = pointers.current.values()
      if (a && b)
        setTransform(
          zoomed(
            bounds,
            page,
            current.view,
            current.mid,
            middle(a, b),
            (current.view.scale * distance(a, b)) / current.distance,
          ),
        )
    } else if (current.view.scale > 1) {
      setTransform(
        clampView(bounds, page, {
          scale: current.view.scale,
          x: current.view.x + p.x - current.start.x,
          y: current.view.y + p.y - current.start.y,
        }),
      )
    }
  }
  function finish(event: DragEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return
    const current = gesture.current
    if (current?.kind === 'corner' && current.base !== current.last && event.type !== 'pointercancel') {
      crop?.apply(current.last)
    } else if (current?.kind === 'draw') {
      if (event.type === 'pointerup') draw?.move(point(relative(event)))
      draw?.end(event.type === 'pointerup')
    }
    setDrag(undefined)
    const [start] = pointers.current.values()
    gesture.current = start ? { kind: 'pan', start, view } : null
  }
  function reset() {
    if (view.scale === 1 && !gesture.current) return false
    pointers.current.clear()
    if (gesture.current?.kind === 'draw') draw?.end(false)
    gesture.current = null
    setDrag(undefined)
    setTransform(initial)
    return true
  }
  function zoom(scale: number) {
    const center = { x: bounds.width / 2, y: bounds.height / 2 }
    setTransform(zoomed(bounds, page, view, center, center, scale))
  }
  return {
    host,
    bounds,
    drag,
    rect: { left, top, width, height },
    scale: view.scale,
    zoom,
    reset,
    handlers: {
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
    },
  }
}
