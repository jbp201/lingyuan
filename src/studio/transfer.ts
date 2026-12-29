import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { StudioSummary } from './contract'
import { defaultScope, flushStudioItem, loadAttachment, loadWork, createWork } from './library'
import { exactBuffer, checkZip, fileLimit } from './ingest'
import { summaryOf, type StudioContent } from './model'
import { isFigure } from './media'
import { maxVersions, maxThreads, maxHistory } from './documents/review/notes'
import { validThesis } from './documents/thesis/schema'
import { checkDimensions, parseAddress, sheetName } from './sheets/delimited'
import { isPercentFormat } from './sheets/percent'
import { matchesPivotLayout, validPivot, validSheetId } from './sheets/pivot-model'
import { layouts, themes } from './slides/outline'
import { validGenerated } from './sheets/generated/types'
import { citeLabels, sourceLabels } from './research/citations'

const format = 'lingyuan.studio'
const version = 1
const archiveLimit = 100 * 1024 * 1024

async function integrity(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', exactBuffer(bytes))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Export one work, excluding local identity, account scope, undo history and all other works. */
export async function exportStudioItem(id: string, scope = defaultScope): Promise<Uint8Array> {
  await flushStudioItem(id, scope)
  const { content, title, createdAt, updatedAt } = await loadWork(id, scope)
  const payload = strToU8(JSON.stringify({ id, title, createdAt, updatedAt, content }))
  const pdf = content.kind === 'pdf' ? await loadAttachment(id, scope) : undefined
  if (payload.length + (pdf?.length ?? 0) > archiveLimit - 65536)
    throw new Error('作品包超过 100 MB，请先拆分内容。')
  const manifest = {
    format,
    version,
    body: await integrity(payload),
    pdf: pdf ? await integrity(pdf) : undefined,
  }
  return zipSync(
    {
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'work.json': payload,
      ...(pdf ? { 'source.pdf': [pdf, { level: 0 }] as [Uint8Array, { level: 0 }] } : {}),
    },
    { level: 4 },
  )
}

function requireShape(condition: unknown): asserts condition {
  if (!condition) throw new Error('作品包结构不完整或内容不受支持，原有作品未改动。')
}

type Bag = Record<string, unknown>
function object(value: unknown): Bag {
  requireShape(value !== null && typeof value === 'object' && !Array.isArray(value))
  return value as Bag
}
function list(value: unknown, limit = 30000): unknown[] {
  requireShape(Array.isArray(value) && value.length <= limit)
  return value
}
const text = (value: unknown): value is string => typeof value === 'string'
const validNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const pageNumber = (value: unknown) => validNumber(value) && Number.isInteger(value) && value > 0

function checkSources(input: unknown) {
  const ids = new Set<string>()
  for (const raw of list(input)) {
    const item = object(raw)
    requireShape(text(item.key) && !ids.has(item.key) && text(item.title) && list(item.authors).every(text))
    ids.add(item.key)
    requireShape(text(item.type) && Object.hasOwn(sourceLabels, item.type))
    requireShape(['local', 'Crossref', 'OpenAlex', 'Europe PMC'].includes(String(item.provenance)))
    for (const key of [
      'year',
      'publication',
      'publisher',
      'place',
      'volume',
      'issue',
      'pages',
      'doi',
      'url',
      'abstract',
      'notes',
      'tags',
      'flag',
    ]) {
      requireShape(item[key] === undefined || text(item[key]))
    }
    for (const rawLink of list(item.readings ?? [])) {
      const link = object(rawLink)
      requireShape(text(link.documentId) && text(link.title) && pageNumber(link.page))
      for (const rawPosition of list(link.anchors ?? [])) {
        const position = object(rawPosition)
        requireShape(
          validNumber(position.offset) &&
            Number.isSafeInteger(position.offset) &&
            position.offset >= 0 &&
            validNumber(position.length) &&
            Number.isSafeInteger(position.length) &&
            position.length > 0 &&
            Number.isSafeInteger(position.offset + position.length) &&
            (position.layer === 'pdf' || position.layer === 'ocr') &&
            text(position.fileStamp) &&
            /^[0-9a-f]{64}$/.test(position.fileStamp) &&
            text(position.pageStamp) &&
            /^[0-9a-f]{64}$/.test(position.pageStamp),
        )
      }
    }
  }
}

function checkReview(raw: unknown) {
  const book = object(raw)
  const ids = new Set<string>()
  let total = 0
  const time = (value: unknown) => validNumber(value) && Number.isFinite(new Date(value).getTime())
  for (const row of list(book.versions, maxVersions)) {
    const v = object(row)
    requireShape(text(v.id) && !ids.has(v.id) && text(v.name) && time(v.created) && text(v.text))
    ids.add(v.id)
    total += v.text.length
    requireShape(total <= maxHistory && (v.checkpoint === undefined || typeof v.checkpoint === 'boolean'))
  }
  for (const row of list(book.threads, maxThreads)) {
    const t = object(row),
      anchor = object(t.anchor)
    requireShape(
      text(t.id) &&
        !ids.has(t.id) &&
        text(t.author) &&
        text(t.message) &&
        text(t.original) &&
        time(t.created),
    )
    ids.add(t.id)
    requireShape(
      ['manual', 'word', 'tracked'].includes(String(t.origin)) &&
        ['open', 'accepted', 'resolved', 'declined'].includes(String(t.status)),
    )
    requireShape(
      text(anchor.quote) &&
        text(anchor.before) &&
        text(anchor.after) &&
        validNumber(anchor.start) &&
        Number.isInteger(anchor.start) &&
        anchor.start >= 0,
    )
    requireShape(anchor.detached === undefined || typeof anchor.detached === 'boolean')
    for (const key of ['suggestion', 'appliedFrom']) requireShape(t[key] === undefined || text(t[key]))
    requireShape(t.decided === undefined || time(t.decided))
    for (const part of list(t.replies, 1000)) {
      const reply = object(part)
      requireShape(text(reply.text) && text(reply.author) && time(reply.created))
    }
  }
}

function contentFrom(raw: unknown): StudioContent {
  const content = object(raw)
  switch (content.kind) {
    case 'document':
      requireShape(
        text(content.text) &&
          text(content.author) &&
          text(content.citationStyle) &&
          Object.hasOwn(citeLabels, content.citationStyle),
      )
      requireShape(
        validNumber(content.lineSpacing) &&
          text(content.style) &&
          ['paper', 'report', 'memo'].includes(content.style),
      )
      if (content.layout !== undefined) {
        const layout = object(content.layout)
        requireShape(
          validNumber(layout.points) &&
            layout.points >= 8 &&
            layout.points <= 30 &&
            text(layout.font) &&
            ['宋体', '仿宋', '楷体', '微软雅黑'].includes(layout.font),
        )
        for (const key of ['school', 'category', 'major', 'student', 'supervisor', 'date'])
          requireShape(text(layout[key]))
        if (layout.thesis !== undefined) requireShape(validThesis(layout.thesis))
      }
      if (content.figures !== undefined) {
        for (const [key, image] of Object.entries(object(content.figures)))
          requireShape(/^lyfig-[\w-]+$/.test(key) && isFigure(image))
      }
      checkSources(content.references)
      if (content.review !== undefined) checkReview(content.review)
      break
    case 'research':
      requireShape(text(content.style) && Object.hasOwn(citeLabels, content.style))
      checkSources(content.sources)
      break
    case 'sheet': {
      const sheets = list(content.sheets, 48)
      requireShape(
        validNumber(content.active) &&
          Number.isInteger(content.active) &&
          sheets[content.active] &&
          (content.message === undefined || text(content.message)),
      )
      let total = 0
      const names = new Set<string>()
      const ids = new Set<string>()
      const reports = new Set<string>()
      const dependencies = new Set<string>()
      for (const rawSheet of sheets) {
        const sheet = object(rawSheet)
        requireShape(
          text(sheet.name) && sheetName(sheet.name) === sheet.name && !names.has(sheet.name.toLowerCase()),
        )
        names.add(sheet.name.toLowerCase())
        if (sheet.sheetId !== undefined) {
          requireShape(validSheetId(sheet.sheetId) && !ids.has(sheet.sheetId))
          ids.add(sheet.sheetId)
        }
        requireShape(sheet.message === undefined || text(sheet.message))
        if (sheet.generated !== undefined) requireShape(!sheet.pivot && validGenerated(sheet.generated))
        const rows = list(sheet.rows, 10000)
        for (const rawRow of rows) {
          const row = list(rawRow, 200)
          requireShape(row.every(text))
          total += row.length
          checkDimensions(rows.length, row.length, total)
        }
        if (sheet.pivot !== undefined) {
          requireShape(validSheetId(sheet.sheetId) && validPivot(sheet.pivot, sheet.sheetId))
          reports.add(sheet.sheetId)
          for (const id of sheet.pivot.dependencies) dependencies.add(id)
          if (!sheet.pivot.modified && !matchesPivotLayout(sheet.pivot, rows))
            sheet.pivot = { ...sheet.pivot, modified: true }
        }
        if (sheet.percentFormats !== undefined) {
          for (const [cell, format] of Object.entries(object(sheet.percentFormats))) {
            const at = parseAddress(cell)
            requireShape(at && /^[A-Z]+\d+$/.test(cell) && isPercentFormat(format))
            const row = rows[at[0]]
            requireShape(Array.isArray(row) && at[1] < row.length)
          }
        }
      }
      for (const id of reports) requireShape(!dependencies.has(id))
      break
    }
    case 'slides': {
      const slides = list(content.slides, 300)
      requireShape(
        validNumber(content.active) &&
          Number.isInteger(content.active) &&
          slides[content.active] &&
          text(content.theme) &&
          Object.hasOwn(themes, content.theme),
      )
      for (const rawSlide of slides) {
        const slide = object(rawSlide)
        if (slide.image !== undefined) requireShape(isFigure(slide.image))
        if (slide.coverArt !== undefined)
          requireShape(
            slide.coverArt === 'fit' || slide.coverArt === 'split' || slide.coverArt === 'backdrop',
          )
        if (slide.theme !== undefined) requireShape(text(slide.theme) && Object.hasOwn(themes, slide.theme))
        if (slide.build !== undefined) requireShape(slide.build === 'each' || slide.build === 'pairs')
        for (const name of ['kicker', 'source', 'subtitle'])
          requireShape(slide[name] === undefined || text(slide[name]))
        requireShape(
          text(slide.title) &&
            text(slide.notes) &&
            text(slide.body) &&
            text(slide.layout) &&
            Object.hasOwn(layouts, slide.layout),
        )
      }
      for (const rawSession of list(content.rehearsals ?? [], 15)) {
        const session = object(rawSession)
        requireShape(
          validNumber(session.at) && validNumber(session.totalMs) && validNumber(session.goalSeconds),
        )
        for (const rawPage of list(session.pages, 300)) {
          const page = object(rawPage)
          requireShape(text(page.title) && validNumber(page.ms) && validNumber(page.visits))
        }
      }
      break
    }
    case 'pdf': {
      requireShape(
        text(content.filename) && pageNumber(content.page) && list(content.bookmarks).every(pageNumber),
      )
      if (content.ocr)
        for (const [num, result] of Object.entries(object(content.ocr)))
          requireShape(pageNumber(Number(num)) && text(result))
      for (const [num, note] of Object.entries(object(content.notes)))
        requireShape(pageNumber(Number(num)) && text(note))
      for (const rawMark of list(content.marks ?? [])) {
        const m = object(rawMark)
        requireShape(
          text(m.id) &&
            text(m.quote) &&
            text(m.comment) &&
            pageNumber(m.page) &&
            text(m.color) &&
            ['amber', 'mint', 'violet'].includes(m.color),
        )
        if (m.crop !== undefined) requireShape(isFigure(m.crop))
        if (m.textAnchor !== undefined) {
          const anchor = object(m.textAnchor)
          requireShape(
            validNumber(anchor.offset) &&
              Number.isSafeInteger(anchor.offset) &&
              anchor.offset >= 0 &&
              (anchor.layer === 'pdf' || anchor.layer === 'ocr'),
          )
        }
        if (m.rect) {
          const rect = object(m.rect)
          for (const key of ['x', 'y', 'w', 'h'])
            requireShape(validNumber(rect[key]) && rect[key] >= -1e-9 && rect[key] <= 1.00001)
        }
      }
      break
    }
    default:
      throw new Error('不认识的作品类型，请升级灵元后再试。')
  }
  return raw as StudioContent
}

/** Validation happens before any write. Existing ids always become fresh, independently editable copies. */
export async function restoreStudioItem(bytes: Uint8Array, scope = defaultScope): Promise<StudioSummary> {
  if (bytes.byteLength > archiveLimit) throw new Error('作品包超过 100 MB。')
  checkZip(bytes)
  const names = new Set<string>()
  const parts = unzipSync(bytes, {
    filter: (entry) => {
      requireShape(
        ['manifest.json', 'work.json', 'source.pdf'].includes(entry.name) && !names.has(entry.name),
      )
      requireShape(
        entry.originalSize <=
          (entry.name === 'manifest.json' ? 4096 : entry.name === 'source.pdf' ? fileLimit : archiveLimit),
      )
      names.add(entry.name)
      return true
    },
  })
  const raw = parts['work.json']
  const pdf = parts['source.pdf']
  requireShape(parts['manifest.json'] && raw)
  const manifest = object(JSON.parse(strFromU8(parts['manifest.json'])))
  if (manifest.format !== format || manifest.version !== version)
    throw new Error('请使用受支持的灵元作品包。')
  if (
    manifest.body !== (await integrity(raw)) ||
    manifest.pdf !== (pdf ? await integrity(pdf) : undefined)
  ) {
    throw new Error('作品包完整性检查失败，请重新传输。')
  }
  const item = object(JSON.parse(strFromU8(raw)))
  requireShape(
    text(item.id) &&
      item.id.length > 0 &&
      item.id.length <= 500 &&
      text(item.title) &&
      validNumber(item.createdAt) &&
      validNumber(item.updatedAt) &&
      Number.isFinite(new Date(item.createdAt).getTime()) &&
      Number.isFinite(new Date(item.updatedAt).getTime()),
  )
  const content = contentFrom(item.content)
  requireShape((content.kind === 'pdf') === Boolean(pdf))
  if (pdf) requireShape(new TextDecoder().decode(pdf.subarray(0, 1024)).includes('%PDF-'))
  return summaryOf(
    await createWork(item.title, content, scope, {
      id: item.id,
      bytes: pdf,
      duplicateOnConflict: true,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    }),
  )
}
