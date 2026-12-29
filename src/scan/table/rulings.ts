/** Axes include both outer edges. All grid coordinates use the displayed, corrected page. */
export type Grid = { x: number[]; y: number[] }
export type Axis = keyof Grid
export type Rect = { x0: number; y0: number; x1: number; y1: number }
export const limits = { x: 40, y: 160 }

interface Stroke {
  start: number
  end: number
  low: number
  high: number
}

// Project long, almost continuous runs, not general darkness. Text, checkmarks and minus
// signs should not count as grid lines. Merge adjacent runs to find the middle of each rule.
function strokes(pixels: Uint8Array, width: number, height: number, vertical: boolean) {
  const count = vertical ? width : height
  const size = vertical ? height : width
  const step = vertical ? width : 1
  const cross = vertical ? 1 : width
  const gap = Math.max(1, Math.round(size / 750))
  const minimum = Math.max(42, Math.ceil(size * 0.22))
  const lines: Stroke[] = []
  for (let i = 0; i < count; i++) {
    let start = -1,
      end = -1,
      hits = 0,
      longest = 0,
      from = 0,
      to = 0
    for (let j = 0, k = i * cross; j <= size; j++, k += step) {
      if (j < size && pixels[k]) {
        if (start < 0) start = j
        end = j
        hits++
      } else if (start >= 0 && (j === size || j - end > gap)) {
        const length = end + 1 - start
        if (length > longest && hits >= length * 0.78) {
          longest = length
          from = start
          to = end + 1
        }
        start = -1
        hits = 0
      }
    }
    if (longest < minimum) continue
    const last = lines.at(-1)
    if (last && i <= last.high + 2 && Math.min(to, last.end) - Math.max(from, last.start) > minimum / 2) {
      last.high = i + 1
      last.start = Math.min(last.start, from)
      last.end = Math.max(last.end, to)
    } else lines.push({ start: from, end: to, low: i, high: i + 1 })
  }
  const thin = lines.filter((l) => l.high - l.low <= Math.max(8, count * 0.017))
  if (thin.length < 2) return []
  // An underline in the heading must not become the first row of a separate table.
  const anchor = thin.reduce((a, b) => (a.end - a.start >= b.end - b.start ? a : b))
  return thin.filter(
    (l) =>
      Math.min(l.end, anchor.end) - Math.max(l.start, anchor.start) >= (anchor.end - anchor.start) * 0.46,
  )
}

const center = (line: Stroke) => (line.low + line.high) / 2
export function rulings(image: ImageData): Grid {
  const { width, height, data } = image
  const dark = new Uint8Array(width * height)
  const levels = new Uint32Array(256)
  for (let k = 0; k < data.length; k += 32) levels[data[k + 1]]++
  let paper = 255,
    sum = 0
  while (paper > 0 && sum < dark.length / 32) sum += levels[paper--]
  const threshold = Math.max(85, Math.min(219, paper - 43))
  for (let i = 0, j = 0; i < dark.length; i++, j += 4) {
    dark[i] = Number((data[j] + data[j + 1] * 2 + data[j + 2]) / 4 < threshold)
  }
  let x = strokes(dark, width, height, true)
  let y = strokes(dark, width, height, false)
  const crosses = (line: Stroke, opposite: Stroke[]) =>
    opposite.filter(
      (rule) =>
        center(rule) >= line.start - 5 &&
        center(rule) <= line.end + 5 &&
        center(line) >= rule.start - 5 &&
        center(line) <= rule.end + 5,
    ).length
  if (x.length >= 2 && y.length >= 2) {
    const vertical = x.filter((line) => crosses(line, y) >= 2)
    const horizontal = y.filter((line) => crosses(line, x) >= 2)
    if (vertical.length >= 2 && horizontal.length >= 2) {
      x = vertical
      y = horizontal
    }
  }
  if (x.length < 2 || y.length < 2) {
    if (x.length < 3) x = []
    if (y.length < 3) y = []
  }
  if (x.length > limits.x + 1 || y.length > limits.y + 1)
    throw new Error('表格太密，请先裁切到需要的几行或几列。')
  // A perspective correction leaves antialiased fragments around rules. Keep a small
  // margin around confirmed strokes and join short breaks at their outer intersections.
  const padding = Math.max(1, Math.min(4, Math.round(Math.min(width, height) * 0.0035)))
  function extent(line: Stroke, other: Stroke[], size: number) {
    const left = other[0]?.low,
      right = other.at(-1)?.high
    const from = left != null && line.start - left < size * 0.05 ? Math.min(left, line.start) : line.start
    const to = right != null && right - line.end < size * 0.05 ? Math.max(right, line.end) : line.end
    return [Math.max(0, from - padding), Math.min(size, to + padding)]
  }
  for (const line of x) {
    const first = Math.max(0, line.low - padding),
      last = Math.min(width, line.high + padding)
    const [start, end] = extent(line, y, height)
    for (let row = start; row < end; row++)
      data.fill(255, (row * width + first) * 4, (row * width + last) * 4)
  }
  for (const line of y) {
    const [start, end] = extent(line, x, width)
    for (let row = Math.max(0, line.low - padding); row < Math.min(height, line.high + padding); row++)
      data.fill(255, (row * width + start) * 4, (row * width + end) * 4)
  }
  // Suppress dark paper-edge seams only where the table is inside the page.
  if (x.length >= 2 && y.length >= 2) {
    if (y[0].low > padding) data.fill(255, 0, width * padding * 4)
    if (y[y.length - 1].high < height - padding) data.fill(255, (height - padding) * width * 4)
    for (let row = 0; row < height; row++) {
      const edge = row * width * 4
      if (x[0].low > padding) data.fill(255, edge, edge + padding * 4)
      if (x[x.length - 1].high < width - padding)
        data.fill(255, edge + (width - padding) * 4, edge + width * 4)
    }
  }
  return { x: x.map((l) => center(l) / width), y: y.map((l) => center(l) / height) }
}
