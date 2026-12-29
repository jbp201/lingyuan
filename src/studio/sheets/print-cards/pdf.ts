import { PDFDocument } from 'pdf-lib'
import { Book, type Surface } from '../../../pdf-export/paper'
import type { Job } from '../../../pdf-export/contracts'
import { face, type Face } from './fit'
import { clean } from './source'
import {
  perMM,
  titles,
  type Decision,
  type Geometry,
  type Layout,
  type Product,
  type Progress,
  type ProofRow,
} from './model'

const themes = {
  teal: { ink: '#143B34', brand: '#0A6255', quiet: '#344D47' },
  blue: { ink: '#162E47', brand: '#1B5482', quiet: '#324E62' },
  mono: { ink: '#141414', brand: '#242424', quiet: '#353535' },
}
function draw(surface: Surface, x: number, y: number, current: Face, decision: Decision) {
  const { paper } = decision.plan
  const { style } = decision
  const palette = themes[style.theme]
  const w = paper.width * perMM,
    h = paper.height * perMM
  const { pad, signature } = current
  const compact = paper.template === 'label' || paper.template === 'stub'
  const left = style.align === 'left' || (style.align === 'auto' && compact)
  if (paper.template === 'label') {
    surface.rect(x + pad * 0.32, y + 4, pad * 0.24, h - 8, palette.brand)
  } else {
    const stripe = Math.min(3.7, h * 0.018)
    const inset = paper.template === 'tent' ? pad : pad * 0.6
    const lead = (w - inset * 2) * 0.2
    surface.rect(x + inset, y + 3, lead, stripe, palette.brand)
    surface.line(
      x + inset + lead + 5,
      y + 3 + stripe * 0.5,
      x + w - inset,
      y + 3 + stripe * 0.5,
      palette.brand,
      0.65,
    )
    if (paper.template === 'tent')
      surface.line(x + inset, y + h - 4, x + w - inset, y + h - 4, palette.brand, 1)
  }
  for (const line of current.lines) {
    const textWidth = surface.book.measure(line.text, line.size)
    const start = left ? x + pad : x + (w - textWidth) / 2
    const main = line.role === 'primary'
    const color = main
      ? palette.ink
      : line.role === 'title' || line.role === 'code'
        ? palette.brand
        : palette.quiet
    surface.text(line.text, start, y + line.at, line.size, color, main || line.role === 'code')
  }
  if (signature) {
    const size = Math.min(10, signature * 0.28)
    const top = y + h - signature * 0.64
    const stop = surface.text('签到', x + pad, top, size, palette.quiet)
    surface.line(stop + 5, top + size, x + w - pad, top + size, palette.quiet, 0.52)
  }
}

/** Apply a page-content transform to this upper face only. Native Chinese
 * font resources are shared with the lower face and other cards. */
function upper(surface: Surface, x: number, y: number, current: Face, decision: Decision) {
  const w = decision.plan.paper.width * perMM,
    h = decision.plan.paper.height * perMM
  const ctx = surface.book.pdf.context
  const stream = (op: string) =>
    surface.page.node.addContentStream(ctx.register(ctx.flateStream(op + '\n')))
  surface.flush()
  stream('q -1 0 0 -1 ' + (2 * x + w).toFixed(6) + ' ' + (2 * (surface.height - y) - h).toFixed(6) + ' cm')
  draw(surface, x, y, current, decision)
  surface.flush()
  stream('Q')
}
export function guides(
  surface: Surface,
  x: number,
  y: number,
  paper: Layout,
  geometry: Geometry,
  cuts: boolean,
  fold: boolean,
) {
  const width = paper.width * perMM,
    h = geometry.flat * perMM
  const end = x + width,
    bottom = y + h
  if (cuts) {
    const line = (x1: number, y1: number, x2: number, y2: number) =>
      surface.line(x1, y1, x2, y2, '#858B8D', 0.32)
    line(x, y, end, y)
    line(end, y, end, bottom)
    line(end, bottom, x, bottom)
    line(x, bottom, x, y)
  }
  if (paper.template === 'tent' && fold) {
    const dy = y + h / 2
    for (let px = x; px < end; px += 7) surface.line(px, dy, Math.min(end, px + 3.8), dy, '#717A7D', 0.42)
  }
}
export function checkText(book: Book, text: string, address: string) {
  const absent = [...new Set([...text].filter((char) => !book.canEncode(char)))]
  if (absent.length)
    throw Error(
      address +
        ' 含本机嵌入字体无法准确呈现的字符「' +
        absent.slice(0, 6).join(' ') +
        '」。请核对原文或移除该行，未用问号或近似字代替。',
    )
}

