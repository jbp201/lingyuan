import type { Workbook, Worksheet } from '../studio/model'
import { checkDimensions, delimited, sheetName } from '../studio/sheets/delimited'
import { copyText } from '../core/clipboard'
import { openStudio, patchThread, scope, threadById, toast, ui } from '../core/app'
import { platform } from '../platform'
import { notifyThread } from '../core/runner'
import { choosePreview } from '../writing/state'

type Origin = { thread: string; entry: string }
export type TableAction = 'copy' | 'excel' | 'edit' | 'all'

function value(el: Element) {
  // A displayed formula has two KaTeX trees. Keep a single textual version.
  // The label on a link is visible, its destination and query string are not.
  if (!el.querySelector('.katex,br,button,input,[hidden]')) return el.textContent ?? ''
  const clone = el.cloneNode(true) as HTMLElement
  for (const math of clone.querySelectorAll('.katex')) {
    math.replaceWith(
      math.querySelector('annotation')?.textContent ?? math.querySelector('.katex-html')?.textContent ?? '',
    )
  }
  for (const node of clone.querySelectorAll('br')) node.replaceWith('\n')
  for (const node of clone.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
    node.replaceWith(node.checked ? '☑' : '☐')
  for (const node of clone.querySelectorAll('button:not(.ly-source-jump), [hidden]')) node.remove()
  return clone.textContent ?? ''
}

function tableData(table: HTMLTableElement) {
  const rows = Array.from(table.rows)
  const width = rows[0]?.cells.length || 0
  if (!width) throw Error('当前表格没有可用的列。')
  checkDimensions(rows.length, width, rows.length * width)
  return rows.map((row) =>
    Array.from(row.cells, (cell) =>
      value(cell)
        .replace(/<br\s*\/?\s*>/gi, '\n')
        .trim(),
    ),
  )
}

export function tablesInReply(table: HTMLTableElement) {
  const prose = table.closest('.markdown')
  return prose
    ? Array.from(prose.querySelectorAll<HTMLTableElement>('table[data-ly-grid]')).filter(
        (t) => t.closest('.markdown') === prose,
      )
    : []
}

function nameOf(table: HTMLTableElement, position: number) {
  const headings = table.closest('.markdown')?.querySelectorAll('h1,h2,h3,h4,h5,h6') ?? []
  let title = ''
  for (const h of headings) {
    if (h.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING) title = value(h)
  }
  title = title
    .replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const label = Array.from(title)
    .slice(0, 42)
    .join('')
    .replace(/[. ]+$/, '')
  return !label || /^(?:con|prn|aux|nul|com\d|lpt\d|history)(?:\.|$)/i.test(label)
    ? '表格 ' + position
    : label
}

function workbook(tables: HTMLTableElement[], all: HTMLTableElement[]) {
  const sheets: Worksheet[] = []
  let cells = 0
  for (const table of tables) {
    const grid = tableData(table)
    cells += grid.length * grid[0].length
    checkDimensions(grid.length, grid[0].length, cells)
    const title = nameOf(table, all.indexOf(table) + 1)
    // Reserve room for duplicate suffixes without cutting an emoji in half.
    const tab = title
      .replace(/[\[\]]/g, ' ')
      .trim()
      .slice(0, 26)
      .replace(/[\ud800-\udbff]$/, '')
      .replace(/^'+|'+$/g, '')
      .trim()
    const name = sheetName(/^history$/i.test(tab) ? '记录' : tab, sheets)
    // These are visible values. Opening a model's example formula must never
    // evaluate it, even if the app also has a formula editor.
    const rows = grid.map((line) =>
      line.map((cell) => {
        if (cell.length > 32767) throw Error('有单元格超过 Excel 的长度限制。请先精简表格。')
        return /^[=']/.test(cell) ? "'" + cell : cell
      }),
    )
    sheets.push({ name, rows })
  }
  const book: Workbook = { kind: 'sheet', active: 0, sheets }
  return book
}

export async function applyTable(table: HTMLTableElement, origin: Origin, action: TableAction) {
  const owner = scope()
  const { thread, entry } = origin
  const current = () => {
    const t = threadById(thread)
    const m = t?.entries.find((m) => m.id === entry)
    return scope() === owner &&
      t &&
      !t.origin &&
      m?.role === 'assistant' &&
      m.state === 'done' &&
      !m.windowTask
      ? m
      : undefined
  }
  const original = current()
  const all = tablesInReply(table)
  const number = all.indexOf(table) + 1
  if (!number || !original || !table.isConnected) return
  if (action === 'copy') {
    await copyText(delimited(tableData(table), '\t', true))
    if (current()) toast('表格已复制，可粘贴到工作表。')
    return
  }
  const key = action === 'all' ? 'all' : number
  const book = workbook(action === 'all' ? all : [table], all)
  const title = key === 'all' ? nameOf(all[0], 1) + ' · ' + all.length + ' 张表' : nameOf(table, number)
  if (action === 'excel') {
    const { writeWorkbook } = await import('../studio/sheets/excel')
    if (!current()) return
    const bytes = await writeWorkbook(book)
    if (current())
      await platform.saveFile(
        title + '.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        bytes,
      )
    return
  }
  const { createWork, studioLabel } = await import('../studio/library')
  if (!current()) return
  const prior = original.artifacts?.find((a) => a.kind === 'sheet' && a.fromReplyTable === key)
  let id = prior?.id
  if (!id || !(await studioLabel(id, owner))) {
    if (!current()) return
    const saved = await createWork(title, book, owner)
    if (!current()) return
    id = saved.id
    patchThread(thread, (t) => ({
      updated: Math.max(Date.now(), t.updated + 1),
      entries: t.entries.map((m) =>
        m.id !== entry
          ? m
          : {
              ...m,
              artifacts: [
                ...(m.artifacts ?? []).filter((a) => a.fromReplyTable !== key),
                { id: saved.id, title: saved.title, kind: 'sheet', fromReplyTable: key },
              ],
            },
      ),
    }))
    notifyThread(thread, true)
  }
  if (!current() || !table.isConnected) return
  const here = ui()
  if (here.page === 'thread' && here.thread === thread) choosePreview(thread, id)
  else if (here.page === 'code') openStudio({ kind: 'sheet', itemId: id })
}
