import { mask, width, type Cover, type Paper } from './model'
import { edge, type Layout } from './layout'
import { family, measure, maskWidth, type Fill, type Ink, type Operation } from './type'

type Palette = Record<Ink | Fill, string> & { band: string; brand: string; glint: string; bright: string }
export const palettes: Record<Paper, Palette> = {
  jade: {
    sheet: '#FBFDFB',
    text: '#152F2D',
    quiet: '#516E68',
    strong: '#07655A',
    label: '#204E45',
    tint: '#E6F2EC',
    question: '#DAEEE5',
    rule: '#C5DAD3',
    head: '#16584F',
    headText: '#FFFFFF',
    code: '#122D2D',
    codeBar: '#234644',
    codeText: '#F3FFFA',
    codeDim: '#9DCDC2',
    band: '#103B34',
    brand: '#F7FFF9',
    glint: '#91F4D6',
    bright: '#397F71',
  },
  linen: {
    sheet: '#FCF6E8',
    text: '#332D23',
    quiet: '#75664D',
    strong: '#934A27',
    label: '#634129',
    tint: '#F4E9D1',
    question: '#F4E9D1',
    rule: '#DFCFAC',
    head: '#66482D',
    headText: '#FFF8E8',
    code: '#F0E6D2',
    codeBar: '#E8DABC',
    codeText: '#39301E',
    codeDim: '#755633',
    band: '#FCF6E8',
    brand: '#2E3B31',
    glint: '#AF5B30',
    bright: '#DDC39A',
  },
  night: {
    sheet: '#0C2425',
    text: '#E9F5F0',
    quiet: '#ACCAC3',
    strong: '#97E5CD',
    label: '#D3EDE4',
    tint: '#183737',
    question: '#20413F',
    rule: '#345954',
    head: '#95E3CB',
    headText: '#102D2A',
    code: '#07191B',
    codeBar: '#153233',
    codeText: '#E8F9EF',
    codeDim: '#8FC7BA',
    band: '#0A1E21',
    brand: '#EEFDF5',
    glint: '#8FF1CD',
    bright: '#2E615B',
  },
}

type Context = CanvasRenderingContext2D
const tau = Math.PI * 2
function rect(ctx: Context, x: number, y: number, w: number, h: number, ink: string, r = 0) {
  ctx.fillStyle = ink
  if (!r) {
    ctx.fillRect(x, y, w, h)
    return
  }
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
  ctx.fill()
}
function dot(ctx: Context, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, tau)
  ctx.fill()
}
function path(ctx: Context, d: string, color: string, w = 0) {
  const p = new Path2D(d)
  if (w) {
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.stroke(p)
  } else {
    ctx.fillStyle = color
    ctx.fill(p)
  }
}

/** The app's own public/lingyuan.svg mark is kept as vector paths. This
 * makes canvas export independent of remote images and DOM screenshots. */
