import type { Point, Quad, Raster } from './contract'
import { clamp, cross, polygonArea, usable } from './geometry'

function percentile(histogram: Uint32Array, at: number) {
  for (let i = 0; i < histogram.length; i++) {
    at -= histogram[i]
    if (at <= 0) return i
  }
  return 255
}

function hull(points: Point[]) {
  points.sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (list: Point[]) => {
    const result: Point[] = []
    for (const p of list) {
      while (result.length > 1 && cross(result[result.length - 2], result[result.length - 1], p) <= 0)
        result.pop()
      result.push(p)
    }
    result.pop()
    return result
  }
  const before = half(points)
  return before.concat(half(points.reverse()))
}

function rectangle(points: Point[], width: number, height: number): Quad | undefined {
  const outline = hull(points)
  if (outline.length < 4) return
  const shellArea = polygonArea(outline)
  // Merge small contour deviations first, retaining the four strongest corner turns.
  while (outline.length > 4) {
    let remove = 0
    let loss = Infinity
    const n = outline.length
    for (let i = 0; i < n; i++) {
      const area = cross(outline[(i + n - 1) % n], outline[i], outline[(i + 1) % n])
      if (area < loss) {
        loss = area
        remove = i
      }
    }
    outline.splice(remove, 1)
  }
  if (polygonArea(outline) < shellArea * 0.91) return
  const first = outline.reduce(
    (start, p, i) => (p.x + p.y < outline[start].x + outline[start].y ? i : start),
    0,
  )
  const around = (i: number) => outline[(first + i) % 4]
  const centerX = outline.reduce((n, p) => n + p.x, 0) / 4
  const centerY = outline.reduce((n, p) => n + p.y, 0) / 4
  const expand = (p: Point) => ({
    x: clamp((p.x + 0.5 + Math.sign(p.x - centerX) * 0.15) / width, 0, 1),
    y: clamp((p.y + 0.5 + Math.sign(p.y - centerY) * 0.15) / height, 0, 1),
  })
  const quad: Quad = [expand(around(0)), expand(around(1)), expand(around(2)), expand(around(3))]
  const area = polygonArea(quad)
  if (usable(quad) && area > 0.16 && area < 0.965) return quad
}

/** Detect a light sheet on a contrasting surface. If the evidence is weak, preserve the full image. */
export function detectPaper({ pixels, width, height }: Raster): Quad | undefined {
  if (width < 35 || height < 35) return
  const size = width * height
  const tones = new Uint8Array(size)
  const all = new Uint32Array(256)
  const rim = new Uint32Array(256)
  let rimSize = 0
  const edge = Math.max(2, Math.floor(Math.min(width, height) * 0.024))
  for (let p = 0; p < size; p++) {
    const i = p * 4
    const red = pixels[i],
      green = pixels[i + 1],
      blue = pixels[i + 2]
    const amount = Math.max(red, green, blue) - Math.min(red, green, blue)
    const tone = clamp(Math.round(red * 0.3 + green * 0.59 + blue * 0.11 - amount * 0.2), 0, 255)
    tones[p] = tone
    all[tone]++
    const x = p % width,
      y = Math.floor(p / width)
    if (x < edge || x >= width - edge || y < edge || y >= height - edge) {
      rim[tone]++
      rimSize++
    }
  }
  const outside = percentile(rim, rimSize * 0.55)
  const paper = percentile(all, size * 0.84)
  if (paper < 115 || paper - outside < 35) return
  const threshold = Math.round(outside + (paper - outside) * 0.52)
  const queue = new Int32Array(size)
  let best: Quad | undefined
  let largest = size * 0.11
  for (let seed = 0; seed < size; seed++) {
    if (tones[seed] < threshold) continue
    let length = 1
    queue[0] = seed
    tones[seed] = 0
    function add(index: number) {
      if (tones[index] >= threshold) {
        tones[index] = 0
        queue[length++] = index
      }
    }
    for (let i = 0; i < length; i++) {
      const p = queue[i],
        x = p % width
      if (x > 0) add(p - 1)
      if (x + 1 < width) add(p + 1)
      if (p >= width) add(p - width)
      if (p + width < size) add(p + width)
    }
    if (length < largest) continue
    const left = new Int32Array(height).fill(width)
    const right = new Int32Array(height).fill(-1)
    for (let i = 0; i < length; i++) {
      const p = queue[i],
        x = p % width,
        y = Math.floor(p / width)
      left[y] = Math.min(left[y], x)
      right[y] = Math.max(right[y], x)
    }
    const contour: Point[] = []
    for (let y = 0; y < height; y++) {
      if (right[y] >= 0) contour.push({ x: left[y], y }, { x: right[y], y })
    }
    const quad = rectangle(contour, width, height)
    if (quad && length / (polygonArea(quad) * size) > 0.55) {
      best = quad
      largest = length
    }
  }
  return best
}
