import type { Destination } from './model'

type Caret = { path: number[]; offset: number; top: number }
export type Position = { id: string; top: number; caret?: Caret }
export type Move = { to: Destination; restore?: never } | { restore: Position; to?: never }
export const destinationId = (move: Move) => move.restore?.id ?? move.to!.id
const nodes = (frame: HTMLElement) => Array.from(frame.querySelectorAll<HTMLElement>('[data-ly-turn-id]'))
const find = (frame: HTMLElement, id: string) => nodes(frame).find((n) => n.dataset.lyTurnId === id)

type CaretAPI = {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  caretRangeFromPoint?: (x: number, y: number) => Range | null
}

function lineRect(node: Node, offset: number) {
  if (node.nodeType !== Node.TEXT_NODE || offset < 0 || offset > (node as Text).length) return
  const range = document.createRange()
  range.setStart(node, offset)
  range.collapse(true)
  const box = range.getBoundingClientRect()
  if (box.height > 0) return box
}

/** Keep only a numeric DOM path, a UTF-16 offset and a pixel offset.
 * A paragraph may be many screens tall. Its bounding box alone cannot
 * identify a line after the focus highlight changes the wrapping width. */
function caret(root: HTMLElement, view: DOMRect, y: number): Caret | undefined {
  const api: CaretAPI = document
  for (const percent of [0.5, 0.27, 0.7]) {
    const x = view.left + view.width * percent
    const spot = api.caretPositionFromPoint?.(x, y)
    const range = spot ? undefined : api.caretRangeFromPoint?.(x, y)
    const node = spot?.offsetNode ?? range?.startContainer
    const offset = spot?.offset ?? range?.startOffset
    if (
      !node ||
      offset == null ||
      !root.contains(node) ||
      !node.parentElement?.closest('.markdown,.bubble')
    )
      continue
    const box = lineRect(node, offset)
    if (!box || Math.abs(box.top - y) > 45) continue
    const path: number[] = []
    let n: Node | null = node
    while (n && n !== root) {
      const parent: ParentNode | null = n.parentNode
      if (!parent) break
      path.unshift(Array.prototype.indexOf.call(parent.childNodes, n))
      n = parent
    }
    if (n === root) return { path, offset, top: box.top - view.top }
  }
}
function resolve(root: HTMLElement, mark: Caret) {
  let current: Node | undefined = root
  for (const i of mark.path) current = current?.childNodes[i]
  if (current && current.parentElement?.closest('.markdown,.bubble')) return lineRect(current, mark.offset)
}

/** Inspect only mounted nodes when the reader explicitly opens the menu. */
export function readingPosition(frame: HTMLElement): Position | undefined {
  const view = frame.getBoundingClientRect()
  if (!view.height) return
  const latest = frame.scrollHeight - frame.scrollTop - frame.clientHeight <= 12
  const y = latest
    ? view.bottom - Math.min(68, view.height * 0.2)
    : view.top + Math.min(86, view.height * 0.24)
  let best: HTMLElement | undefined
  let distance = Infinity
  for (const element of nodes(frame)) {
    const rect = element.getBoundingClientRect()
    if (!rect.height || rect.bottom <= view.top || rect.top >= view.bottom) continue
    const diff = Math.max(0, rect.top - y, y - rect.bottom)
    if (diff < distance) {
      distance = diff
      best = element
    }
    if (!distance) break
  }
  const id = best?.dataset.lyTurnId
  if (best && id)
    return { id, top: best.getBoundingClientRect().top - view.top, caret: caret(best, view, y) }
}

function part(root: HTMLElement, to: Destination) {
  if (to.part === 'files') return root.querySelectorAll<HTMLElement>('.ly-file-set')[to.index]
  if (to.part === 'artifact') return root.querySelectorAll<HTMLElement>('.ly-chat-output')[to.index]
  if (to.part === 'problem')
    return root.querySelector<HTMLElement>('.ly-turn-problem,:scope > .alert-panel,:scope > [role=status]')
  return root
}

