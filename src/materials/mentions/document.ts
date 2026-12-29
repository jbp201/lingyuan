import type { Attachment } from '../../core/types'
import type { CodeWorkspace } from '../../code/workspace'
import { documentKind, projectDocument } from '../../code/project-documents'
import { columnName } from '../../studio/sheets/delimited'
import { MAX_CONTEXT_CHARS } from '../../code/context-parts'
import type { FileChoice, FileQuery, Lines, ProjectQuote } from './project'

type Unit = '页' | '段' | '行'
export type Section = Lines & { sheet: number; header: boolean; columns?: number[] }
export type SelectedDocument = { range: Section; file: Attachment; issue?: string }
type Reader = {
  unit: Unit
  sheets?: string[]
  fields?: string[][]
  count: (sheet: number) => number
  load: (section: Section, check: () => void) => Promise<string[]>
}
export type DocumentSource = {
  unit: Unit
  sheets?: string[]
  fields?: string[][]
  count: Reader['count']
  initial: SelectedDocument
  length: number
  select: (section: Section) => Promise<SelectedDocument>
}

const span = (a: number, b: number) => String(a) + (a !== b ? '–' + b : '')
const groups = (rows: string[], unit: Unit): Reader => ({
  unit,
  count: () => rows.length,
  load: async ({ from, to }) => rows.slice(from - 1, to),
})

async function prepare(name: string, bytes: Uint8Array): Promise<Reader> {
  if (/\.pdf$/iu.test(name)) {
    const { openPdf, pageText } = await import('../../studio/pdf/pdf')
    const job = openPdf(bytes)
    let pages = 0
    try {
      pages = (await job.promise).numPages
    } finally {
      await job.destroy()
    }
    return {
      unit: '页',
      count: () => pages,
      async load({ from, to }, check) {
        const task = openPdf(bytes)
        try {
          const doc = await task.promise
          const rows: string[] = []
          let budget = MAX_CONTEXT_CHARS
          for (let n = from; n <= to; n++) {
            check()
            const text = (await pageText(doc, n)).trim()
            rows.push(text)
            budget -= text.length
            if (budget < 0) break
          }
          return rows
        } finally {
          await task.destroy()
        }
      },
    }
  }
  const { fileContent } = await import('../../studio/ingest')
  const content = await fileContent({ name, bytes })
  if (content.kind === 'document') {
    const { contentText } = await import('../../studio/library')
    return groups(
      contentText(content)
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean),
      '段',
    )
  }
  if (content.kind === 'slides') {
    // Never include speaker notes, hidden metadata or the original image.
    return groups(
      content.slides.map((slide) =>
        [slide.title, slide.subtitle, slide.body, slide.source].filter(Boolean).join('\n'),
      ),
      '页',
    )
  }
  if (content.kind === 'sheet') {
    const { delimited } = await import('../../studio/sheets/delimited')
    return {
      unit: '行',
      sheets: content.sheets.map((sheet) => sheet.name),
      fields: content.sheets.map(({ rows }) => {
        const count = rows.reduce((n, row) => Math.max(n, row.length), 0)
        return Array.from({ length: count }, (_, i) =>
          (rows[0]?.[i] ?? '').replace(/\s+/gu, ' ').trim().slice(0, 120),
        )
      }),
      count: (sheet) => content.sheets[sheet]?.rows.length ?? 0,
      async load({ sheet, from, to, columns }) {
        return content.sheets[sheet].rows
          .slice(from - 1, to)
          .map((row) => (columns ? columns.map((i) => row[i] ?? '') : row))
          .map((row) => (row.some((v) => v.trim()) ? delimited([row], '\t') : ''))
      },
    }
  }
  throw Error('暂不支持引用这类项目资料。')
}

export function documentLength(unit: Unit) {
  return unit === '段' ? 120 : unit === '行' ? 100 : 10
}

