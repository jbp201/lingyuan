export type Range = { start: number; end: number }
export const limit = 3600
export function clock(value: string | null): number | undefined {
  if (!value) return
  const time = value.trim()
  const match = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(ms|s|min|h)?$/.exec(time)
  if (match) {
    const seconds =
      Number(match[1] + match[2]) *
      (match[3] === 'ms' ? 0.001 : match[3] === 'min' ? 60 : match[3] === 'h' ? 3600 : 1)
    if (Number.isFinite(seconds)) return seconds
    return
  }
  const full = /^([+-]?)(?:(\d+):)?([0-5]\d):([0-5]\d(?:\.\d+)?)$/.exec(time)
  if (full) {
    const seconds = Number(full[2] || 0) * 3600 + Number(full[3]) * 60 + Number(full[4])
    if (Number.isFinite(seconds)) return full[1] === '-' ? -seconds : seconds
  }
}

// Suggest a useful sample interval, not the duration of the entire movie.
// Include explicit delays and repeats. For an unbounded effect use one cycle.
export function interval(root: SVGSVGElement): Range {
  let first = Infinity,
    last = 0
  function include(start: number, duration: number) {
    if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0) return
    const from = Math.max(0, start),
      to = Math.max(start + duration, duration)
    if (from >= limit) return
    first = Math.min(first, from)
    last = Math.max(last, Math.min(limit, to))
  }
  for (const el of root.querySelectorAll('animate,animateMotion,animateTransform,set')) {
    const dur = clock(el.getAttribute('dur'))
    const repeat = Number(el.getAttribute('repeatCount'))
    const length =
      clock(el.getAttribute('repeatDur')) ??
      (dur !== undefined ? dur * (Number.isFinite(repeat) && repeat > 0 ? repeat : 1) : undefined)
    const end = clock(el.getAttribute('end'))

    for (const begin of (el.getAttribute('begin') ?? '0').split(';')) {
      const from = clock(begin)
      if (from !== undefined)
        include(from, length ?? (end !== undefined ? end - from : el.localName === 'set' ? 1 : 0))
    }
  }
  for (const animation of root.ownerDocument.getAnimations()) {
    const timing = animation.effect?.getTiming()
    if (!timing || typeof timing.duration !== 'number') continue
    const count = timing.iterations ?? 1
    include((timing.delay ?? 0) / 1000, (timing.duration / 1000) * (Number.isFinite(count) ? count : 1))
  }
  if (first === Infinity || last <= first) return { start: 0, end: 10 }
  return {
    start: Math.max(0, Math.floor(first * 1000) / 1000),
    end: Math.min(limit, Math.max(0.01, Math.ceil(last * 1000) / 1000)),
  }
}
export const stamp = (seconds: number) => String(Number(seconds.toFixed(3)))
export function points(range: Range) {
  return [0, 0.27, 0.61, 1].map((f) => range.start + (range.end - range.start) * f)
}
