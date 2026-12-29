import type { PDFDocument, PDFPage } from 'pdf-lib'
import type { TextLayout } from '../../platform/contracts'
import { Book, Surface } from '../../pdf-export/paper'
import { readingOrder, type Run } from './layout'
import { refineHeadings } from './headings'
import type { OutputCheck, PdfStep, ProofPage, Review, SearchReport } from './status'

type Read = (image: Uint8Array) => Promise<TextLayout>
export type Placement = { x: number; y: number; width: number; height: number }
type Sheet = {
  page: PDFPage
  position: Placement
  number: number
  runs: Run[]
  image?: Uint8Array
  skipped?: 'blank' | 'failed'
}

// Native classifiers may finish the current bitmap after cancellation. Ignore their reply
// immediately and never pass it to another document or another signed-in workspace.
function recognize(read: Read, image: Uint8Array, signal: AbortSignal): Promise<TextLayout> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new DOMException('已停止识别', 'AbortError'))
    signal.addEventListener('abort', cancel, { once: true })
    Promise.resolve()
      .then(() => {
        signal.throwIfAborted()
        return read(image)
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', cancel))
  })
}

export class SearchLayer {
  private readonly sheets: Sheet[] = []
  private readonly protectedPages: number[] = []
  constructor(
    private doc: PDFDocument,
    private total: number,
    private readonly job: {
      read: Read
      signal: AbortSignal
      check: OutputCheck
      step: PdfStep
      review?: Review
      refineHeadings?: boolean
      proofread?: boolean
    },
  ) {}

  async add(page: PDFPage, position: Placement, index: number, bytes: Uint8Array | null) {
    if (!bytes) {
      this.protectedPages.push(index + 1)
      return
    }
    this.job.step(index, this.total, '正在本机识别')
    const sheet: Sheet = { page, position, number: index + 1, runs: [] }
    this.sheets.push(sheet)
    await this.readPage(sheet, bytes)
  }

  private async readPage(sheet: Sheet, bytes: Uint8Array) {
    this.job.check()
    try {
      const layout = await recognize(this.job.read, bytes, this.job.signal)
      this.job.check()
      sheet.runs = readingOrder(layout)
      if (this.job.refineHeadings) {
        try {
          await refineHeadings(sheet.runs, layout, bytes, this.job.check, (copy) => {
            this.job.check()
            this.job.step(sheet.number - 1, this.total, '正在复核大字标题')
            return recognize(this.job.read, copy, this.job.signal)
          })
        } catch {
          // Keep the first reading if the optional second measurement isn't available.
          this.job.check()
        }
      }
      sheet.skipped = sheet.runs.length ? undefined : 'blank'
    } catch {
      this.job.check()
      sheet.skipped = 'failed'
    }
    // Keep references only to the same rendered JPEGs already embedded in the document.
    sheet.image = sheet.skipped || this.job.proofread ? bytes : undefined
  }

  private report(): SearchReport {
    return {
      total: this.total,
      indexed: this.sheets.filter((s) => s.runs.length).length,
      protected: this.protectedPages,
      blank: this.sheets.filter((s) => s.skipped === 'blank').map((s) => s.number),
      failed: this.sheets.filter((s) => s.skipped === 'failed').map((s) => s.number),
      incomplete: [],
    }
  }

  private async approve(report: SearchReport, pages?: ProofPage[]) {
    this.job.check()
    if (!this.job.review) throw new Error('部分扫描页无法检索，请核对后再导出。')
    const decision = await this.job.review(report, this.job.signal, pages)
    this.job.check()
    if (decision === 'cancel') throw Object.assign(new Error('已取消导出'), { code: 'CANCELLED' })
    return decision
  }

  private async proofread() {
    const pages = this.sheets.flatMap(({ image, runs, number }) =>
      image && runs.length ? [{ image, runs, number }] : [],
    )
    if (!pages.length) return
    const edits = await this.approve(this.report(), pages)
    if (typeof edits === 'string') throw new Error('请先确认本次核对结果。')
    for (const sheet of this.sheets) {
      sheet.image = undefined
      sheet.runs = sheet.runs.filter((run) => {
        const edit = edits.get(run)
        if (edit !== undefined) run.text = edit.replace(/[\p{Cc}\p{Cf}\uFE0E\uFE0F]/gu, '').trim()
        return !!run.text
      })
    }
  }

  async finish() {
    while (this.sheets.some((s) => s.skipped)) {
      if ((await this.approve(this.report())) !== 'retry') break
      const retry = this.sheets.filter((s) => s.skipped && s.image)
      for (const [i, sheet] of retry.entries()) {
        this.job.step(i, retry.length, '重试第 ' + sheet.number + ' 页')
        await this.readPage(sheet, sheet.image!)
      }
    }

    if (this.job.proofread) await this.proofread()
    const report = this.report()
    if (!report.indexed) return report
    this.job.check()
    let lastYield = performance.now()
    const pause = async () => {
      this.job.check()
      if (performance.now() - lastYield >= 34) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        lastYield = performance.now()
        this.job.check()
      }
    }
    const fonts = new Book(
      this.doc,
      {
        check: this.job.check,
        step: async (phase, index, total) => {
          this.job.step(index, total, phase)
          await pause()
        },
        warn: () => {},
      },
      this.job.signal,
    )

    const alphabet = new Set<string>()
    for (const sheet of this.sheets) {
      for (const run of sheet.runs) for (const symbol of run.text) alphabet.add(symbol)
      await pause()
    }
    await fonts.init(alphabet, { textLayerOnly: true })

    for (const [i, sheet] of this.sheets.entries()) {
      if (!sheet.runs.length) continue
      this.job.step(i, this.sheets.length, '正在定位可检索文字')
      const { page, position } = sheet
      const { width, height } = page.getSize()
      const surface = new Surface(fonts, page, width, height)
      let missing = false,
        written = false
      for (const run of sheet.runs) {
        let text = ''
        for (const symbol of run.text) {
          if (fonts.canEncode(symbol)) text += symbol
          else {
            if (!/\s/u.test(symbol)) missing = true
            if (fonts.canEncode(' ')) text += ' '
          }
        }
        if (!text.trim()) continue
        const size = run.height * position.height
        const advance = fonts.measure(text, size)
        if (!(advance > 0)) {
          missing = true
          continue
        }
        const x = position.x + run.left * position.width
        const top = height - position.y - position.height + run.top * position.height
        // Each invisible run fits its OCR box. Only embedded glyph codes reach the PDF stream.
        surface.text(text, x, top, size, undefined, false, true, (run.width * position.width) / advance)
        written = true
      }
      surface.flush()
      if (!written) report.indexed--
      if (missing || !written) report.incomplete.push(sheet.number)
      sheet.runs = []
      await pause()
    }
    if (report.incomplete.length) await this.approve(report)
    return report
  }
}
