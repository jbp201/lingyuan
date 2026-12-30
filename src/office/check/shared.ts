import type { Work } from '../../studio/model'
import { address, maxRows, maxCols, widthOf } from '../../studio/sheets/delimited'
import type { OfficeLocator } from './contract'

// A foreground editor inspection shares the single export slot with chat.
let queue: Promise<void> = Promise.resolve()
export function queueExport<T>(run: () => Promise<T>): Promise<T> {
  const job = queue.then(run)
  queue = job.then(
    () => undefined,
    () => undefined,
  )
  return job
}

export async function fingerprint(owner: string, work: Work) {
  // Only this one in-memory work snapshot, including literal images if
  // present. No attachment loader, lookup by title, or external reference.
  try {
    const raw = JSON.stringify([
      owner,
      work.id,
      work.kind,
      work.title,
      work.createdAt,
      work.updatedAt,
      work.revision,
      work.content,
    ])
    if (raw.length > 24 * 1024 * 1024) return
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
    return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
  } catch {
    return
  }
}

const point = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
export function checkedPlace(work: Work, loc: OfficeLocator): OfficeLocator {
  const c = work.content
  if (
    c.kind === 'document' &&
    point(loc.offset, 0, c.text.length) &&
    point(loc.length ?? 0, 0, c.text.length - loc.offset)
  )
    return { offset: loc.offset, length: loc.length ?? 0 }
  if (c.kind === 'slides' && point(loc.slide, 1, c.slides.length)) return { slide: loc.slide }
  if (c.kind === 'sheet') {
    const sheet = point(loc.sheet, 1, c.sheets.length) ? c.sheets[loc.sheet - 1] : undefined,
      row = loc.row ?? 1,
      column = loc.column ?? 1
    if (
      sheet &&
      point(row, 1, Math.min(maxRows, sheet.rows.length)) &&
      point(column, 1, Math.min(maxCols, widthOf(sheet.rows)))
    )
      return { sheet: loc.sheet, row, column }
    // This path is local UI only, never exposed by the assistant check.
    const n = (v?: number) => (Number.isSafeInteger(v) ? String(v) : '无效')
    const at =
      point(row, 1, Number.MAX_SAFE_INTEGER) && point(column, 1, Number.MAX_SAFE_INTEGER)
        ? address(row - 1, column - 1)
        : '第 ' + n(row) + ' 行第 ' + n(column) + ' 列'
    const label = sheet ? '「' + sheet.name + '」' : '第 ' + n(loc.sheet) + ' 张工作表'
    throw Error('无法定位' + label + '中的 ' + at + '，请核对工作表与行列范围。')
  }
  throw Error('核查位置与这份作品不一致，请重新核查。')
}
