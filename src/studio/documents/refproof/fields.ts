import type { Paper, Source } from '../../model'
import { findDoi } from '../../research/citations'
import { inspect, sameDoi, validKey, type Entry } from './audit'

const names = {
  title: '题名',
  authors: '作者',
  year: '年份',
  doi: 'DOI',
  publication: '期刊或会议录',
  publisher: '出版社或学校',
  place: '出版地',
  volume: '卷',
  issue: '期',
  pages: '页码或文章号',
  url: '来源网址',
}
type Key = keyof typeof names

/** The model has no per-field provenance. Never mix hand-supplied values
 * into a record attributed to an index, a flagged record or a reading link. */
export function blankFields(paper: Paper, row: Entry) {
  const source = row.source
  const keys = new Set<Key>()
  if (
    !source ||
    paper.references[row.index] !== source ||
    source.provenance !== 'local' ||
    source.flag ||
    source.readings?.length ||
    !validKey(source.key) ||
    paper.references.some((s, i) => s.key === source.key && i !== row.index)
  )
    return keys
  if (!source.title.trim()) keys.add('title')
  if (!source.authors.some((a) => a.trim())) keys.add('authors')
  if (!source.year?.trim()) keys.add('year')
  if ((source.type === 'journal' || source.type === 'conference') && !source.publication?.trim())
    keys.add('publication')
  if ((source.type === 'book' || source.type === 'thesis') && !source.publisher?.trim())
    keys.add('publisher')
  if (source.type === 'online' && !source.url?.trim() && !source.doi?.trim()) keys.add('url')
  if (!keys.size) return keys
  if (source.type === 'journal') {
    if (!source.volume?.trim()) keys.add('volume')
    if (!source.issue?.trim()) keys.add('issue')
  }
  if (source.type !== 'online' && !source.pages?.trim()) keys.add('pages')
  if (!source.doi?.trim()) keys.add('doi')
  return keys
}

export function supplement(paper: Paper, row: Entry, input: Source) {
  const allowed = blankFields(paper, row),
    original = row.source
  if (!original || !allowed.size || input.key !== original.key || input.type !== original.type)
    throw Error('此题录不支持在文稿里补缺。请重新选择。')
  const edited = { ...original }
  const changes: { name: string; value: string }[] = []
  for (const key of allowed) {
    if (key === 'authors') {
      const authors = input.authors.map((a) => a.trim()).filter(Boolean)
      if (!authors.length) continue
      edited.authors = authors
      changes.push({ name: names[key], value: authors.join('；') })
    } else {
      const value = input[key]?.trim()
      if (!value) continue
      if (/[\p{Cc}]/u.test(value)) throw Error(names[key] + ' 需填写为单行文字。')
      if (key === 'doi') {
        const doi = findDoi(value).toLowerCase()
        if (!doi) throw Error('请核对 DOI 写法。')
        if (paper.references.some((s) => sameDoi(s) === doi))
          throw Error('本稿已有相同 DOI 的题录。请先核对是否应改用已有题录。')
      }
      if (key === 'year' && !/^\d{4}$/.test(value)) throw Error('请填写四位年份。')
      if (key === 'url' && !/^https?:\/\/\S+$/i.test(value)) throw Error('请核对网址。')
      edited[key] = value
      changes.push({ name: names[key], value })
    }
  }
  if (!changes.length) throw Error('请至少补充一个空白项。')
  const next = {
    ...paper,
    references: paper.references.map((item, i) => (i === row.index ? edited : item)),
  }
  const after = inspect(next).attached[row.index]
  return { next, edited, changes, after }
}
