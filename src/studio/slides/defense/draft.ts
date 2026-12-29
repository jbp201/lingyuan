import { readData, writeData } from '../../../core/storage'
import { bookStamp, digest, loadBook, makeSheet } from './sources'
import { themes } from '../outline'
import { isData } from '../data'
import { parseRange } from '../../sheets/ranges'
import type {
  Card,
  Excerpt,
  Material,
  PaperItem,
  PaperParts,
  PaperRef,
  Project,
  SheetItem,
  Statement,
} from './model'

type SavedBook = Pick<
  SheetItem,
  'source' | 'spec' | 'created' | 'updated' | 'revision' | 'sheetName' | 'title'
> & { stamp: string }
type SavedPaper = PaperRef & { source: 'paper' }
type SavedPart = SavedPaper | SavedBook
type SavedQuote = Omit<Excerpt, 'item'> & { item: SavedPaper }
type SavedCard = Omit<Card, 'material' | 'statement' | 'remarks'> & {
  material: SavedPart
  statement?: SavedQuote & Pick<Statement, 'placement'>
  remarks: SavedQuote[]
}
export interface Saved {
  version: 1
  token: string
  updated: number
  paper: string
  plan: Omit<Project, 'cards'> & { cards: SavedCard[] }
}

const path = (scope: string, id: string) =>
  'defense/v1/' + encodeURIComponent(scope) + '/' + encodeURIComponent(id)
const validStamp = (value: string) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const validPaper = (item: SavedPaper) =>
  item?.source === 'paper' &&
  typeof item.id === 'string' &&
  ['text', 'table', 'formula', 'figure', 'speaker'].includes(item.kind) &&
  Number.isSafeInteger(item.line) &&
  item.line >= 1 &&
  Number.isSafeInteger(item.end) &&
  item.end >= item.line &&
  Number.isSafeInteger(item.size) &&
  item.size >= 0 &&
  validStamp(item.stamp)
const validBook = (item: SavedBook) =>
  item?.source === 'workbook' &&
  typeof item.spec?.work === 'string' &&
  typeof item.spec.area === 'string' &&
  !!parseRange(item.spec.area) &&
  Number.isSafeInteger(item.spec.sheet) &&
  item.spec.sheet >= 0 &&
  typeof item.spec.firstHeader === 'boolean' &&
  typeof item.sheetName === 'string' &&
  typeof item.title === 'string' &&
  Number.isFinite(item.updated) &&
  Number.isFinite(item.revision) &&
  Number.isFinite(item.created) &&
  validStamp(item.stamp)
const validSpan = (range: { start: number; end: number }, size: number) =>
  Number.isSafeInteger(range?.start) &&
  range.start >= 0 &&
  Number.isSafeInteger(range.end) &&
  range.end > range.start &&
  range.end <= size
