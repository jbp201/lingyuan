import type { Ink, Mask, Point, ScanBook, ScanMark, ScanPage } from './contract'
import { clamp } from './geometry'

export function masks(marks?: ScanMark[]) {
  return marks?.filter((mark) => mark.kind === 'mask') ?? []
}
export function masked(page: ScanPage) {
  return !!page.marks?.some((mark) => mark.kind === 'mask')
}

export function outputTitle(book: ScanBook) {
  return book.pages.some(masked) ? '已遮挡扫描件' : book.title.trim() || '随手扫描'
}

// Never offer OCR text from before the current redactions, including after a reload.
export function pageText(page: ScanPage) {
  if (masked(page) && (!page.maskRevision || page.textMask !== page.maskRevision)) return ''
  return page.text
}

export function masksChanged(page: ScanPage, marks: ScanMark[]) {
  return JSON.stringify(masks(page.marks)) !== JSON.stringify(masks(marks))
}
export function withMarks(page: ScanPage, marks: ScanMark[]): ScanPage {
  const reset = masksChanged(page, marks)
  return {
    ...page,
    marks: marks.length ? marks : undefined,
    markRevision: marks.length ? crypto.randomUUID() : undefined,
    ...(reset
      ? {
          text: '',
          edited: false,
          textFor: undefined,
          textMask: undefined,
          maskRevision: masks(marks).length ? crypto.randomUUID() : undefined,
        }
      : {}),
  }
}

export function rectangle(a: Point, b: Point): Mask {
  return {
    kind: 'mask',
    from: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
    to: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
  }
}

/** Cover edge pixels too. Always replace the color channels, never blur or lower opacity. */
export function maskBox({ from, to }: Mask, width: number, height: number) {
  return {
    left: Math.max(0, Math.floor(from.x * width) - 1),
    top: Math.max(0, Math.floor(from.y * height) - 1),
    right: Math.min(width, Math.ceil(to.x * width) + 1),
    bottom: Math.min(height, Math.ceil(to.y * height) + 1),
  }
}

function drawInk(ctx: CanvasRenderingContext2D, ink: Ink) {
  const { width, height } = ctx.canvas
  const size = Math.max(1, ink.width * Math.min(width, height))
  const points = ink.points
  const first = points[0]
  if (!first) return
  ctx.strokeStyle = ctx.fillStyle = ink.color
  ctx.lineWidth = size
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.beginPath()
  if (points.length === 1) {
    ctx.arc(first.x * width, first.y * height, size / 2, 0, Math.PI * 2)
    ctx.fill()
  } else {
    ctx.moveTo(first.x * width, first.y * height)
    for (const p of points.slice(1)) ctx.lineTo(p.x * width, p.y * height)
    ctx.stroke()
  }
}

export function paintMarks(ctx: CanvasRenderingContext2D, marks: ScanMark[]) {
  const { width, height } = ctx.canvas
  ctx.save()
  ctx.resetTransform()
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  for (const mark of marks) if (mark.kind === 'ink') drawInk(ctx, mark)
  ctx.fillStyle = '#000'
  for (const mark of masks(marks)) {
    const { left, top, right, bottom } = maskBox(mark, width, height)
    ctx.fillRect(left, top, right - left, bottom - top)
  }
  ctx.restore()
}

// Test the actual line segments so a fast pen stroke can be erased between two input events.
function hitsInk(mark: Ink, at: Point, width: number, height: number) {
  const tolerance = 9 + (mark.width * Math.min(width, height)) / 2
  return mark.points.some((to, i) => {
    const from = mark.points[Math.max(0, i - 1)]
    const x = (at.x - from.x) * width,
      y = (at.y - from.y) * height
    const dx = (to.x - from.x) * width,
      dy = (to.y - from.y) * height
    const t = clamp((dx * x + dy * y) / (dx * dx + dy * dy || 1), 0, 1)
    return Math.hypot(x - t * dx, y - t * dy) <= tolerance
  })
}

export function hitMark(marks: ScanMark[], at: Point, width: number, height: number) {
  const mask = marks.findLastIndex(
    (m) => m.kind === 'mask' && m.from.x <= at.x && m.to.x >= at.x && m.from.y <= at.y && m.to.y >= at.y,
  )
  if (mask >= 0) return mask
  return marks.findLastIndex((m) => m.kind === 'ink' && hitsInk(m, at, width, height))
}