export async function openPaper(label: string, signal: AbortSignal, progress: Progress) {
  const notices = new Set<string>()
  const check = () => signal.throwIfAborted()
  let last = performance.now(),
    name = ''
  const job: Job = {
    check,
    warn: (message) => notices.add(message),
    async step(text, done, total) {
      check()
      const elapsed = performance.now() - last
      if (elapsed > 20 || name !== text || done === total) {
        name = text
        progress(text + (total > 1 ? ' · ' + done + ' / ' + total : ''))
      }
      if (elapsed > 20) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        last = performance.now()
        check()
      }
    },
  }
  check()
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.setTitle(label)
  pdf.setLanguage('zh-CN')
  pdf.setCreator('灵元')
  pdf.setProducer('Lingyuan PDF')
  const book = new Book(pdf, job, signal)
  const finish = async () => {
    book.flush()
    check()
    if (notices.size) throw Error([...notices][0])
    await job.step('生成可搜索 PDF', 0, 1)
    const bytes = await pdf.save({ useObjectStreams: true, objectsPerTick: 15, addDefaultPage: false })
    check()
    return bytes
  }
  return { book, job, finish }
}

export async function createPdf(
  decision: Decision,
  signal: AbortSignal,
  progress: Progress,
): Promise<Product> {
  const { plan, style } = decision
  const { pages, paper, geometry } = plan
  const { book, job, finish } = await openPaper(titles[paper.template], signal, progress)
  await job.step('准备选定行', 0, 1)
  const title = clean(style.title)
  const people = new Map(pages.flatMap((m) => m.map((p) => [p.person.row, p.person] as const)))
  const alphabet = new Set<string>(title ? [title] : [])
  if (paper.template === 'stub') alphabet.add('签到')
  for (const person of people.values())
    for (const field of person.fields) if (field.display) alphabet.add(field.display)
  // This mode prevents bitmap fallback, and limits the embedded subset to
  // characters actually selected for printing (plus the space glyph).
  await book.init(alphabet, { textLayerOnly: true })
  checkText(book, title, '统一标题')
  if (paper.template === 'stub') checkText(book, '签到', '签到栏')
  const ready = new Map<number, Face>(),
    proof = new Map<number, ProofRow>()
  for (const person of people.values()) {
    for (const field of person.fields) checkText(book, field.display, field.address)
    const rendered = face(person, paper, style, (value, size) => book.measure(value, size))
    ready.set(person.row, rendered)
    proof.set(person.row, rendered.proof)
    await job.step('核对文字宽度', ready.size, people.size)
  }
  for (const [index, placements] of pages.entries()) {
    await job.step('排版 A4', index + 1, pages.length)
    const surface = book.newPage(geometry.width * perMM, geometry.height * perMM)
    for (const item of placements) {
      const x = item.x * perMM,
        y = item.y * perMM
      const rendered = ready.get(item.person.row)!
      if (paper.template === 'tent') {
        upper(surface, x, y, rendered, decision)
        draw(surface, x, y + geometry.panel * perMM, rendered, decision)
      } else draw(surface, x, y, rendered, decision)
      guides(surface, x, y, paper, geometry, style.cuts, style.fold)
    }
    surface.flush()
  }
  const notices: string[] = []
  const reduced = [...proof.values()].filter((item) => item.compact)
  if (reduced.length) notices.push(reduced.length + ' 行主文字已缩小或换行，建议逐张查看。')
  if (Math.min(paper.left, paper.top, geometry.right, geometry.bottom) < 4)
    notices.push('有一侧留白不足 4 mm，请核对打印机可印范围。')
  return { decision, bytes: await finish(), alerts: notices, proof }
}
