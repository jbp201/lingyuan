import { useEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { MessagesSquare, TextQuote } from 'lucide-react'
import { show, threadById, toast, ui } from '../core/app'
import { quotation, placeAt } from '../materials/mentions/find'
import { chooseSide } from '../writing/state'
import type { Seed } from './model'

type Position = { entry: string; top: number; left: number }

function proseAt(node: Node) {
  const el = node instanceof Element ? node : node.parentElement
  return el?.closest<HTMLElement>('[data-ly-prose]')
}

/** Only the rendered body of one message can be quoted. Check both
 * endpoints, and reject ranges crossing any embedded controls. */
function selected(root: HTMLElement | null, tid: string) {
  const selection = window.getSelection()
  if (!root || !selection || selection.isCollapsed || selection.rangeCount !== 1) return
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return
  const body = proseAt(range.startContainer)
  const entry = body?.dataset.lyProse
  if (!body || !entry || body !== proseAt(range.endContainer)) return
  const box = body.closest<HTMLElement>('.ly-writing-chat .message-scroll')
  if (!box || box.closest('[aria-hidden="true"],[inert]') || document.querySelector('dialog[open]')) return
  const here = ui()
  if (here.thread !== tid || here.page !== 'thread' || here.activeDialog || here.search || here.sidebar)
    return
  const thread = threadById(tid)
  const item = thread?.entries.find((m) => m.id === entry)
  if (
    !item?.text ||
    thread?.origin ||
    item.windowTask ||
    item.sentBy ||
    item.origin ||
    item.plan ||
    item.state === 'queued'
  )
    return
  if (
    Array.from(
      body.querySelectorAll(
        'button,summary,input,textarea,select,[role="button"],.code-example > div,[hidden],.katex-mathml',
      ),
    ).some((el) => range.intersectsNode(el))
  )
    return
  const view = box.getBoundingClientRect()
  const rect = range.getBoundingClientRect()
  if (view.width < 1 || rect.height < 1 || rect.bottom <= view.top || rect.top >= view.bottom) return
  const text = selection.toString().trim()
  if (!text) return
  const small = view.width < 541 || matchMedia('(pointer:coarse)').matches
  // Leave room for touch selection handles and the system copy bar.
  const bottom = rect.bottom + (small ? 32 : 7)
  const top =
    bottom + 48 < view.bottom
      ? bottom
      : small
        ? view.bottom - 52
        : rect.top - 54 > view.top
          ? rect.top - 54
          : view.bottom - 52
  const left = Math.max(view.left + 94, Math.min(view.right - 94, rect.left + rect.width / 2))
  return { entry, text, top: Math.max(5, Math.round(top)), left: Math.round(left) }
}

export function SelectionTools({
  root,
  thread,
}: {
  root: RefObject<HTMLDivElement | null>
  thread: string
}) {
  const [place, set] = useState<Position>()
  useEffect(() => {
    let tick = 0
    const update = () => {
      cancelAnimationFrame(tick)
      tick = requestAnimationFrame(() => {
        const point = selected(root.current, thread)
        set((prev) =>
          !point
            ? undefined
            : prev && prev.entry === point.entry && prev.left === point.left && prev.top === point.top
              ? prev
              : { entry: point.entry, left: point.left, top: point.top },
        )
      })
    }
    const moved = () => {
      if (!window.getSelection()?.isCollapsed) update()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && selected(root.current, thread)) {
        e.preventDefault()
        window.getSelection()?.removeAllRanges()
        set(undefined)
      }
    }
    document.addEventListener('selectionchange', update)
    document.addEventListener('scroll', moved, true)
    window.addEventListener('resize', moved)
    window.addEventListener('keydown', escape)
    return () => {
      cancelAnimationFrame(tick)
      document.removeEventListener('selectionchange', update)
      document.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', moved)
      window.removeEventListener('keydown', escape)
    }
  }, [thread, root])
  if (!place) return null
  const act = (side: boolean) => {
    const latest = selected(root.current, thread)
    if (!latest || latest.entry !== place.entry) {
      set(undefined)
      return
    }
    const clip: Seed = { entry: latest.entry, text: latest.text }
    const { draft } = ui()
    const next = side
      ? undefined
      : placeAt(
          { draft, from: draft.length, to: draft.length, query: '' },
          quotation('对话选段', clip.text),
        )
    if ((next?.draft.length ?? clip.text.length) > 60000)
      return toast('选段或合并后的草稿过长，请缩短后再试。', 'alert')
    window.getSelection()?.removeAllRanges()
    set(undefined)
    if (!next) return chooseSide(thread, clip)
    show({ draft: next.draft })
    requestAnimationFrame(() => {
      if (ui().thread !== thread || ui().draft !== next.draft) return
      const field = root.current?.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
      field?.focus({ preventScroll: true })
      field?.setSelectionRange(next.offset, next.offset)
    })
  }
  return createPortal(
    <div
      className="ly-prose-tools"
      role="group"
      aria-label="对话选段"
      style={{ left: place.left, top: place.top }}
      onPointerDown={(e) => e.preventDefault()}
    >
      <button type="button" aria-label="引用选段到输入框" onClick={() => act(false)}>
        <TextQuote size={15} />
        引用
      </button>
      <button type="button" aria-label="在侧聊中追问" onClick={() => act(true)}>
        <MessagesSquare size={15} />
        侧聊
      </button>
    </div>,
    document.body,
  )
}