const validQuote = (part: SavedQuote) => validPaper(part?.item) && validSpan(part, part.item.size)
function validCard(card: SavedCard) {
  if (!card || !card.material || !Array.isArray(card.remarks) || !card.remarks.every(validQuote))
    return false
  const { material, span, statement, plot } = card
  if (material.source === 'paper' ? !validPaper(material) : !validBook(material)) return false
  if (span && (material.source !== 'paper' || !validSpan(span, material.size))) return false
  if (statement && (!validQuote(statement) || !['title', 'aside'].includes(statement.placement)))
    return false
  if (
    plot &&
    (!isData(plot.layout) ||
      !Array.isArray(plot.columns) ||
      !plot.columns.every(Number.isSafeInteger) ||
      !Number.isSafeInteger(plot.category) ||
      typeof plot.omitTotals !== 'boolean')
  )
    return false
  return (
    typeof card.id === 'string' &&
    typeof card.notes === 'string' &&
    typeof card.title === 'string' &&
    typeof card.unit === 'string' &&
    ['quote', 'bullets'].includes(card.textStyle)
  )
}
export async function previous(scope: string, id: string): Promise<Saved | undefined> {
  const entry = await readData<Saved | undefined>(path(scope, id), undefined)
  if (!entry) return
  if (
    entry.version !== 1 ||
    !entry.plan ||
    !Array.isArray(entry.plan.cards) ||
    entry.plan.cards.length > 300 ||
    !entry.plan.cards.every(validCard) ||
    new Set(entry.plan.cards.map((c) => c.id)).size !== entry.plan.cards.length ||
    typeof entry.plan.title !== 'string' ||
    typeof entry.plan.theme !== 'string' ||
    !Object.hasOwn(themes, entry.plan.theme) ||
    typeof entry.plan.coverAuthor !== 'boolean' ||
    typeof entry.plan.includeNames !== 'boolean' ||
    typeof entry.plan.includeSources !== 'boolean' ||
    !Number.isFinite(entry.plan.minutes) ||
    !Number.isFinite(entry.updated) ||
    typeof entry.token !== 'string' ||
    !validStamp(entry.paper)
  )
    throw new Error('本机草稿格式不受支持，尚未覆盖旧内容。')
  return entry
}
async function commit(
  scope: string,
  id: string,
  expected: string | undefined,
  next: Saved | null,
  signal: AbortSignal,
) {
  const key = path(scope, id)
  const write = async () => {
    const latest = await previous(scope, id)
    signal.throwIfAborted()
    if (latest?.token !== expected)
      throw new Error('另一处已更新编排草稿。请先保留当前成果，再重新打开文稿。')
    await writeData(key, next)
  }
  if (window.navigator?.locks) await window.navigator.locks.request(key, write)
  else await write()
}
export async function discard(scope: string, id: string, token: string, signal: AbortSignal) {
  await commit(scope, id, token, null, signal)
}

const hashOf = (item: PaperItem) => digest([item.kind, item.heading, item.text, item.caption, item.figure])

/** Save only editorial fields and locators. Do not duplicate paragraphs, raster data,
 * sheet cells or speaker excerpts from the user's papers in a second document. */
export async function savePlan(
  scope: string,
  id: string,
  project: Project,
  stamp: string,
  expected: string | undefined,
  signal: AbortSignal,
) {
  const known = new Map<Material, SavedPart>()
  async function paperRef(item: PaperItem): Promise<SavedPaper> {
    const prior = known.get(item)
    if (prior?.source === 'paper') return prior
    const ref: SavedPaper = item.lost
      ? { ...item.lost, source: 'paper' }
      : {
          source: 'paper',
          id: item.id,
          kind: item.kind,
          line: item.line,
          end: item.end,
          size: item.text.length,
          stamp: await hashOf(item),
        }
    known.set(item, ref)
    return ref
  }
  async function ref(item: Material): Promise<SavedPart> {
    if (item.source === 'paper') return paperRef(item)
    const prior = known.get(item)
    if (prior) return prior
    const { source, spec, created, updated, revision, sheetName, title } = item
    const value = {
      source,
      spec,
      created,
      updated,
      revision,
      sheetName,
      title,
      stamp: item.lostStamp ?? (await bookStamp(item)),
    }
    known.set(item, value)
    return value
  }
  const quote = async (part: Excerpt): Promise<SavedQuote> => ({
    item: await paperRef(part.item),
    start: part.start,
    end: part.end,
  })
  const cards: SavedCard[] = []
  for (const card of project.cards) {
    signal.throwIfAborted()
    const { material, statement, remarks, ...editorial } = card
    const copies: SavedQuote[] = []
    for (const part of remarks) copies.push(await quote(part))
    cards.push({
      ...editorial,
      material: await ref(material),
      statement: statement ? { ...(await quote(statement)), placement: statement.placement } : undefined,
      remarks: copies,
    })
  }
  const saved: Saved = {
    version: 1,
    token: crypto.randomUUID(),
    updated: Date.now(),
    paper: stamp,
    plan: { ...project, cards },
  }
  signal.throwIfAborted()
  await commit(scope, id, expected, saved, signal)
  return saved
}

