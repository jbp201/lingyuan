import { decodeText } from '../../ingest'
import { uid, type Source } from '../../model'
import { readCsl } from '../csl'
import { parseSources } from '../exchange'
import { jsonRecords } from '../zotero'
import { citation, type Feed } from './material'
import { limits, type FileKind } from './model'

/** The normal library importer intentionally merges duplicates. Split the raw
 * search result into bibliographic records before invoking that parser so every
 * occurrence survives for independent manual review, even when keys repeat. */
function* ris(text: string) {
  let entry: string[] = []
  for (const line of text.split('\n')) {
    if (/^\s*TY[ \t]*-/.test(line)) {
      if (entry.length) yield entry.join('\n')
      entry = [line.trimStart()]
      continue
    }
    if (/^\s*ER[ \t]*-/.test(line)) {
      if (!entry.length) throw new Error('遇到缺少 TY 的 RIS 结束行。')
      yield [...entry, line].join('\n')
      entry = []
    } else if (entry.length) entry.push(line)
    else if (line.trim() && !/^\s*[#%]/.test(line))
      throw new Error('RIS 中有不属于任何 TY 记录的内容，请核对导出格式。')
  }
  if (entry.length) yield entry.join('\n')
}
function* bib(text: string) {
  let i = 0
  const head = /@([a-z]+)\s*([{(])/iy
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i++
      continue
    }
    if (text[i] === '%') {
      const n = text.indexOf('\n', i)
      i = n < 0 ? text.length : n + 1
      continue
    }
    head.lastIndex = i
    const match = head.exec(text)
    if (!match)
      throw new Error('BibTeX 在第 ' + text.slice(0, i).split('\n').length + ' 行无法识别条目开头。')
    const open = match[2],
      close = open === '{' ? '}' : ')'
    i = head.lastIndex
    let depth = 1,
      braces = 0,
      quoted = false
    for (; i < text.length; i++) {
      const ch = text[i]
      if (ch === '\\') {
        i++
        continue
      }
      if (open === '(') {
        if (ch === '"' && !braces) quoted = !quoted
        if (ch === '{') braces++
        if (ch === '}') braces--
        if (braces || quoted) continue
      }
      if (ch === open) depth++
      if (ch === close && --depth === 0) {
        i++
        break
      }
    }
    if (depth !== 0) throw new Error('BibTeX 条目括号没有配对，未导入本批。')
    if (/^(comment|preamble|string)$/i.test(match[1])) continue
    // Use braces for the library parser so a parenthesis inside a quoted title
    // cannot close the record early.
    yield '@' + match[1] + '{' + text.slice(head.lastIndex, i - 1) + '}'
  }
}
function split(text: string, kind: FileKind): Iterable<unknown> {
  if (kind === 'RIS') return ris(text)
  if (kind === 'BibTeX') return bib(text)
  try {
    const data = JSON.parse(text)
    if (data?.format === 'lingyuan.screening')
      throw new Error('任务、回执和备份请使用对应的 JSON 导入入口。')
    return jsonRecords(data)
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error('JSON 结构不完整，未导入本批。')
    throw e
  }
}

export async function rawFeed(
  file: File,
  n: number,
  signal: AbortSignal,
  step: (s: string) => void,
): Promise<Feed> {
  if (!/\.(ris|bib|bibtex|json)$/i.test(file.name))
    throw new Error('请选择 RIS、BibTeX 或 CSL JSON 题录文件。')
  if (file.size > 8 * 1024 * 1024) throw new Error('单份原始题录文件请控制在 8 MB 以内。')
  const kind: FileKind = /\.ris$/i.test(file.name)
    ? 'RIS'
    : /\.json$/i.test(file.name)
      ? 'CSL JSON'
      : 'BibTeX'
  const text = decodeText(new Uint8Array(await file.arrayBuffer()))
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
  if (!text || text.includes('\uFFFD'))
    throw new Error('文件为空或出现无法识别的字符，请另存为 UTF-8 后重试。')
  const items: Source[] = []
  let original = 0,
    skipped = 0
  for (const raw of split(text, kind)) {
    if (original % 64 === 0) {
      step('逐条核对 ' + kind + ' · ' + original)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
    }
    original++
    if (kind === 'CSL JSON' && raw && typeof raw === 'object') {
      const z = raw as { itemType?: string; data?: { itemType?: string } }
      if (['note', 'attachment', 'annotation'].includes(z.itemType || z.data?.itemType || '')) {
        skipped++
        continue
      }
    }
    if (items.length >= limits.records) throw new Error('单个项目最多 8,000 条，请缩小检索结果范围。')
    try {
      const parsed = kind === 'CSL JSON' ? readCsl(JSON.stringify([raw])) : parseSources(String(raw))
      if (parsed.length !== 1) throw new Error('未能唯一识别题录，请检查条目边界。')
      items.push(citation(parsed[0], String(original)))
    } catch (e) {
      throw new Error(
        `${kind} 第 ${original} 条 · ${e instanceof Error ? e.message : '格式错误。'}本次选择未加入。`,
      )
    }
  }
  signal.throwIfAborted()
  if (!items.length) throw new Error('没有可用的书目记录，请核对文件类型。')
  return {
    id: uid(),
    title: file.name,
    label: '来源 ' + (n + 1),
    date: '',
    strategy: '',
    items,
    raw: { kind, items, total: original, skipped },
  }
}
