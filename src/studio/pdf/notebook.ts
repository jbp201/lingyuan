import type { PageRect, PdfMark, PdfNotes } from '../model'

export function libraryNote(selection: string, layer: 'pdf' | 'ocr', note: string, marks: PdfMark[]) {
  const excerpts = marks.flatMap((m, i) => [
    m.quote && `摘录记录 ${i + 1}（待核对）\n${m.quote}`,
    m.comment && `个人批注 ${i + 1}\n${m.comment}`,
  ])
  return [
    selection && `选中文字（${layer === 'ocr' ? 'OCR' : 'PDF 文字层'}，待核对）\n${selection}`,
    note && '本页笔记\n' + note,
    ...excerpts,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function turnRect(original: PageRect, degrees: number): PageRect {
  let result = original
  for (let n = ((degrees % 360) + 360) % 360; n > 0; n -= 90) {
    result = { x: 1 - result.y - result.h, y: result.x, w: result.h, h: result.w }
  }
  return result
}

export function notebookText(notes: PdfNotes, onlyPage?: number, pictures = false) {
  const marked = new Set([
    ...notes.bookmarks,
    ...Object.keys(notes.notes).map(Number),
    ...(notes.marks ?? []).map((m) => m.page),
  ])
  const pages = [...marked]
    .sort((a, b) => a - b)
    .filter((page) => onlyPage === undefined || page === onlyPage)
  const body = pages.flatMap((page) => {
    const parts = (notes.marks || [])
      .filter((m) => m.page === page)
      .flatMap((mark, index) => {
        const location = mark.rect
          ? ' · 原图区域 ' +
            [mark.rect.x, mark.rect.y, mark.rect.w, mark.rect.h]
              .map((v) => (v * 100).toFixed(1) + '%')
              .join(' / ')
          : ''
        return [
          '### 摘注 ' + (index + 1) + (pictures && mark.crop ? '' : location),
          pictures && mark.crop && '![第 ' + page + ' 页框选区域](lyfig-' + mark.id + ')',
          mark.quote && '摘录记录（待核对）\n\n> ' + mark.quote.replaceAll('\n', '\n> '),
          mark.comment && '个人批注　' + mark.comment,
        ]
      })
    if (!notes.notes[page] && !parts.length && !notes.bookmarks.includes(page)) return []
    return [
      '## 第 ' + page + ' 页' + (notes.bookmarks.includes(page) ? ' · 书签' : ''),
      notes.notes[page] && '本页笔记　' + notes.notes[page],
      ...parts,
    ]
  })
  return body.length ? ['# ' + notes.filename + ' · 阅读笔记', ...body].filter(Boolean).join('\n\n') : ''
}
