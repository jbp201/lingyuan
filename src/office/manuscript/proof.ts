import { compareText } from '../../studio/documents/review/compare'
import { flags } from '../../toolkit/compare'
import { sourceLabels } from '../../studio/research/citations'
import type { Source } from '../../studio/model'
import { indexPaper, type DocumentCopy, type Indexed, type Mark, type Place } from './index-paper'

export const filters = {
  added: '新增',
  removed: '移除',
  cite: '引文',
  picture: '插图',
  table: '表格',
  note: '脚注',
  number: '数字与单位',
  meaning: '条件与否定',
  space: '仅空白',
  asset: '题录或原图',
}
export type Tag = keyof typeof filters
export type Side = Place & { marks: Mark[] }
export type FieldChange = { field: string; before: string; after: string }
export type Difference = {
  title: string
  before: Side
  after: Side
  tags: Tag[]
  fields?: FieldChange[]
  added?: Mark[]
  removed?: Mark[]
}
function side(doc: Indexed, from: number, to: number): Side {
  const token = doc.place(from, to)
  return { ...token, marks: doc.overlap(token) }
}
const fieldsOf = (r: Source | undefined): Record<string, string> => ({
  题名: r?.title || '',
  作者: r?.authors.join('、') || '',
  年份: r?.year || '',
  DOI: r?.doi || '',
  链接: r?.url || '',
  期刊或会议: r?.publication || '',
  卷: r?.volume || '',
  期: r?.issue || '',
  页码: r?.pages || '',
  出版地: r?.place || '',
  出版方: r?.publisher || '',
  类型: r ? sourceLabels[r.type] : '',
  来源: r?.provenance === 'local' ? '本机' : r?.provenance || '',
  提示: r?.flag === 'withdrawn' ? '已标注撤稿' : r?.flag === 'correction' ? '已标注更正' : '',
})
function groups(list: Source[]) {
  const result = new Map<string, Source[]>()
  for (const r of list) {
    const group = result.get(r.key)
    if (group) group.push(r)
    else result.set(r.key, [r])
  }
  return result
}

function sourceDelta(old: Source[], fresh: Source[]): FieldChange[] {
  if (old.length > 1 || fresh.length > 1) {
    if (JSON.stringify(old.map(fieldsOf)) === JSON.stringify(fresh.map(fieldsOf))) return []
    const name = (rows: Source[]) =>
      rows.length +
      ' 条' +
      (rows.length > 1 ? '，同键记录不唯一' : '') +
      rows
        .slice(0, 3)
        .map((v) => ' · ' + (v.title || v.doi || '缺少题名'))
        .join('') +
      (rows.length > 3 ? '…' : '')
    return [{ field: '标识对应的题录', before: name(old), after: name(fresh) }]
  }
  const a = fieldsOf(old[0]),
    b = fieldsOf(fresh[0])
  return Object.keys(a)
    .filter((k) => a[k] !== b[k])
    .map((k) => ({ field: k, before: a[k], after: b[k] }))
}

/** Metadata is only comparable when both choices are actual saved works.
 * Avoid displaying private annotations, PDF bindings and uncited items. */
function assets(a: Indexed, b: Indexed): Difference[] {
  if (!a.paper || !b.paper) return []
  const result: Difference[] = []
  const refsA = groups(a.paper.references),
    refsB = groups(b.paper.references)
  for (const [key, mark] of a.refs) {
    const next = b.refs.get(key)
    if (!next) continue
    const fields = sourceDelta(refsA.get(key) ?? [], refsB.get(key) ?? [])
    if (!fields.length) continue
    result.push({
      title: '题录变化',
      before: { ...mark, marks: [mark] },
      after: { ...next, marks: [next] },
      tags: ['cite', 'asset'],
      fields,
    })
  }
  for (const [key, mark] of a.pictures) {
    const next = b.pictures.get(key)
    if (!next) continue
    const left = a.image(key),
      right = b.image(key)
    if (left?.data === right?.data && left?.width === right?.width && left?.height === right?.height)
      continue

    const describe = (image: typeof left) =>
      image ? image.format.toUpperCase() + ' · ' + image.width + ' × ' + image.height : '无可显示的原图'
    result.push({
      title: !left ? '补有原图' : !right ? '缺少原图' : '原图数据变化',
      before: { ...mark, marks: [mark] },
      after: { ...next, marks: [next] },
      tags: ['picture', 'asset'],
      fields: [
        { field: '插图标识', before: key, after: key },
        ...(describe(left) === describe(right)
          ? []
          : [{ field: '尺寸格式', before: describe(left), after: describe(right) }]),
      ],
    })
  }
  return result
}