/** Let ThreadView mount the requested page and finish its own centring
 * first. Correct late markdown / file heights briefly, never indefinitely.
 * Reader input cancels the correction before the next frame. */
export function place(frame: HTMLElement, move: Move, missing: () => void) {
  const key = destinationId(move)
  let raf = 0,
    done = false,
    reached = false
  let highlight: HTMLElement | undefined
  const list = frame.querySelector<HTMLElement>('.message-inner')
  const queue = () => {
    if (!raf && !done) raf = requestAnimationFrame(align)
  }
  const resize = new ResizeObserver(queue)
  const content = new MutationObserver(queue)
  function stop() {
    if (done) return
    done = true
    resize.disconnect()
    content.disconnect()
    window.clearTimeout(deadline)
    cancelAnimationFrame(raf)
    highlight?.removeAttribute('data-ly-turn-spot')
    for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown'])
      document.removeEventListener(type, stop, true)
  }
  function align() {
    raf = 0
    if (done || !frame.isConnected || !frame.clientHeight) return
    const root = find(frame, key)
    if (!root) return
    const view = frame.getBoundingClientRect()
    const target = move.to ? part(root, move.to) : undefined
    let top = move.restore?.top ?? Math.min(22, view.height * 0.09)
    let rect = (target ?? root).getBoundingClientRect()
    if (move.restore?.caret) {
      const text = resolve(root, move.restore.caret)
      if (text) {
        top = move.restore.caret.top
        rect = text
      }
    }
    if (!rect.height) return
    const delta = rect.top - view.top - top
    if (Math.abs(delta) > 0.75) frame.scrollTop += delta
    if (move.restore || target || move.to?.part === 'problem') reached = true
    if (target && target !== root && target !== highlight) {
      highlight?.removeAttribute('data-ly-turn-spot')
      highlight = target
      target.setAttribute('data-ly-turn-spot', '')
    }
  }
  const deadline = window.setTimeout(() => {
    if (!reached && !done && frame.isConnected && frame.clientHeight) missing()
    stop()
  }, 1700)
  for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown'])
    document.addEventListener(type, stop, { capture: true, passive: true })
  resize.observe(frame)
  if (list) resize.observe(list)
  content.observe(list || frame, { childList: true, subtree: true })
  queue()
  return stop
}

/** Keep a desktop drawer over the chat column only. On a phone the
 * application's existing sheet remains reachable above the soft keyboard. */
export function positionDialog(frame: HTMLElement, body: HTMLElement) {
  const dialog = body.closest('dialog')
  if (!dialog) return
  const measure = () => {
    const box = frame.getBoundingClientRect()
    const root = window.visualViewport
    const w = Math.min(innerWidth, root?.width ?? innerWidth)
    const h = Math.min(innerHeight, root?.height ?? innerHeight)
    const narrow = w <= 700 || box.width < 305
    const side = Math.min(436, box.width - 18)
    const low = Math.min(h - 10, box.bottom - 3)
    const high = Math.max(10, box.top + 3)
    const height = Math.max(265, Math.min(764, low - high))
    const detached = narrow || low - high < 265
    dialog.dataset.lyPlacement = detached ? 'sheet' : 'rail'
    dialog.style.setProperty(
      '--lyto-height',
      Math.max(170, detached ? Math.min(h - 14, 804) : height) + 'px',
    )
    if (!detached) {
      dialog.style.setProperty('--lyto-width', side + 'px')
      dialog.style.setProperty(
        '--lyto-left',
        Math.max(8, Math.min(w - side - 8, box.right - side - 9)) + 'px',
      )
      dialog.style.setProperty('--lyto-top', Math.max(8, low - height) + 'px')
    }
  }
  const observer = new ResizeObserver(measure)
  observer.observe(frame)
  window.addEventListener('resize', measure)
  window.visualViewport?.addEventListener('resize', measure)
  measure()
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', measure)
    window.visualViewport?.removeEventListener('resize', measure)
  }
}