export async function documentQuote(
  work: CodeWorkspace,
  choice: FileChoice,
  query: FileQuery,
  check: () => void,
): Promise<ProjectQuote> {
  const { projectId, path, lease, basename } = choice
  const valid = () => {
    check()
    if (choice.tabOnly || !projectDocument(path) || work.assertCurrent(lease).id !== projectId)
      throw Error('请重新选择当前文件夹中的资料。')
  }
  valid()
  const { version, bytes } = await work.readDocument(path, lease)
  valid()
  if (!bytes?.length) throw Error('这个文件没有可供读取的内容。')
  const reader = await prepare(basename, bytes)
  valid()
  const { unit, count, sheets } = reader
  const firstSheet = sheets?.findIndex((_, i) => count(i) > 0) ?? 0
  if (firstSheet < 0 || count(firstSheet) < 1) throw Error('没有提取到可用的正文，请查看原件。')
  const length = documentLength(unit)
  const select = async (range: Section): Promise<SelectedDocument> => {
    valid()
    const { from, to, sheet, header } = range
    const size = count(sheet)
    const kept = range.columns
    if (
      kept &&
      (!kept.length ||
        kept.some(
          (n, i) =>
            !Number.isInteger(n) ||
            n < 0 ||
            n >= (reader.fields?.[sheet]?.length ?? 0) ||
            (i > 0 && n <= kept[i - 1]),
        ))
    )
      throw Error('请至少选择一列，再核对预览。')
    const maximum = unit === '页' ? 40 : 500
    if (
      !Number.isInteger(sheet) ||
      sheet < 0 ||
      sheet >= (sheets?.length ?? 1) ||
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from < 1 ||
      to < from ||
      to > size
    )
      throw Error('请输入 1 到 ' + size + ' 之间的有效范围。')
    if (to - from + 1 > maximum) throw Error('每次最多预览 ' + maximum + ' ' + unit + '，请分段选择。')
    const values = await reader.load(range, valid)
    valid()
    const includeHeader = !!sheets && from > 1 && header
    const heading = includeHeader ? (await reader.load({ ...range, from: 1, to: 1 }, valid))[0] : ''
    valid()
    const rows: string[] = []
    const empty: number[] = []
    let used = 0,
      end = from - 1,
      clipped = false
    const add = (s: string) => {
      const separator = rows.length ? (unit === '页' ? '\n\n' : '\n') : ''
      if (used + separator.length + s.length > MAX_CONTEXT_CHARS) {
        if (!rows.length) {
          rows.push(s.slice(0, MAX_CONTEXT_CHARS).replace(/[\uD800-\uDBFF]$/u, ''))
          clipped = true
        }
        return false
      }
      rows.push(separator + s)
      used += separator.length + s.length
      return true
    }
    if (heading && (!add('第 1 行　' + heading) || used > MAX_CONTEXT_CHARS - 128))
      throw Error('首行太长，请取消附带首行。')
    let readable = false
    for (const [i, value] of values.entries()) {
      const n = i + from
      if (!value.trim()) {
        empty.push(n)
        end = n
        continue
      }
      const text =
        unit === '页' ? '第 ' + n + ' 页\n' + value : unit === '行' ? '第 ' + n + ' 行　' + value : value
      if (!add(text)) {
        if (clipped) {
          end = n
          readable = true
        }
        if (!readable && heading) throw Error('内容太长，请取消附带首行或缩短范围。')
        break
      }
      readable = true
      end = n
    }
    const notice = [
      !readable
        ? unit === '页'
          ? '所选页面没有可复制文字，试试其他页或在扫描中识字。'
          : '这段范围没有提取到文字。'
        : undefined,
      readable && empty.length ? '跳过 ' + empty.length + ' 个无文字位置。' : undefined,
      clipped
        ? '单个位置超过 24,000 字符，仅保留开头部分。'
        : end < to
          ? '所选内容较长，已调整到第 ' + end + ' ' + unit + '。'
          : undefined,
    ]
      .filter(Boolean)
      .join(' ')
    const tag = [
      sheets?.[sheet],
      '第 ' + span(from, Math.max(end, from)) + ' ' + unit,
      kept
        ? kept.length <= 8
          ? '列 ' + kept.map(columnName).join('、')
          : '选取 ' + kept.length + ' 列'
        : '',
      heading ? '含首行' : '',
      clipped ? '前段' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const text = readable ? rows.join('') : ' '
    return {
      range: { ...range, to: Math.max(end, from) },
      issue: notice || undefined,
      file: {
        kind: 'file',
        id: 'project-document',
        name: basename + ' · ' + tag,
        source: kept ? tag + '/' + kept.join(',') : tag,
        text,
        excerpt: true,
        reuse: false,
        size: new Blob([text]).size,
      },
    }
  }
  const initial = await select({
    sheet: firstSheet,
    header: false,
    from: query.lines?.from ?? 1,
    to: query.lines?.to ?? Math.min(count(firstSheet), length),
  })
  return {
    path,
    projectId,
    source: documentKind(path),
    lines: count(firstSheet),
    first: initial.range,
    file: initial.file,
    document: { unit, sheets, count, length, initial, select, fields: reader.fields },
    verify: async () => {
      valid()
      const fresh = await work.readDocument(path, lease, version)
      valid()
      if (fresh.version !== version) throw Error('项目文件已变化，请重新选取。')
    },
  }
}
