type Position = { top: number; bottom: boolean }
type Reading = Position & { after: number; start: number; end: number; width: number }

/** The enlarged field may clamp the original scroll offset to its new end.
 * That clamp is not a request to jump to the last line when we fold back. */
export class DraftSize {
  private reading?: Reading
  private request?: Position & { height: number }
  private cancel?: (settle: boolean) => void
  private position?: () => void

  reset() {
    this.cancel?.(false)
    this.request = undefined
    this.reading = undefined
  }
  before(field: HTMLTextAreaElement, open: boolean, bottom: boolean) {
    const height = field.offsetHeight
    this.cancel?.(true)
    // The expanded field may add an internal scrollbar. Compare its outer
    // width so the scrollbar itself cannot invalidate the reading anchor.
    const { selectionStart: start, selectionEnd: end, scrollTop: top, offsetWidth: width } = field
    const old = this.reading
    const unchanged =
      !open &&
      old &&
      Math.abs(old.after - top) < 1 &&
      old.start === start &&
      old.end === end &&
      old.width === width
    this.request = { height, top: unchanged ? old.top : top, bottom: unchanged ? old.bottom : bottom }
    this.reading = open ? { top, bottom, start, end, width, after: top } : undefined
  }
  // ResizeObserver sees the animation too. During it only keep the visible
  // text anchored. Never shrink to 1px or remeasure the surrounding dock.
  animating() {
    if (!this.position) return false
    this.position()
    return true
  }
  after(field: HTMLTextAreaElement) {
    const previous = this.request
    this.request = undefined
    if (!previous) return false
    const place = () => {
      field.scrollTop = previous.bottom ? field.scrollHeight : previous.top
    }
    place()
    if (this.reading) this.reading.after = field.scrollTop
    const height = field.offsetHeight
    if (
      Math.abs(height - previous.height) < 2 ||
      !field.animate ||
      document.documentElement.hasAttribute('data-quiet') ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return true

    const animation = field.animate(
      [previous.height, height].map((px) => ({ height: px + 'px', maxHeight: px + 'px' })),
      { duration: 150, easing: 'cubic-bezier(0.2, 0.72, 0.27, 1)' },
    )
    const events = new AbortController()
    const cancel = (settle: boolean) => {
      if (this.cancel !== cancel) return
      this.cancel = undefined
      this.position = undefined
      events.abort()
      animation.cancel()
      if (settle) place()
    }
    this.cancel = cancel
    this.position = place
    animation.onfinish = () => cancel(true)
    animation.oncancel = () => cancel(false)
    for (const type of ['wheel', 'pointerdown', 'keydown', 'beforeinput', 'compositionstart'])
      field.addEventListener(type, () => cancel(true), { passive: true, signal: events.signal })
    return true
  }
}
