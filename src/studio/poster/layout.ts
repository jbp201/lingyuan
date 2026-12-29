import QRCode from 'qrcode'
import { errorText, type Figure } from '../model'
import { type Block, type Poster, isData, numberOf, pt, sizeOf, themes } from './model'
import {
  circle,
  label,
  measure,
  rect,
  words,
  wrap,
  type Code,
  type Group,
  type Plan,
} from './drawing'
import { dataPart } from './data'

const white = '#FFFFFF'
const depth = { small: 0.73, medium: 1, large: 1.32 }

function qrCode(url: string, x: number, y: number, w: number): Code {
  let link: URL
  try {
    link = new URL(url)
  } catch {
    throw new Error('二维码请填写完整的公开 HTTPS 链接，或清空此栏。')
  }
  if (
    link.protocol !== 'https:' ||
    link.username ||
    link.password ||
    !/^(https:\/\/)[^\s\\]+$/i.test(url) ||
    new TextEncoder().encode(url).length > 380
  )
    throw new Error('二维码需使用不含账号密码、空格的 HTTPS 链接，最多 380 字节。')
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' })
  const side = modules.size + 8,
    px = w / side
  const parts = [rect(x, y, w, w, white)]
  for (let r = 0; r < modules.size; r++) {
    let start = -1
    for (let c = 0; c <= modules.size; c++) {
      if (c < modules.size && modules.get(r, c)) {
        if (start < 0) start = c
      } else if (start >= 0) {
        parts.push(rect(x + (4 + start) * px, y + (4 + r) * px, (c - start) * px, px, '#000000'))
        start = -1
      }
    }
  }
  return { kind: 'qr', x, y, w, h: w, parts, side }
}
function risk(plan: Plan, id: string, message: string, stop = true) {
  if (!plan.issues.some((i) => i.id === id && i.message === message))
    plan.issues.push({ id, message, stop })
}
function group(id: string, w: number): Group {
  return { id, items: [], x: 0, y: 0, w, h: 0 }
}
function paragraph(
  plan: Plan,
  g: Group,
  text: string,
  x: number,
  y: number,
  w: number,
  size: number,
  step: number,
  color: string,
  bold = false,
  rows = 55,
) {
  if (!text.trim()) return 0
  const lines = wrap(text, w, size, rows)
  if (lines.length > rows || lines.some((v) => measure(v, size) > w + 0.01)) {
    risk(
      plan,
      g.id,
      `「${Array.from(text.trim()).slice(0, 12).join('')}…」超过 ${rows} 行或栏宽限制，请缩短文字。`,
    )
    return 0
  }
  const style = words(lines, x, y, w, size, step, color, bold)
  g.items.push(style)
  return style.h
}
function photo(
  plan: Plan,
  g: Group,
  image: Figure,
  x: number,
  y: number,
  w: number,
  maxH: number,
  center = false,
) {
  const ratio = Math.min(w / image.width, maxH / image.height)
  const width = image.width * ratio,
    height = image.height * ratio
  g.items.push({
    kind: 'image',
    image,
    x: x + (w - width) / 2,
    y: center ? y + (maxH - height) / 2 : y,
    w: width,
    h: height,
  })
  const density = Math.floor(72 / ratio)
  plan.photos.push({
    id: g.id,
    pixels: `${image.width} × ${image.height}`,
    density,
    millimetres: `${Math.round(width / pt)} × ${Math.round(height / pt)}`,
  })
  if (density < 150)
    risk(plan, g.id, `图片印刷分辨率约 ${density} ppi。建议换高清图或减小版面中的图片。`, false)
  return height
}
function heading(plan: Plan, p: Poster, width: number, u: number) {
  const g = group('header', width),
    { palette } = plan
  const solid = p.masthead === 'banner'
  const fg = solid ? white : palette.dark,
    sub = solid ? palette.light : palette.muted
  const accent = solid ? palette.glow : palette.brand
  const pad = solid ? 36 * u : 0,
    size = p.titleSize * u
  const badge = p.badge ? 135 * u : 0
  const x = pad + (badge ? badge + 22 * u : 0)
  const art = p.ornament ? 210 * u : 0
  const w = width - x - pad - art - (art ? 20 * u : 0)
  let y = 30 * u
  const venue = [p.demo ? '演练样张 · 模拟数据' : '', p.venue.trim()].filter(Boolean).join('    /    ')
  if (venue) {
    g.items.push(rect(x, y + 5 * u, 10 * u, 22 * u, accent))
    y += paragraph(plan, g, venue, x + 26 * u, y, w - 26 * u, 23 * u, 32 * u, accent, true, 2) + 12 * u
  }
  if (!p.title.trim()) risk(plan, 'header', '请填写海报标题。')
  y += Math.max(1, paragraph(plan, g, p.title, x, y, w, size, 1.26 * size, fg, true, 3))
  if (p.subtitle.trim()) {
    y += 8 * u
    y += paragraph(plan, g, p.subtitle, x, y, w, 35 * u, 46 * u, fg, false, 3)
  }
  if (p.byline.trim()) {
    y += 14 * u
    y += paragraph(plan, g, p.byline, x, y, w, 29 * u, 42 * u, sub, false, 3)
  }
  const height = Math.max(193 * u, y + 30 * u)
  if (solid) g.items.unshift(rect(0, 0, width, height, palette.dark))
  else {
    g.items.unshift(rect(0, 0, width, 6 * u, palette.brand))
    g.items.push(rect(0, height - 3 * u, width, 3 * u, palette.brand))
  }
  if (p.badge) {
    const top = (height - badge) / 2
    g.items.push(rect(pad, top, badge, badge, white))
    photo(plan, g, p.badge, pad + 6 * u, top + 6 * u, badge - 12 * u, badge - 12 * u, true)
  }
  // Small vector motif in the masthead, built from simple editable marks.
  const right = width - pad - art,
    mid = height / 2
  for (let j = 0; art && j < 10; j++) {
    const x0 = right + ((j + 0.5) * art) / 10
    const offset = Math.sin((j / 9 - 0.5) * Math.PI) * 46 * u
    const kernel = (1 + Math.cos((j / 9 - 0.5) * 4.5)) * 12 * u
    const a = mid - offset - kernel,
      b = mid - offset + kernel
    g.items.push(
      rect(x0 - u, a, 2 * u, b - a, solid ? '#A2B9BA' : palette.rule),
      circle(x0, a, 11 * u, accent),
      circle(x0, b, 7 * u, fg),
    )
  }
  g.h = height
  if (p.lead.trim()) {
    const start = g.h + 16 * u,
      inner = 26 * u,
      leadSize = plan.body * 1.13
    const at = g.items.length
    const h =
      paragraph(
        plan,
        g,
        p.lead,
        inner + 8 * u,
        start + 22 * u,
        width - 2 * inner - 8 * u,
        leadSize,
        leadSize * 1.42,
        palette.ink,
        true,
        6,
      ) +
      44 * u
    g.items.splice(at, 0, rect(0, start, width, h, palette.light), rect(0, start, 8 * u, h, palette.brand))
    g.h = start + h
  }
  return g
}
function foot(plan: Plan, p: Poster, width: number, u: number) {
  const g = group('footer', width),
    { palette } = plan
  const qr = p.qr.trim()
  if (!p.footer.trim() && !qr) return g
  const side = 124 * u,
    txt = 21.5 * u
  const w = width - (qr ? side + 28 * u : 0)
  const h = paragraph(plan, g, p.footer, 0, 17 * u, w, txt, txt * 1.5, palette.muted, false, 10)
  g.items.unshift(rect(0, 0, width, 2.5 * u, palette.brand))
  g.h = 17 * u + Math.max(h, qr ? side : 0)
  if (qr) {
    try {
      g.items.push(qrCode(qr, width - side, 17 * u, side))
      if (/[?#]/.test(qr))
        risk(plan, 'footer', '二维码链接带有参数或片段，请核对访问权限和链接隐私。', false)
    } catch (e) {
      risk(plan, 'footer', errorText(e))
    }
  }
  return g
}

function processSteps(plan: Plan, g: Group, block: Block, x: number, y: number, w: number, font: number) {
  const { palette } = plan
  const notes = block.body
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (notes.length < 2 || notes.length > 8) throw new Error('流程需要 2 至 8 个步骤，每个步骤单独占一行。')
  const d = font * 1.8,
    mid = y + d / 2
  const step = w / notes.length
  const rows = notes.map((s) => wrap(s, step - font * 0.4, font, 3))
  if (step < font * 3 || rows.some((r) => r.length > 3))
    throw new Error('流程文字较多，请减少步骤、缩短文字或改用通栏。')
  g.items.push(rect(x + step / 2, mid - 0.065 * font, w - step, 0.13 * font, palette.brand))
  rows.forEach((text, i) => {
    const left = x + step * i
    g.items.push(
      circle(left + step / 2, mid, d, palette.brand),
      label(String(i + 1), left, mid, step, font, white, true, 'center'),
      words(
        text,
        left + 0.2 * font,
        y + d + 0.55 * font,
        step - 0.4 * font,
        font,
        font * 1.36,
        palette.ink,
        true,
        'center',
      ),
    )
  })
  return d + 0.55 * font + Math.max(...rows.map((s) => s.length)) * font * 1.36
}
function section(plan: Plan, p: Poster, block: Block, index: number, width: number, u: number) {
  const { palette } = plan,
    g = group(block.id, width)
  const pad = block.emphasis ? 24 * u : 0
  const w = width - pad * 2
  const font = plan.body * { small: 0.86, normal: 1, large: 1.18 }[block.scale]
  const large = Math.max(font * 1.23, 32 * u),
    small = Math.max(17 * u, font * 0.78)
  let y = pad
  if (block.heading.trim()) {
    const offset = p.numbered ? large * 1.93 : 0
    const h = paragraph(
      plan,
      g,
      block.heading,
      pad + offset,
      y,
      w - offset,
      large,
      large * 1.3,
      palette.dark,
      true,
      4,
    )
    if (p.numbered)
      g.items.push(label(numberOf(index), pad, y + large * 0.65, offset, large * 0.89, palette.brand, true))
    y += h + 9 * u
    g.items.push(
      rect(pad, y, w, 2.4 * u, palette.rule),
      rect(pad, y, Math.min(w, large * 1.4), 4.4 * u, palette.brand),
    )
    y += 22 * u
  }
  if (!block.body.trim() && block.kind !== 'image')
    risk(plan, g.id, isData(block.kind) ? '请粘贴首行是列名的数据。' : '请填写区块内容。')
  if (/(?:\$\$|\\(?:begin|frac|sqrt)\b|\$[^\n$]+\$|!\[.*\]\()/.test(block.body))
    risk(plan, g.id, '含公式或图片标记，将按文字显示。请核对后改成简明文字或插入本机图片。', false)
  if (/\[@[\w:.-]+/.test([block.body, block.caption].join('\n')))
    risk(plan, g.id, '有未解析的引文标记，请核对题录与出处。', false)
  try {
    if (block.kind === 'image' && block.image) {
      const photoWidth = (w * block.imageWidth) / 100
      y += photo(
        plan,
        g,
        block.image,
        pad + (w - photoWidth) / 2,
        y,
        photoWidth,
        Math.min(plan.h * 0.42, 545 * u * depth[block.depth]),
      )
    } else if (block.body.trim()) {
      if (isData(block.kind)) {
        const h = Math.min(635 * u, Math.max(w * 0.68, 445 * u)) * depth[block.depth]
        const part = dataPart(block, pad, y, w, h, small, palette, (message) =>
          risk(plan, g.id, message, false),
        )
        g.items.push(part)
        y += part.h
      } else if (block.kind === 'steps') y += processSteps(plan, g, block, pad, y, w, font * 0.94)
      else y += paragraph(plan, g, block.body, pad, y, w, font, font * 1.53, palette.ink)
    } else y += font
  } catch (e) {
    risk(plan, g.id, errorText(e))
    y += paragraph(plan, g, '请检查本区块的内容', pad, y, w, small, small * 1.4, palette.muted)
  }
  if (block.caption.trim()) {
    y += 15 * u
    y += paragraph(plan, g, block.caption, pad, y, w, small, small * 1.49, palette.muted, false, 20)
  }
  g.h = Math.max(1, y + pad)
  if (block.emphasis) g.items.unshift(rect(0, 0, width, g.h, palette.light))
  return g
}

/** Minimise the tallest contiguous column. Manual breaks are hard constraints. */
export function divide(
  heights: number[],
  columns: number,
  gap: number,
  breaks: Set<number>,
): number[][] | undefined {
  const n = heights.length
  type Split = { height: number; groups: number[][] }
  const opt = Array.from({ length: columns + 1 }, () => new Array<Split | undefined>(n + 1))
  opt[0][0] = { height: 0, groups: [] }
  for (let c = 1; c <= columns; c++)
    for (let end = c; end <= n; end++) {
      let height = 0
      const indices: number[] = []
      for (let i = end - 1; i >= c - 1; i--) {
        height += heights[i] + (i === end - 1 ? 0 : gap)
        indices.unshift(i)
        const before = opt[c - 1][i]
        if (before) {
          const tallest = Math.max(before.height, height)
          if (tallest < (opt[c][end]?.height ?? Infinity))
            opt[c][end] = { height: tallest, groups: [...before.groups, indices.slice()] }
        }
        if (breaks.has(i)) break
      }
    }
  return opt[columns][n]?.groups
}
function ranges(blocks: Block[]) {
  const groups: Block[][] = []
  for (const block of blocks) {
    const last = groups.at(-1)
    if (block.placement === 'full' || !last || last[0].placement === 'full') groups.push([block])
    else last.push(block)
  }
  return groups
}
export function compose(p: Poster): Plan {
  const { w, h, scale: u, columns, body } = sizeOf(p)
  const plan: Plan = {
    w,
    h,
    body,
    columns,
    palette: themes[p.theme],
    first: 0,
    last: h,
    usage: 0,
    issues: [],
    photos: [],
    groups: [],
  }
  const margin = 41 * u,
    width = w - 2 * margin,
    gap = 48 * u,
    space = 39 * u
  const head = heading(plan, p, width, u),
    tail = foot(plan, p, width, u)
  head.x = tail.x = margin
  head.y = margin
  tail.y = h - margin - tail.h
  plan.first = head.y + head.h + space
  plan.last = tail.y - (tail.h ? space : 0)
  const available = plan.last - plan.first
  if (available < h * 0.2) risk(plan, 'header', '标题区和页脚占用过多，请缩短文字。')
  if (!p.blocks.length) risk(plan, 'header', '请从论文选材或加入第一个区块。')
  if (
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF\p{Surrogate}]/u.test(
      [
        p.title,
        p.subtitle,
        p.byline,
        p.venue,
        p.lead,
        p.footer,
        ...p.blocks.flatMap((b) => [b.heading, b.caption, b.body]),
      ].join('\n'),
    )
  )
    risk(plan, 'header', '有无法输出的控制字符，请核对粘贴文字。')
  if (p.demo) risk(plan, 'header', '本张含演练数据。正式制作请新建空白海报或仅复用版式。', false)
  plan.groups.push(head)
  let y = plan.first,
    ordinal = 0
  for (const batch of ranges(p.blocks)) {
    const count = Math.min(columns, batch.length)
    const sectionWidth = (width - gap * (count - 1)) / count
    const groups = batch.map((block) =>
      section(plan, p, block, block.heading.trim() ? ordinal++ : -1, sectionWidth, u),
    )
    const heights = groups.map((g) => g.h)
    const breaks = new Set(batch.flatMap((b, i) => (b.placement === 'next' && i ? [i] : [])))
    let split = divide(heights, count, space, breaks)
    if (!split) {
      risk(plan, batch[[...breaks][count - 1]].id, '强制换栏次数超过当前栏数，请改回自动或增加栏数。')
      split = divide(heights, count, space, new Set())!
    }
    let baseline = y
    split.forEach((indices, col) => {
      let top = y
      for (const i of indices) {
        const g = groups[i]
        g.x = margin + col * (sectionWidth + gap)
        g.y = top
        g.column = count > 1 ? col + 1 : undefined
        top += g.h
        if (top > plan.last + 0.01) {
          g.overflow = true
          risk(
            plan,
            g.id,
            `超出正文底线 ${Math.ceil((top - plan.last) / pt)} mm。请缩减文字、图高或字号，调整栏位。`,
          )
        }
        top += space
        plan.groups.push(g)
      }
      baseline = Math.max(top, baseline)
    })
    y = baseline
  }
  if (tail.h) plan.groups.push(tail)
  const occupied = Math.max(0, y - space - plan.first)
  plan.usage = available > 0 ? Math.ceil((100 * occupied) / available) : 100
  return plan
}
export function ready(plan: Plan) {
  const error = plan.issues.find((issue) => issue.stop)
  if (error) throw new Error(error.message)
}
