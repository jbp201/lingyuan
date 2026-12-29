import type { StudioProps } from '../studio/contract'
import { searchCatalog } from '../studio/research/catalog'
import { sourceLabels } from '../studio/research/citations'
import { canonicalDoi } from './doi'
import { changed, flagLabel, publication, ready } from './record'
import { indexed } from './results'
import { maxLookups, type PaperRow, type Publication } from './model'

type Read = NonNullable<StudioProps['readPublic']>
export type Lookup =
  | { status: 'working' }
  | { status: 'failed'; reason: string }
  | { status: 'received'; at: number; record: Publication }

export function requestedIds(dois: string[]) {
  const unique = [...new Set(dois)]
  if (!unique.length) throw Error('请先勾选需要核对的 DOI。')
  if (unique.length > maxLookups) throw Error('每批最多核对 ' + maxLookups + ' 个 DOI。')
  for (const id of unique)
    if (!id || canonicalDoi(id) !== id) throw Error('有一项不是独立的 DOI，已停止核对。')
  return unique
}

async function lookup(doi: string, read: Read, signal: AbortSignal) {
  const expected = 'https://api.crossref.org/works/' + encodeURIComponent(doi)
  let problem = ''
  let authorCount = 0
  let hasPages = false
  const results = await searchCatalog({ terms: doi, provider: 'crossref' }, signal, async (url, stop) => {
    if (url !== expected) throw Error('请求超出了所选 DOI。')
    signal.throwIfAborted()
    stop.throwIfAborted()
    const text = await read(expected, stop).catch((error: unknown) => {
      if (error instanceof Error && /\b404\b/.test(error.message))
        problem = 'Crossref 未找到该 DOI 的记录，请核查标识符或登记机构。'
      throw error
    })
    stop.throwIfAborted()
    if (text.length > 4000000) {
      problem = '索引返回的记录过大，无法在本机完整核对。'
      throw Error(problem)
    }
    let body
    try {
      body = JSON.parse(text)
    } catch {
      problem = '索引返回的内容不完整，无法核对。'
      throw Error(problem)
    }
    const item = body?.message
    if (
      !item ||
      Array.isArray(item.items) ||
      canonicalDoi(item.DOI) !== doi ||
      (body.status && body.status !== 'ok')
    ) {
      problem = '索引没有返回相同 DOI 的单条题录，未采用。'
      throw Error(problem)
    }
    authorCount = Array.isArray(item.author) ? item.author.length : 0
    hasPages = item.page != null
    if (authorCount > 160) {
      problem = '索引返回的作者过多，请到原始记录核对。'
      throw Error(problem)
    }
    // The library handles field normalization, timeouts, cancellation and
    // per-provider pacing. No public URL, abstract or private text is stored.
    return text
  })
  signal.throwIfAborted()
  if (problem) throw Error(problem)
  if (results.issues.length) throw Error(results.issues.join(' '))
  const record = publication(results.items[0])
  if (!record || record.doi !== doi || results.items.length !== 1)
    throw Error('没有足够的题录字段，无法核对。')
  if (authorCount !== record.authors.length) throw Error('部分作者字段无法完整读取，请到原始记录核对。')
  // An article number returned without a page range is not a page locator.
  if (!hasPages) delete record.pages
  return record
}

/** Called only from the explicit, DOI-only confirmation screen. */
export async function verifyDois(
  input: string[],
  read: Read,
  signal: AbortSignal,
  emit: (doi: string, state: Lookup) => void,
) {
  const ids = requestedIds(input)
  for (const id of ids) {
    signal.throwIfAborted()
    emit(id, { status: 'working' })
    try {
      const record = await lookup(id, read, signal)
      signal.throwIfAborted()
      emit(id, { status: 'received', at: Date.now(), record })
    } catch (e) {
      signal.throwIfAborted()
      emit(id, { status: 'failed', reason: e instanceof Error ? e.message : '核对失败，请稍后重试。' })
    }
  }
}

export function comparison(row: PaperRow, result: Publication) {
  const previous = row.accepted?.record ?? indexed(row)
  const fields: [string, string | undefined, string | undefined][] = [
    ['题名', previous ? previous.title : row.mention?.title, result.title],
    ['作者', previous ? previous.authors.join('、') : row.mention?.authors, result.authors.join('、')],
    ['年份', previous ? previous.year : row.mention?.year, result.year],
    ['来源', previous ? previous.publication : row.mention?.publication, result.publication],
    [
      '类型',
      previous && previous.type !== 'other' ? sourceLabels[previous.type] : undefined,
      result.type === 'other' ? undefined : sourceLabels[result.type],
    ],
    ['卷', previous?.volume, result.volume],
    ['期', previous?.issue, result.issue],
    ['页码', previous?.pages, result.pages],
    ['出版者', previous?.publisher, result.publisher],
    ['出版地', previous?.place, result.place],
    ['提示', previous && flagLabel(previous), flagLabel(result)],
  ]
  const rows = fields
    .filter(([, a, b]) => a || b)
    .map(([label, before, after]) => {
      const state = changed(before, after) ? 'different' : !before ? 'added' : !after ? 'missing' : 'same'
      return { label, before, after, state }
    })
  return {
    rows,
    complete: ready(result),
    different: rows.some((r) => r.state === 'different' || r.state === 'missing'),
    hasRecord: !!previous,
  }
}
