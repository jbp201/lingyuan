import type { WebSource } from '../engine'
import type { ChatEntry } from '../core/types'
import type { Worksheet } from '../studio/model'

type Receipt = Pick<ChatEntry, 'sharedSources' | 'rounds'>

const inline = (value: string) => value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()

export function uniqueSources(entry: Receipt) {
  const found = new Map<string, WebSource>()
  const add = (source: WebSource) => {
    let url: URL
    try {
      url = new URL(source.url)
    } catch {
      return
    }
    const key = url.href
    if (
      !/^https?:$/u.test(url.protocol) ||
      url.username ||
      url.password ||
      key.length > 3072 ||
      Array.from(url.searchParams.keys()).some((k) =>
        /(?:^|_)(?:token|passcode|password|access_key|api_?key|signature|sig|auth)$/iu.test(k),
      )
    )
      return
    const prior = found.get(key)
    const main = prior?.cited && !source.cited ? prior : source
    const other = main === prior ? source : prior
    found.set(key, {
      url: key,
      title: inline(main.title) || inline(other?.title ?? '') || url.hostname,
      date: inline(main.date || other?.date || ''),
      snippet: inline(main.snippet || other?.snippet || ''),
      cited: main.cited,
      at: main.at?.length ? main.at : (other?.at ?? []),
    })
  }
  entry.sharedSources?.forEach(add)
  for (const round of entry.rounds ?? []) round.web?.sources.forEach(add)
  return [...found.values()].sort((a, b) => Number(b.cited) - Number(a.cited))
}

export function preferredSources(sources: WebSource[]) {
  const cited = sources.filter((s) => s.cited)
  return cited.length ? cited : sources
}

export function sourceList(entry: Receipt) {
  const list = preferredSources(uniqueSources(entry))
  if (!list.length) return ''
  return (
    '\n\n## ' +
    (list[0].cited ? '引用来源' : '检索材料') +
    '\n\n' +
    list
      .map(
        (v, i) =>
          i + 1 + '. [' + v.title.replace(/[\\[\]\r\n]/gu, ' ') + '](' + v.url.replaceAll(')', '%29') + ')',
      )
      .join('\n')
  )
}

export function contextText(text: string, source: WebSource) {
  const first = source.at.find(
    (a) =>
      Number.isInteger(a.from) &&
      Number.isInteger(a.to) &&
      a.from >= 0 &&
      a.from < a.to &&
      a.to <= text.length,
  )
  if (!first) return ''
  // A provider may mark only its citation marker. Preserve the surrounding
  // sentence instead of showing an isolated number or half a word.
  const start = Math.max(0, first.from - 105)
  const before = text.slice(start, first.from)
  const boundary = before.search(/[^。！？\n]*$/u)
  const after = text.slice(first.to, first.to + 105)
  const stop = after.search(/[。！？\n]/u)
  const left = boundary === before.length ? Math.max(0, before.length - 65) : boundary
  const right = stop < 0 ? after.length : stop + 1
  const passage = before.slice(left) + text.slice(first.from, first.to) + after.slice(0, right)
  return inline(passage.replace(/^\s*#{1,6}\s+/gmu, ''))
    .replace(/^[\uDC00-\uDFFF]/u, '')
    .slice(0, 260)
    .replace(/[\uD800-\uDBFF]$/u, '')
}

const literal = (value: string) => (/^[=+\-@]/u.test(value) ? "'" + value : value)
export function sourceSheet(items: WebSource[], text: string, names: string[] = []): Worksheet {
  let name = '网页来源'
  for (let i = 2; names.includes(name); i++) name = '网页来源 ' + i
  return {
    name,
    rows: [
      [
        '来源类型',
        '网页标题',
        '站点',
        '发布日期',
        '原文链接',
        '服务返回的摘要',
        '对应回答片段',
        '核对状态',
        '核对备注',
      ],
      ...items.map((s) =>
        [
          s.cited ? '回答有引用' : '仅检索到',
          s.title,
          new URL(s.url).hostname,
          s.date,
          s.url,
          s.snippet,
          contextText(text, s),
          '待核对',
          '',
        ].map(literal),
      ),
    ],
  }
}

export function references(sources: WebSource[], max = 24000) {
  const picks = preferredSources(sources)
  const label = picks[0]?.cited ? '引用来源' : '网页检索材料'
  const hint = picks[0]?.cited
    ? '以下为模型服务返回的网页引用，请核对原文。'
    : '服务只返回检索记录，未标出逐处引用。请查阅原文后再引用。'
  const lines = [label, hint]
  let count = 0,
    total = label.length + hint.length + 4
  for (const item of picks) {
    const title = item.title.replace(/[\\\[\]*_\x60|<>~$]/gu, ' ')
    const line = count + 1 + '. ' + title + (item.date ? '　' + item.date : '') + '\n' + item.url
    if (total + line.length + 2 > max) break
    total += line.length + 2
    lines.push(line)
    count++
  }
  if (!count) throw Error('缺少能放入文件的网页出处。')
  return { text: lines.join('\n\n'), count, total: picks.length, cited: picks[0].cited }
}
