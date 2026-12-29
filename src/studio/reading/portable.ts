import type { PageRect, Source } from '../model'
import { citeLabels, sourceLabels } from '../research/citations'
import {
  id,
  maxClips,
  maxFiles,
  maxText,
  roles,
  type Clip,
  type Material,
  type Position,
  type Study,
  type Topic,
} from './model'
import { publicSource } from './verify'

const format = 'lingyuan.reading'
type Portable = Omit<Study, 'files'> & { files: (Material & { origin?: string })[] }
export type Targets = {
  pdfs: Map<string, { id: string; title: string; stamp: string }>
  catalogues: Map<string, string>
}
type Bag = Record<string, unknown>
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('研读工作集内容不完整或版本不受支持，请检查迁移包。')
}
function object(value: unknown): Bag {
  requireValid(value && typeof value === 'object' && !Array.isArray(value))
  return value as Bag
}
function list(value: unknown, limit: number) {
  requireValid(Array.isArray(value) && value.length <= limit)
  return (value as unknown[]).map(object)
}
function text(value: unknown, limit = 10000) {
  requireValid(typeof value === 'string' && value.length <= limit)
  return value
}
function key(value: unknown) {
  const v = text(value, 500)
  requireValid(v.trim())
  return v
}
function index(value: unknown, minimum = 1) {
  requireValid(typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum)
  return value
}
function stamp(value: unknown) {
  const v = text(value, 64)
  requireValid(/^[0-9a-f]{64}$/.test(v))
  return v
}
function choice<T extends Record<string, unknown>>(value: unknown, options: T): keyof T & string {
  requireValid(typeof value === 'string' && Object.hasOwn(options, value))
  return value as keyof T & string
}
function unique(items: { id: string }[]) {
  const ids = new Set(items.map((item) => item.id))
  requireValid(ids.size === items.length)
  return ids
}
function rect(value: unknown): PageRect {
  const r = object(value)
  const unit = (v: unknown) => {
    requireValid(typeof v === 'number' && v >= -1e-9 && v <= 1.00001)
    return v
  }
  const x = unit(r.x),
    y = unit(r.y),
    w = unit(r.w),
    h = unit(r.h)
  requireValid(x + w <= 1.00002 && y + h <= 1.00002)
  return { x, y, w, h }
}

/** Accept bibliographic data only, never a nested reading link, note, embedded file or custom field. */
function sourceOf(value: unknown): Source {
  const item = object(value)
  requireValid(Array.isArray(item.authors) && item.authors.length <= 30000)
  const record: Source = {
    key: text(item.key),
    title: text(item.title, 100000),
    authors: item.authors.map((v) => text(v)),
    type: choice(item.type, sourceLabels),
    provenance: choice(item.provenance, { local: 1, Crossref: 1, OpenAlex: 1, 'Europe PMC': 1 }),
  }
  if (item.flag !== undefined) record.flag = choice(item.flag, { withdrawn: 1, correction: 1 })
  for (const field of [
    'year',
    'publication',
    'publisher',
    'place',
    'volume',
    'issue',
    'pages',
    'doi',
    'url',
  ] as const)
    if (item[field] !== undefined) record[field] = text(item[field], 100000)
  return record
}
function materialOf(item: Bag): Portable['files'][number] {
  const pages = index(item.pages)
  const material: Portable['files'][number] = {
    id: key(item.id),
    title: text(item.title),
    pages,
    last: Math.min(pages, index(item.last)),
    checksum: item.checksum === undefined ? undefined : stamp(item.checksum),
    origin: item.origin === undefined ? undefined : key(item.origin),
  }
  if (item.record !== undefined) {
    const link = object(item.record)
    const source = sourceOf(link.source)
    requireValid(source.key === link.key)
    material.record = {
      source,
      key: source.key,
      library: text(link.library, 500),
      confirmed: 0,
      stamp: stamp(link.stamp),
    }
  }
  if (item.suggestion !== undefined) {
    const link = object(item.suggestion)
    material.suggestion = { library: key(link.library), key: text(link.key) }
  }
  return material
}
function clipOf(row: Bag): Clip {
  const clip: Clip = {
    id: key(row.id),
    file: key(row.file),
    title: text(row.title),
    page: index(row.page),
    stamp: stamp(row.stamp),
    printed: text(row.printed, 36),
    note: text(row.note, maxText),
    role: choice(row.role, roles),
    topic: key(row.topic),
  }
  if (row.region !== undefined) clip.region = rect(row.region)
  if (row.unplaced !== undefined) clip.unplaced = text(row.unplaced, maxText)
  if (row.imported !== undefined) clip.imported = text(row.imported)
  if (row.quote !== undefined) {
    const q = object(row.quote)
    const at = index(q.at, 0),
      body = text(q.text, maxText)
    requireValid(!clip.unplaced && body.trim() && Number.isSafeInteger(at + body.length))
    clip.quote = {
      text: body,
      at,
      layer: choice(q.layer, { pdf: 1, ocr: 1 }),
      pageStamp: stamp(q.pageStamp),
    }
  }
  return clip
}

/** Validate the complete selection before restore writes anything. Prior manual checks
 * are not authority on the receiving device, even if the source bytes are identical. */