function mark(ctx: Context, x: number, y: number, size: number, stamp = false) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 100, size / 100)
  rect(ctx, 0, 0, 100, 100, stamp ? '#964D2C' : '#102C28', stamp ? 12 : 25)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  path(
    ctx,
    'M41 30.5h27 M23.5 49c14.8-5.2 27.2-5.8 43.7-5.4 6.8.2 10.4-1.2 13.4-5.1 M45 45c-1.7 14.8-8 24.8-19.7 28.7 M61 45 56.4 64c-2.1 9.2 2.8 12.1 9.9 11.2 6.6-.8 10.5-5.8 12.6-10.8',
    '#FFFFFF',
    7.8,
  )
  path(
    ctx,
    'M27 17c1.8 7.5 4.1 10.2 11.5 12.1-7.4 1.9-9.7 4.1-11.5 11.8-2-7.6-4.2-9.9-11.6-11.8C23 27.2 25 24.6 27 17Z',
    stamp ? '#FFDAA5' : '#96F8E2',
  )
  ctx.restore()
}
function sparkle(ctx: Context, x: number, y: number, r: number, ink: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(r, r)
  path(ctx, 'M0-1Q.13-.13 1 0Q.13.13 0 1Q-.13.13-1 0Q-.13-.13 0-1Z', ink)
  ctx.restore()
}
function belt(ctx: Context, paper: Paper, p: Palette) {
  rect(ctx, 0, 0, width, 128, p.band)
  ctx.save()
  ctx.beginPath()
  ctx.rect(440, 0, width - 440, 128)
  ctx.clip()
  if (paper === 'jade') {
    for (let i = 0; i < 11; i++) {
      const j = i * 12
      path(
        ctx,
        `M470 ${146 + j} C652 ${132 + j} 628 ${-68 + j} 895 ${-47 + j} S1110 ${150 + j} 1250 ${69 + j}`,
        i === 5 ? '#62C5A7' : p.bright,
        i === 5 ? 3 : 1.3,
      )
    }
    sparkle(ctx, 847, 60, 33, p.glint)
    sparkle(ctx, 934, 28, 10, p.glint)
    dot(ctx, 752, 98, 4, p.glint)
  } else if (paper === 'linen') {
    dot(ctx, 867, 72, 39, '#E4A367')
    path(ctx, 'M494 138 Q633 86 675 102 Q725 90 773 58 Q802 36 899 97 Q990 36 1104 82 V146Z', '#E9D7B3')
    path(ctx, 'M540 146 Q731 74 772 89 Q812 90 855 110 Q920 56 960 72 T1162 104V146Z', '#C5C7A3')
    path(ctx, 'M655 143 Q870 132 925 95 T1107 83V146Z', '#82987D')
    path(ctx, 'M505 105 Q647 70 674 83 T786 77 M674 54 Q725 34 765 43', p.bright, 2)
  } else {
    for (let i = 0; i < 5; i++) {
      ctx.strokeStyle = i === 1 ? '#6DAE9D' : p.bright
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.ellipse(863, 85, 85 + i * 44, 41 + i * 18, -0.29, 0, tau)
      ctx.stroke()
    }
    for (const [x, y, r] of [
      [676, 46, 4],
      [782, 88, 6],
      [923, 34, 6],
      [1046, 84, 4],
      [577, 97, 3],
      [635, 17, 2],
    ])
      dot(ctx, x, y, r, p.glint)
    sparkle(ctx, 868, 76, 26, p.glint)
    sparkle(ctx, 723, 21, 11, '#F6D896')
  }
  ctx.restore()
  if (paper === 'linen') {
    rect(ctx, edge, 128, width - 2 * edge, 2, p.bright)
    rect(ctx, edge, 134, width - 2 * edge, 1, p.bright)
  }
  mark(ctx, edge, 30, 68, paper === 'linen')
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.font = family(paper, { size: 40, bold: true })
  ctx.fillStyle = p.brand
  ctx.fillText('灵元', 151, 65)
  rect(ctx, 256, 48, 2, 34, p.bright)
  ctx.font = family(paper, { size: 30 })
  ctx.fillStyle = paper === 'linen' ? p.quiet : p.glint
  ctx.fillText('对话摘录', 284, 66)
}
function footer(ctx: Context, p: Palette, height: number, layout: Layout, index: number) {
  const y = height - 75
  rect(ctx, edge, y, width - 2 * edge, 2, p.rule)
  const markY = y + 34
  sparkle(ctx, edge + 11, markY, 12, p.strong)
  const caption = [layout.edited && '文字经编辑', layout.partial && '含未完成的回复']
    .filter(Boolean)
    .join(' · ')
  if (caption) {
    ctx.font = family(layout.style.paper, { size: 25 })
    ctx.fillStyle = p.quiet
    ctx.textAlign = 'left'
    ctx.fillText(caption, edge + 37, markY)
  } else {
    for (let i = 0; i < 3; i++)
      rect(ctx, edge + 38 + 38 * i, markY - 2, 27, 4, i === 0 ? p.strong : p.rule, 2)
  }
  ctx.font = family(layout.style.paper, { size: 25, mono: true })
  ctx.textAlign = 'right'
  ctx.fillStyle = p.quiet
  const number = (n: number) => String(n).padStart(2, '0')
  ctx.fillText(number(index + 1) + ' / ' + number(layout.pages.length), width - edge, markY)
  ctx.textAlign = 'left'
}
function drawLine(ctx: Context, paper: Paper, p: Palette, op: Extract<Operation, { kind: 'line' }>) {
  const { face, text, color } = op
  ctx.font = family(paper, face)
  const width = measure(ctx, text, face)
  let x = op.right ? op.x + Math.max(0, op.w - width) : op.x
  const spans = text.split(mask)
  for (const [i, span] of spans.entries()) {
    if (i) {
      const w = maskWidth(face)
      rect(ctx, x + 3, op.center - face.size * 0.34, w - 6, face.size * 0.72, p[color], 5)
      x += w
    }
    if (!span) continue
    ctx.fillStyle = p[color]
    ctx.fillText(span, x, op.center, Math.max(1, op.x + op.w - x))
    x += ctx.measureText(span).width
  }
}

/** The final bitmap is also the preview. No transcript or layout metadata
 * is serialized into the image. Fit checks happen before export. */
export async function render(layout: Layout, index: number, signal: AbortSignal, covers: Cover[] = []) {
  signal.throwIfAborted()
  const page = layout.pages[index]
  if (!page) throw Error('没有找到这一页。')
  const { paper } = layout.style
  const p = palettes[paper]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = page.height
  try {
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw Error('无法分配画布，请改用较短的分页图。')
    rect(ctx, 0, 0, width, page.height, p.sheet)
    belt(ctx, paper, p)
    for (const op of page.draw) {
      if (op.kind === 'line') drawLine(ctx, paper, p, op)
      else rect(ctx, op.x, op.y, op.w, op.h, p[op.color], op.radius)
    }
    footer(ctx, p, page.height, layout, index)
    // Opaque, integer-aligned pixels are baked into the only image
    // handed to save, clipboard, ZIP and system share.
    for (const item of covers) {
      if (item.page !== index) continue
      if (
        ![item.x, item.y, item.w, item.h].every(Number.isInteger) ||
        item.x < 0 ||
        item.y < 0 ||
        item.w < 1 ||
        item.h < 1 ||
        item.x + item.w > width ||
        item.y + item.h > page.height
      )
        throw Error('画框位置有误，请重新核对遮盖。')
      rect(ctx, item.x, item.y, item.w, item.h, p.text)
    }
    signal.throwIfAborted()
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((v) => {
        if (!v || !v.size || v.type !== 'image/png') reject(Error('图片生成失败，请选择分页图或减少内容。'))
        else resolve(v)
      }, 'image/png'),
    )
    signal.throwIfAborted()
    return blob
  } finally {
    canvas.width = canvas.height = 1
  }
}
