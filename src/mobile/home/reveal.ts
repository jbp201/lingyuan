import { ui, useData, useStoreStatus, useUI } from '../../core/app'
import { useHub } from '../../sync/coordinator'

// The entry may contain several screens of text above the live form. This
// adjustment belongs to one explicit home navigation, never ordinary visits.
export function revealRequest(entry: string, focus: string | undefined, valid: () => boolean) {
  const thread = ui().thread
  const events = [
    'pointerdown',
    'touchstart',
    'wheel',
    'keydown',
    'visibilitychange',
    'lingyuan:scope-leave',
    'lingyuan:sign-out',
    'lingyuan:back',
  ]
  let stopped = false,
    frame = 0
  const resize = new ResizeObserver(queue)
  const mounted = new MutationObserver(queue)
  const deadline = window.setTimeout(stop, 1500)
  const off = [
    useUI.subscribe(route),
    useData.subscribe(check),
    useHub.subscribe(check),
    useStoreStatus.subscribe(check),
  ]
  function stop() {
    if (stopped) return
    stopped = true
    off.forEach((fn) => fn())
    mounted.disconnect()
    resize.disconnect()
    window.clearTimeout(deadline)
    cancelAnimationFrame(frame)
    for (const event of events) window.removeEventListener(event, stop, true)
  }
  function route() {
    const s = ui()
    if (
      s.page !== 'thread' ||
      s.thread !== thread ||
      s.focusEntry !== focus ||
      s.sidebar ||
      s.search ||
      s.activeDialog
    )
      stop()
  }
  function check() {
    if (!valid()) stop()
  }
  function queue() {
    if (!stopped && !frame) frame = requestAnimationFrame(align)
  }
  function align() {
    frame = 0
    route()
    if (stopped || document.hidden || document.querySelector('dialog[open]')) return stop()
    const list = document.querySelector<HTMLElement>('.thread-view .message-inner')
    const viewport = list?.parentElement
    const row = list?.querySelector<HTMLElement>('[data-ly-turn-id="' + CSS.escape(entry) + '"]')
    const panel = row?.querySelector<HTMLElement>('.ly-question, .approval')
    if (!list || !viewport || !row || !panel) return
    mounted.disconnect()
    for (const block of [list, viewport, row, panel]) resize.observe(block)
    const view = viewport.getBoundingClientRect()
    const box = panel.getBoundingClientRect()
    if (!view.height || !box.height || (box.top >= view.top && box.bottom <= view.bottom)) return
    // If just the margins overflow, fit the actual heading and controls.
    // For a long form start at its summary so nothing is silently skipped.
    const heading = panel.querySelector('h3, strong')?.getBoundingClientRect()
    const action = panel.querySelector('.btn.primary')?.getBoundingClientRect()
    const content =
      heading && action && box.height > view.height && action.bottom - heading.top <= view.height
        ? { top: heading.top, height: action.bottom - heading.top }
        : box
    const inset = content.height > view.height ? 8 : Math.min(16, (view.height - content.height) / 2)
    const delta = content.top - view.top - inset
    if (Math.abs(delta) > 1) viewport.scrollTop += delta
  }
  for (const event of events) window.addEventListener(event, stop, { capture: true, passive: true })
  mounted.observe(document.querySelector('.page-content') || document.body, {
    childList: true,
    subtree: true,
  })
  queue()
}