export function decodeStudy(bytes: Uint8Array, expected?: string): Portable {
  let outer: Bag
  try {
    outer = object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
  } catch {
    throw new Error('无法读取研读工作集文件。')
  }
  requireValid(outer.format === format && outer.version === 1)
  return normalized(object(outer.study), expected)
}

function normalized(item: Bag, expected?: string): Portable {
  const files = list(item.files, maxFiles).map(materialOf)
  const materials = unique(files)
  unique(files.flatMap((f) => (f.origin ? [{ id: f.origin }] : [])))
  const clips = list(item.clips, maxClips).map(clipOf)
  unique(clips)
  const topics: Topic[] = list(item.topics, 30000).map((t) => ({
    id: key(t.id),
    title: text(t.title, 80),
    thought: text(t.thought, maxText),
  }))
  const ids = unique(topics)
  const topic = key(item.topic)
  requireValid(ids.has(topic) && clips.every((c) => ids.has(c.topic)))
  const positions = object(item.positions)
  const position = (value: unknown): Position => {
    const row = object(value)
    const file = text(row.file, 500)
    requireValid(!file || materials.has(file))
    return { file, page: index(row.page), view: choice(row.view, { image: 1, text: 1 }) }
  }
  const studyId = key(item.id)
  requireValid(!expected || expected === studyId)
  return {
    id: studyId,
    title: text(item.title, 90),
    style: choice(item.style, citeLabels),
    active: choice(item.active, { a: 1, b: 1 }),
    positions: { a: position(positions.a), b: position(positions.b) },
    files,
    topic,
    topics,
    clips,
  }
}

export function encodeStudy(study: Study, pdfs: Set<string>, catalogues: Set<string>) {
  // Package-local tokens also cover notes whose PDF has been removed from the workset.
  // Unselected local IDs must not be a path to a coincidental match after import.
  const tokens = new Map<string, string>()
  const token = (file: string) => {
    if (!file) return ''
    if (!tokens.has(file)) tokens.set(file, 'm' + (tokens.size + 1))
    return tokens.get(file)!
  }
  const position = (p: Position) => ({ ...p, file: token(p.file) })
  const result: Portable = {
    ...study,
    files: study.files.map((f) => ({
      id: token(f.id),
      title: f.title,
      pages: f.pages,
      last: f.last,
      checksum: f.checksum,
      origin: !f.missing && pdfs.has(f.id) ? f.id : undefined,
      record: f.record && {
        key: f.record.key,
        source: publicSource(f.record.source),
        stamp: f.record.stamp,
        confirmed: 0,
        library: catalogues.has(f.record.library) ? f.record.library : '',
      },
      suggestion: f.suggestion && catalogues.has(f.suggestion.library) ? f.suggestion : undefined,
    })),
    positions: { a: position(study.positions.a), b: position(study.positions.b) },
    clips: study.clips.map((c) => ({
      ...c,
      file: token(c.file),
      quote: c.quote && { ...c.quote, checked: undefined },
    })),
  }
  // Whitelist fields before encoding. Do not duplicate a long file in memory just to
  // parse it again, or carry unknown local properties into the editable snapshot.
  const snapshot = normalized(object(result), study.id)
  return new TextEncoder().encode(JSON.stringify({ format, version: 1, study: snapshot }))
}

export function remapStudy(snapshot: Portable, targets: Targets) {
  let linked = 0,
    bound = 0,
    mismatch = 0
  const replacements = new Map<string, string>()
  const local = (token: string) => {
    if (!token) return ''
    if (!replacements.has(token)) replacements.set(token, id())
    return replacements.get(token)!
  }
  const files: Material[] = snapshot.files.map(({ origin, ...file }) => {
    let target = origin ? targets.pdfs.get(origin) : undefined
    const known = new Set(snapshot.clips.filter((c) => c.file === file.id).map((c) => c.stamp))
    if (file.record) known.add(file.record.stamp)
    if (file.checksum) known.add(file.checksum)
    if (target && known.size && !known.has(target.stamp)) {
      mismatch++
      target = undefined
    }
    if (target) {
      linked++
      replacements.set(file.id, target.id)
    }
    const library = file.record?.library && targets.catalogues.get(file.record.library)
    const suggestion = file.suggestion && targets.catalogues.get(file.suggestion.library)
    if (library) bound++
    return {
      ...file,
      id: local(file.id),
      missing: !target || undefined,
      title: target?.title ?? file.title,
      checksum: target?.stamp ?? file.checksum,
      record: file.record && { ...file.record, confirmed: 0, library: library || '' },
      suggestion: suggestion && file.suggestion ? { ...file.suggestion, library: suggestion } : undefined,
    }
  })
  const position = (p: Position) => ({ ...p, file: local(p.file) })
  const study: Study = {
    ...snapshot,
    files,
    positions: { a: position(snapshot.positions.a), b: position(snapshot.positions.b) },
    clips: snapshot.clips.map((item) => ({
      ...item,
      file: local(item.file),
      quote: item.quote && { ...item.quote, checked: undefined },
    })),
  }
  return { study, linked, bound, mismatch, missing: files.length - linked }
}
