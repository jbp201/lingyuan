import { pause } from './model'
export type Band = { l: number; r: number; t: number; b: number }
export type Deltas = { bands: Band[]; count: number; total: number; w: number; h: number }
export const thresholds = { normal: 20, exact: 1, strong: 64 }
export type Sensitivity = keyof typeof thresholds

/** Pixels share the PDF viewport's upper-left corner and physical scale.
 * Compare in strips, so the working buffers do not duplicate both pages. */
export async function difference(
  left: HTMLCanvasElement,
  right: HTMLCanvasElement,
  out: HTMLCanvasElement,
  threshold: number,
  signal: AbortSignal,
): Promise<Deltas> {
  const w = Math.max(left.width, right.width),
    h = Math.max(left.height, right.height)
  out.width = w
  out.height = h
  const target = out.getContext('2d', { alpha: false })!
  const bands: Band[] = []
  let count = 0
  const gap = Math.max(4, Math.round(h / 145))
  for (let top = 0; top < h; top += 96) {
    signal.throwIfAborted()
    const rows = Math.min(96, h - top)
    // getImageData outside a canvas yields transparent black. Pad to
    // opaque white for comparing different trim sizes without stretching.
    const a = left.getContext('2d')!.getImageData(0, top, w, rows).data
    const current = right.getContext('2d')!.getImageData(0, top, w, rows)
    const b = current.data
    let p = 0
    for (let y = top; y < top + rows; y++) {
      let x1 = w,
        x2 = -1
      for (let x = 0; x < w; x++, p += 4) {
        if (!a[p + 3]) a[p] = a[p + 1] = a[p + 2] = 255
        if (!b[p + 3]) b[p] = b[p + 1] = b[p + 2] = b[p + 3] = 255
        const delta = Math.max(
          Math.abs(a[p] - b[p]),
          Math.abs(a[p + 1] - b[p + 1]),
          Math.abs(a[p + 2] - b[p + 2]),
        )
        const old = (a[p] * 3 + a[p + 1] * 6 + a[p + 2]) / 10
        const next = (b[p] * 3 + b[p + 1] * 6 + b[p + 2]) / 10
        if (delta >= threshold) {
          count++
          x1 = Math.min(x1, x)
          x2 = x
          if (Math.abs(old - next) < delta * 0.24) {
            b[p] = 145
            b[p + 1] = 85
            b[p + 2] = 20
          } else if (old < next) {
            b[p] = 214
            b[p + 1] = 76
            b[p + 2] = 24
          } else {
            b[p] = 0
            b[p + 1] = 103
            b[p + 2] = 153
          }
        } else b[p] = b[p + 1] = b[p + 2] = Math.round(164 + next * 0.357)
      }
      if (x1 > x2) continue
      const last = bands.at(-1)
      if (last && y - last.b <= gap) {
        last.l = Math.min(last.l, x1)
        last.r = Math.max(last.r, x2)
        last.b = y
      } else bands.push({ l: x1, t: y, r: x2, b: y })
    }
    target.putImageData(current, 0, top)
    if (top % 384 === 0) await pause(signal)
  }
  return { bands, count, total: w * h, w, h }
}
export function fraction(delta: Deltas) {
  if (!delta.count) return '0%'
  const pct = (delta.count * 100) / delta.total
  return pct < 0.01 ? '小于 0.01%' : Number(pct.toFixed(2)) + '%'
}
