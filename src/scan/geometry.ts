import type { Adjustment, Point, Quad, Rotation, ScanPage } from './contract'

export const entire = (): Quad => [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
]
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}
export function cross(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}
export function polygonArea(points: Point[]) {
  let area = 0
  for (let i = 1; i + 1 < points.length; i++) area += cross(points[0], points[i], points[i + 1])
  return area / 2
}

export function usable(points: Quad) {
  // Clockwise in image coordinates. Require convexity so the homography cannot fold the page.
  return (
    points.every(
      (p, i) =>
        p.x >= 0 &&
        p.x <= 1 &&
        p.y >= 0 &&
        p.y <= 1 &&
        distance(p, points[(i + 1) % 4]) > 0.024 &&
        cross(p, points[(i + 1) % 4], points[(i + 2) % 4]) > 0.001,
    ) && polygonArea(points) > 0.008
  )
}

export function moveCorner(points: Quad, index: number, at: Point): Quad {
  const next: Quad = [...points]
  next[index] = { x: clamp(at.x, 0, 1), y: clamp(at.y, 0, 1) }
  return usable(next) ? next : points
}

export function turn(points: Quad): Quad {
  const clockwise = (p: Point) => ({ x: 1 - p.y, y: p.x })
  return [clockwise(points[3]), clockwise(points[0]), clockwise(points[1]), clockwise(points[2])]
}

export function rotate(points: Quad, times: Rotation) {
  let next = points
  for (let i = 0; i < times; i++) next = turn(next)
  return next
}

export function rotated(page: Adjustment): Adjustment {
  const turns: Rotation[] = [1, 2, 3, 0]
  return { filter: page.filter, rotation: turns[page.rotation], corners: turn(page.corners) }
}
export function oriented(page: Pick<ScanPage, 'width' | 'height' | 'rotation'>) {
  return page.rotation % 2
    ? { width: page.height, height: page.width }
    : { width: page.width, height: page.height }
}
export function imageVersion({
  corners,
  rotation,
  filter,
  markRevision,
}: Adjustment & Pick<ScanPage, 'markRevision'>) {
  const image = JSON.stringify([rotation, filter, corners.map((p) => [p.x, p.y])], (_, v) =>
    typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v,
  )
  return markRevision ? image + '#' + markRevision : image
}
export function outdated(page: ScanPage) {
  return Boolean(page.text && page.textFor && imageVersion(page) !== page.textFor)
}

export function shape(width: number, height: number, points: Quad) {
  const [a, b, c, d] = points.map(({ x, y }) => ({ x: x * width, y: y * height }))
  const w = Math.max(distance(a, b), distance(d, c))
  const h = Math.max(distance(a, d), distance(b, c))
  const scale = Math.min(1, Math.sqrt((width * height) / (w * h)))
  return { width: Math.max(2, Math.round(w * scale)), height: Math.max(2, Math.round(h * scale)) }
}

/** Inverse mapping from the destination unit square into the four source corners. */
export function perspective([a, b, c, d]: Quad) {
  const x1 = b.x - c.x,
    x2 = d.x - c.x,
    x3 = a.x - b.x + c.x - d.x
  const y1 = b.y - c.y,
    y2 = d.y - c.y,
    y3 = a.y - b.y + c.y - d.y
  const det = x1 * y2 - x2 * y1
  if (Math.abs(det) < 1e-8) throw new Error('四角过于接近，请重新调整边界。')
  const g = (x3 * y2 - x2 * y3) / det
  const h = (x1 * y3 - x3 * y1) / det
  return {
    ax: b.x - a.x + g * b.x,
    bx: d.x - a.x + h * d.x,
    cx: a.x,
    ay: b.y - a.y + g * b.y,
    by: d.y - a.y + h * d.y,
    cy: a.y,
    g,
    h,
  }
}