function markKey(m: Mark) {
  return m.kind === 'table' ? 'table' : m.kind + ' ' + m.key
}
function changedMarkers(list: Mark[], other: Mark[]) {
  const available = new Map<string, number>()
  for (const mark of other) {
    const key = markKey(mark)
    available.set(key, (available.get(key) ?? 0) + 1)
  }
  return list.filter((mark) => {
    const key = markKey(mark)
    const count = available.get(key) ?? 0
    if (!count) return true
    available.set(key, count - 1)
    return false
  })
}

function textRow(before: Side, after: Side, old: string, fresh: string): Difference {
  const tags = new Set<Tag>()
  if (!old.trim() && fresh.trim()) tags.add('added')
  if (!fresh.trim() && old.trim()) tags.add('removed')
  for (const token of [...before.marks, ...after.marks]) tags.add(token.kind)
  for (const flag of flags(old, fresh)) if (flag !== 'text') tags.add(flag)
  const title = tags.has('added')
    ? '新增正文'
    : tags.has('removed')
      ? '移除正文'
      : tags.has('space')
        ? '空白变化'
        : '改写正文'
  const removed = changedMarkers(before.marks, after.marks)
  const added = changedMarkers(after.marks, before.marks)
  if (added.length) tags.add('added')
  if (removed.length) tags.add('removed')
  return { title, before, after, tags: [...tags], removed, added }
}

// Fold only line endings for the diff. Keep exact offsets in each original
// so a Windows draft and an LF copy do not mark every paragraph as edited.
function folded(raw: string) {
  const pairs: number[] = []
  const text = raw.replace(/\r\n?/g, (s, at: number) => {
    if (s.length === 2) pairs.push(at - pairs.length)
    return '\n'
  })
  function locate(index: number) {
    let lo = 0,
      hi = pairs.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (pairs[mid] < index) lo = mid + 1
      else hi = mid
    }
    return index + lo
  }
  return { text, locate }
}
export function comparePapers(old: DocumentCopy, current: DocumentCopy) {
  if (Math.max(old.text.length, current.text.length) > 400000)
    throw Error('单侧正文超过 40 万字符，请按章节在文稿审阅中核对。')
  const a = indexPaper(old),
    b = indexPaper(current)
  const records = assets(a, b)
  const former = folded(a.text),
    now = folded(b.text)
  let moved = 0
  const edits = compareText(former.text, now.text).map((edit) => {
    const start = edit.start + moved
    moved += edit.after.length - edit.before.length
    const left = side(a, former.locate(edit.start), former.locate(edit.start + edit.before.length))
    const right = side(b, now.locate(start), now.locate(start + edit.after.length))
    if (
      b.text.slice(right.from, right.to).replace(/\r\n?/g, '\n') !== edit.after ||
      a.text.slice(left.from, left.to).replace(/\r\n?/g, '\n') !== edit.before
    )
      throw Error('差异位置无法核对，请重新载入。')
    return textRow(left, right, edit.before, edit.after)
  })

  const rows = [...edits, ...records].sort((x, y) => x.after.from - y.after.from)
  const totals = new Map<Tag, number>()
  for (const row of rows) for (const tag of row.tags) totals.set(tag, (totals.get(tag) ?? 0) + 1)
  return { a, b, rows, totals, edits: edits.length, records: records.length }
}
export type Comparison = ReturnType<typeof comparePapers>
