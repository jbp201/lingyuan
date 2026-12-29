import type { Work, Workbook, Deck } from '../studio/model'
import type { DeckChanges } from './revise'
import { address, parseAddress, widthOf } from '../studio/sheets/delimited'
import { cellsIn, parseRange, rangeName, type Range } from '../studio/sheets/ranges'
import { parseFormula, type Formula } from '../studio/sheets/syntax'

export type WorkSelection =
  { kind: 'slides'; page: number } | { kind: 'sheet'; sheet: number; range: string }

export function selectionLabel(pick: WorkSelection) {
  return pick.kind === 'slides'
    ? '仅第 ' + pick.page + ' 页'
    : '仅表 ' + (pick.sheet + 1) + ' · ' + pick.range
}

function selectedCells(book: Workbook, pick: Extract<WorkSelection, { kind: 'sheet' }>) {
  const sheet = book.sheets[pick.sheet]
  const area = parseRange(pick.range)
  if (
    !Number.isInteger(pick.sheet) ||
    !sheet ||
    !area ||
    area.bottom >= sheet.rows.length ||
    area.right >= widthOf(sheet.rows) ||
    rangeName(area) !== pick.range
  )
    throw Error('原选区不在工作表内，请重新选择。')
  if (cellsIn(area) > 1600) throw Error('局部修订最多可带入 1,600 格，请缩小选区。')
  return { sheet, area }
}

/** Project only the readable text offered in the consent screen. No slide assets or computed values. */
export function selectionText(data: Work['content'], pick: WorkSelection, notes: boolean) {
  if (data.kind === 'slides' && pick.kind === 'slides') {
    const page = data.slides[pick.page - 1]
    if (!Number.isInteger(pick.page) || !page) throw Error('指定页面已变化，请从预览重新选择。')
    const { title, subtitle, kicker, body, source, layout } = page
    return JSON.stringify(
      {
        page: pick.page,
        layout,
        title,
        subtitle,
        kicker,
        body,
        source,
        ...(notes ? { notes: page.notes ?? '' } : {}),
      },
      null,
      2,
    )
  }
  if (data.kind === 'sheet' && pick.kind === 'sheet') {
    const { sheet, area } = selectedCells(data, pick)
    const pairs: string[] = []
    let count = 0
    for (let y = area.top; y <= area.bottom; y++) {
      for (let x = area.left; x <= area.right; x++) {
        const text = sheet.rows[y]?.[x] ?? ''
        count += text.length
        if (count > 72000) throw Error('原始单元格内容过长，请缩小选区。')
        pairs.push(address(y, x) + ' ' + JSON.stringify(text))
      }
    }
    return [
      'sheet = ' + JSON.stringify(sheet.name),
      'range = ' + pick.range,
      '下列每行是地址和原值（JSON 字符串，保留原始公式）。',
      ...pairs,
    ].join('\n')
  }
  throw Error('选区和当前作品不匹配，请重新选择。')
}
export function limitPage(deck: Deck, input: DeckChanges, pick: WorkSelection, allowNotes: boolean) {
  const single = input.pages?.[0]
  if (
    pick.kind !== 'slides' ||
    !deck.slides[pick.page - 1] ||
    input.pages?.length !== 1 ||
    !single ||
    single.page !== pick.page ||
    input.additions?.length ||
    input.order !== undefined ||
    input.remove?.length
  )
    throw Error('本轮只可改选中页的文字。请在 pages 中提交这一个原始页码，不得增加、删除或排序。')
  if (!allowNotes && single.notes !== undefined) throw Error('本轮未授权修改讲者备注，请省略 notes。')
}
function inside(r: Range, row: number, col: number) {
  return row >= r.top && row <= r.bottom && col >= r.left && col <= r.right
}
type Change = { sheet: string; cell: string; after: string }
/** Check the entire formula graph, including branches which might only run after future edits.
 * Look up the proposed value first so the order of a group of edits never affects the check. */
export function limitCells(book: Workbook, changes: Change[], pick: WorkSelection) {
  if (pick.kind !== 'sheet') throw Error('请选择要修订的工作表范围。')
  const { area, sheet } = selectedCells(book, pick)
  const values = new Map<string, string>()
  for (const entry of changes) {
    const at = parseAddress(entry.cell)
    if (entry.sheet !== sheet.name || !at || !inside(area, ...at))
      throw Error('只允许更改所选工作表的 ' + pick.range + ' 内的单元格。')
    values.set(address(...at), entry.after)
  }
  const queue = [...values.keys()]
  const seen = new Set(queue)
  let budget = 80000
  const add = (row: number, col: number) => {
    if (--budget < 0) throw Error('公式引用过多，请减少同批修订的单元格。')
    const key = address(row, col)
    if (!seen.has(key)) {
      seen.add(key)
      queue.push(key)
    }
  }
  const check = (ref: Extract<Formula, { kind: 'ref' }>) => {
    if ((ref.sheet && ref.sheet.toLowerCase() !== sheet.name.toLowerCase()) || !inside(area, ...ref.at))
      throw Error('新公式只能引用选区内的单元格，包括间接引用。请扩选相关格再修改。')
  }
  const walk = (node: Formula): void => {
    switch (node.kind) {
      case 'literal':
        return
      case 'ref':
        check(node)
        add(...node.at)
        return
      case 'range': {
        check(node.from)
        check(node.to)
        const [y, x] = node.from.at,
          [yy, xx] = node.to.at
        for (let i = Math.min(y, yy); i <= Math.max(y, yy); i++)
          for (let j = Math.min(x, xx); j <= Math.max(x, xx); j++) add(i, j)
        return
      }
      case 'call':
        node.args.forEach(walk)
        return
      case 'unary':
        walk(node.arg)
        return
      case 'binary':
        walk(node.left)
        walk(node.right)
        return
    }
  }
  for (const key of queue) {
    const [r, c] = parseAddress(key)!
    const raw = values.get(key) ?? sheet.rows[r]?.[c] ?? ''
    if (raw.startsWith('=')) walk(parseFormula(raw))
  }
}