function missing(item: SavedPaper): PaperItem {
  return {
    source: 'paper',
    id: item.id,
    line: item.line,
    end: item.end,
    chapter: '',
    ancestors: [],
    kind: item.kind,
    heading: '原文待重选',
    label: '原文待重选',
    text: '',
    problem: '原文或所在章节已变化，无法唯一定位。请重新选择。',
    lost: item,
  }
}
function missingBook(item: SavedBook): SheetItem {
  const { stamp, ...info } = item
  return {
    ...info,
    kind: 'sheet',
    lostStamp: stamp,
    grid: { header: [], rows: [] },
    errors: 0,
    blanks: 0,
    problem: '工作簿、工作表或数据范围已变化，请重新选择并核对。',
  }
}

/** A removed or ambiguous source stays visibly unresolved. Never silently substitute
 * another sheet, another chapter or an identically named but different file. */
export async function resumePlan(
  scope: string,
  saved: Saved,
  parts: PaperParts,
  stamp: string,
  signal: AbortSignal,
  step: (s: string) => void,
) {
  const changed = saved.paper !== stamp
  const blobs = new Map<string, SheetItem>()
  const bookGroups = new Map<string, Map<string, SavedBook>>()
  const sheetsKey = (ref: SavedBook) => JSON.stringify([ref.spec, ref.revision, ref.stamp])
  for (const card of saved.plan.cards) {
    const ref = card.material
    if (ref.source !== 'workbook') continue
    if (!bookGroups.has(ref.spec.work)) bookGroups.set(ref.spec.work, new Map())
    bookGroups.get(ref.spec.work)!.set(sheetsKey(ref), ref)
  }
  let n = 0
  for (const [work, refs] of bookGroups) {
    signal.throwIfAborted()
    step(`核对工作簿 ${++n} / ${bookGroups.size}`)
    const book = await loadBook(scope, work, signal).catch(() => undefined)
    signal.throwIfAborted()
    for (const [key, ref] of refs) {
      let item = missingBook(ref)
      try {
        if (
          book &&
          book.revision === ref.revision &&
          book.created === ref.created &&
          book.updated === ref.updated &&
          book.title === ref.title
        ) {
          const row = makeSheet(book, ref.spec)
          if ((await bookStamp(row)) === ref.stamp) item = row
        }
      } catch {
        /* Retain the unresolved locator and editable personal notes. */
      }
      blobs.set(key, item)
      signal.throwIfAborted()
    }
  }
  const direct = new Map(parts.items.map((item) => [item.id, item]))
  const pool = new Map<string, PaperItem[]>()
  if (changed)
    for (const item of parts.items) {
      const shape = item.kind + ':' + item.text.length
      if (!pool.has(shape)) pool.set(shape, [])
      pool.get(shape)!.push(item)
    }
  const hashes = new Map<PaperItem, string>()
  const found = new Map<string, PaperItem>()
  async function paper(ref: SavedPaper) {
    const key = ref.id + ':' + ref.stamp
    const cached = found.get(key)
    if (cached) return cached
    const hit = direct.get(ref.id)
    const candidates = changed ? (pool.get(ref.kind + ':' + ref.size) ?? []) : hit ? [hit] : []
    let selected: PaperItem | undefined
    for (const item of candidates) {
      signal.throwIfAborted()
      if (!hashes.has(item)) hashes.set(item, await hashOf(item))
      if (hashes.get(item) !== ref.stamp) continue
      if (selected) {
        selected = undefined
        break
      }
      selected = item
    }
    const result = selected ?? missing(ref)
    found.set(key, result)
    return result
  }
  const piece = async (q: SavedQuote): Promise<Excerpt> => ({ ...q, item: await paper(q.item) })
  const cards: Card[] = []
  for (const card of saved.plan.cards) {
    signal.throwIfAborted()
    step(`定位原文 ${cards.length + 1} / ${saved.plan.cards.length}`)
    const { material, statement, remarks } = card
    const notes: Excerpt[] = []
    for (const part of remarks) notes.push(await piece(part))
    cards.push({
      ...card,
      material: material.source === 'paper' ? await paper(material) : blobs.get(sheetsKey(material))!,
      statement: statement ? { ...(await piece(statement)), placement: statement.placement } : undefined,
      remarks: notes,
    })
  }
  const stale = cards.filter(
    (c) => c.material.problem || c.statement?.item.problem || c.remarks.some((r) => r.item.problem),
  ).length
  return { project: { ...saved.plan, cards }, stale, changed }
}
