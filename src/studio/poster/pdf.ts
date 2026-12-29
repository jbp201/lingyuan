import { PDFDocument, PrintScaling } from 'pdf-lib'
import { Book } from '../../pdf-export/paper'
import { centerX, flatten, type Plan } from './drawing'
import { ready } from './layout'

/** One physical print sheet. Only photographs and individual missing font glyphs can be raster. */
export async function printPoster(
  title: string,
  plan: Plan,
  signal: AbortSignal,
  progress: (v: string) => void,
) {
  ready(plan)
  signal.throwIfAborted()
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.setTitle(title)
  pdf.setCreator('灵元')
  pdf.setProducer('Lingyuan Poster')
  pdf.setLanguage('zh-CN')
  const warnings = new Set<string>()
  let frame = performance.now()
  const book = new Book(
    pdf,
    {
      check: () => signal.throwIfAborted(),
      warn: (msg) => warnings.add(msg),
      async step(phase, done, total) {
        signal.throwIfAborted()
        if (performance.now() - frame > 32) {
          progress(phase + ' ' + done + '/' + total)
          await new Promise<void>((resolve) => setTimeout(resolve, 0))
          frame = performance.now()
          signal.throwIfAborted()
        }
      },
    },
    signal,
  )
  function* strings() {
    for (const group of plan.groups)
      for (const part of flatten(group)) if (part.kind === 'text') yield* part.rows
  }
  await book.init(strings())
  const page = book.newPage(plan.w, plan.h)
  page.page.setTrimBox(0, 0, plan.w, plan.h)
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None)
  for (const [i, g] of plan.groups.entries()) {
    await book.job.step('排版', i + 1, plan.groups.length)
    for (const item of flatten(g)) {
      signal.throwIfAborted()
      const x = item.x + g.x,
        y = item.y + g.y
      switch (item.kind) {
        case 'rect':
          page.rect(x, y, item.w, item.h, item.color)
          break
        case 'line':
          page.line(x, y, item.x2 + g.x, item.y2 + g.y, item.color, item.weight)
          break
        case 'circle':
          page.ellipse(x, y, item.w, item.h, item.color)
          break
        case 'image': {
          const image = await book.image(item.image.data)
          if (image.width !== item.image.width || image.height !== item.image.height)
            throw new Error('插图尺寸与海报记录不符，请重新选择图片。')
          page.image(image, x, y, item.w, item.h)
          break
        }
        case 'text': {
          const exact = Math.max(...item.rows.map((s) => book.measure(s, item.size)))
          const size = exact > item.w ? (item.size * item.w) / exact : item.size
          if (size < item.size * 0.85)
            throw new Error('离线字体下「' + item.rows[0].slice(0, 20) + '」放不下，请缩短或改用通栏。')
          if (size < item.size * 0.97) warnings.add('按本机字体宽度略缩了部分文字，请核对印刷字号。')
          for (const [n, row] of item.rows.entries()) {
            if (!row) continue
            const a = centerX(item, book.measure(row, size)) + g.x
            const b = y + n * item.step + (item.step - size) / 2
            page.text(row, a, b, size, item.color, item.bold)
          }
        }
      }
    }
  }
  book.flush()
  progress('封装单页 PDF')
  const bytes = await pdf.save({ useObjectStreams: true, objectsPerTick: 18, addDefaultPage: false })
  signal.throwIfAborted()
  return { bytes, warnings: [...warnings] }
}
