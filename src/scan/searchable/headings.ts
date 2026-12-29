import type { TextLayout } from '../../platform/contracts'
import { readingOrder, type Run } from './layout'

function sameArea(a: Run, b: Run) {
  const x = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
  const y = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top)
  return x >= 0.78 * Math.max(a.width, b.width) && y >= 0.68 * Math.max(a.height, b.height)
}

const letters = (text: string) => /\p{L}/u.test(text) && !/\p{N}/u.test(text)

// Large titles sometimes look like isolated symbols to the desktop OCR model. A smaller
// copy of the same final JPEG gives a second measurement, never a different source page.
export async function refineHeadings(
  runs: Run[],
  layout: TextLayout,
  bytes: Uint8Array,
  check: () => void,
  read: (copy: Uint8Array) => Promise<TextLayout>,
) {
  if (Math.max(layout.width, layout.height) < 1400) return
  const uncertain = runs.filter(
    (run) =>
      run.height * layout.height >= 48 &&
      letters(run.text) &&
      ((run.confidence ?? 1) < 0.45 || ((run.confidence ?? 1) <= 0.65 && (run.weakest ?? 1) < 0.2)),
  )
  if (!uncertain.length || uncertain.length > 32) return

  const canvas = document.createElement('canvas')
  // Keep the long edge above the desktop engine's small-image enlargement threshold.
  const scale = Math.max(0.65, 1000 / Math.max(layout.width, layout.height))
  canvas.width = Math.max(1, Math.round(layout.width * scale))
  canvas.height = Math.max(1, Math.round(layout.height * scale))
  const context = canvas.getContext('2d')
  if (!context) return
  let blob: Blob | null
  try {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)]))
    try {
      check()
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    } finally {
      bitmap.close()
    }
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  } finally {
    canvas.width = canvas.height = 0
  }
  check()
  if (!blob) return
  const candidates = readingOrder(await read(new Uint8Array(await blob.arrayBuffer())))
  check()
  for (const line of uncertain) {
    const matches = candidates.filter((candidate) => sameArea(line, candidate))
    if (matches.length !== 1) continue
    const replacement = matches[0]
    if (
      (replacement.confidence ?? 0) < 0.75 ||
      (replacement.weakest ?? 0) < 0.55 ||
      !letters(replacement.text)
    )
      continue
    line.text = replacement.text
    line.confidence = replacement.confidence
    line.weakest = replacement.weakest
  }
}
