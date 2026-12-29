import { useEffect, useRef, useState } from 'react'
import { Presentation } from 'lucide-react'
import type { Deck } from '../studio/model'
import { scope } from '../core/app'
import { loadWork, changeEvent } from '../studio/library'
import { Canvas } from '../studio/slides/Canvas'

/** Show the actual first page only while the result is near the viewport.
 * Store no second copy in the chat log or across accounts. */
export default function SlideCover({ id }: { id: string }) {
  const node = useRef<HTMLSpanElement>(null)
  const [cover, show] = useState<Deck>()
  useEffect(() => {
    const owner = scope()
    let active = false
    let closed = false
    let version = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = () => {
      if (!active || closed || scope() !== owner) return
      const tick = ++version
      void loadWork(id, owner)
        .then((work) => {
          if (closed || !active || scope() !== owner || version !== tick) return
          if (work.content.kind === 'slides' && work.content.slides[0]) {
            const d = work.content
            show({ kind: 'slides', active: 0, theme: d.theme, slides: [d.slides[0]] })
          }
        })
        .catch(() => {
          if (!closed && tick === version) show(undefined)
        })
    }
    const visible = (value: boolean) => {
      if (value === active) return
      active = value
      if (active) update()
      else {
        version++
        show(undefined)
      }
    }
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver((entries) => visible(entries.some((e) => e.isIntersecting)), {
            rootMargin: '200px',
          })
    if (observer && node.current) observer.observe(node.current)
    else visible(true)
    const changed = (event: Event) => {
      const target = (event as CustomEvent<{ id: string; scope: string }>).detail
      if (target?.id !== id || target.scope !== owner || !active) return
      clearTimeout(timer)
      timer = setTimeout(update, 340)
    }
    window.addEventListener(changeEvent, changed)
    return () => {
      closed = true
      observer?.disconnect()
      clearTimeout(timer)
      window.removeEventListener(changeEvent, changed)
    }
  }, [id])
  return (
    <span ref={node} aria-hidden className="ly-slide-mini">
      {cover ? <Canvas deck={cover} page={0} /> : <Presentation size={22} />}
    </span>
  )
}
