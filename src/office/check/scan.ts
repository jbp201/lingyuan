import type { Work } from '../../studio/model'
import { isFigure } from '../../studio/media'
import type { OfficeVersion } from './contract'
import { Findings } from './report'
import { Invalid, TooLarge } from './parts'

/** Run one standard export in memory. Only the format-specific reader sees
 * the package or the original content, and no hyperlinks are dereferenced. */
export async function inspectExport(
  work: Work,
  version: OfficeVersion,
  signal: AbortSignal,
  guard: () => void,
) {
  const out = new Findings(version)
  let last = performance.now()
  const step = async () => {
    guard()
    if (performance.now() - last >= 18) {
      await new Promise<void>((ok) => setTimeout(ok, 0))
      guard()
      last = performance.now()
    }
  }
  const source = work.content
  try {
    guard()
    if (source.kind === 'document') {
      if (Object.values(source.figures ?? {}).some((v) => !isFigure(v))) throw new Invalid()
      const { inspectWord } = await import('./word')
      guard()
      await inspectWord(work.title, source, out, step)
    } else if (source.kind === 'slides') {
      if (source.slides.some((s) => s.image && !isFigure(s.image))) throw new Invalid()
      const { inspectSlides } = await import('./slides')
      guard()
      await inspectSlides(work.title, source, out, step)
    } else if (source.kind === 'sheet') {
      const { inspectWorkbook } = await import('./workbook')
      guard()
      await inspectWorkbook(source, out, step, signal)
    } else throw new Invalid()
  } catch (error) {
    guard()
    // An export exception may contain a formula, title or local path. Never
    // put that exception (or raw XML from a failed parse) into a report.
    out.flag(error instanceof TooLarge ? 'limit' : out.bytes ? 'package' : 'export')
  }
  guard()
  return out.finish()
}
