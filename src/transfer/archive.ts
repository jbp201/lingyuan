import { unzipSync } from 'fflate'
import { checkZip, kindFromName } from '../studio/ingest'
import type { Archive, Entry, Incoming, Kind, Manifest } from './contracts'
import { decode, digest, extension, extensions, inputLimit, itemLimit, kinds, MB } from './shared'

type Header = { path: string; size: number }
const supported =
  /\.(?:docx|xlsx|pptx|md|markdown|txt|tsv|csv|bibtex|bib|ris|pdf|lywork|lyboard|lyreading|json)$/i
export const accept = '.zip,.lywork,.lyboard,.lyreading'

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error('成果包清单不完整或与文件不匹配，请检查原件。')
}
function safePath(path: string) {
  const folders = path.split(/[\\/]/)
  return (
    !!path &&
    path.length <= 850 &&
    !/^[\\/]|^[a-z]:|[\u0000-\u001F]/i.test(path) &&
    !folders.some(
      (f) => !f || f === '.' || f === '..' || f === '__proto__' || f === 'constructor' || f === 'prototype',
    )
  )
}
function assertZip(bytes: Uint8Array) {
  try {
    checkZip(bytes)
  } catch {
    throw new Error('文件不是支持的 ZIP，或已加密、损坏、展开后超过 128 MB。请拆分或另存后重试。')
  }
}

function inspect(bytes: Uint8Array) {
  assertZip(bytes)
  const index = new Map<string, Header>()
  const skipped: string[] = []
  const normalized = new Set<string>()
  unzipSync(bytes, {
    filter: (entry) => {
      const path = entry.name
      if (path.endsWith('/') || /^__MACOSX[\\/]/i.test(path)) return false
      if (!safePath(path) || ![0, 8].includes(entry.compression)) {
        skipped.push(path)
        return false
      }
      const key = path.replace(/\\/g, '/').normalize('NFC').toLowerCase()
      if (normalized.has(key)) throw new Error('压缩包中有重复的文件路径，请整理后再试。')
      normalized.add(key)
      index.set(path, { path, size: entry.originalSize })
      return false
    },
  })
  return { index, skipped }
}

function extract(bytes: Uint8Array, file: Header) {
  const result = unzipSync(bytes, {
    filter: (entry) => entry.name === file.path && entry.originalSize === file.size,
  })
  const raw = result[file.path]
  requireValid(raw && raw.length === file.size)
  return raw
}

function incoming(
  file: Header & Partial<Pick<Entry, 'sha256'>>,
  kind: Kind,
  title: string,
  originId?: string,
  updated?: number,
): Incoming {
  const ext = extension(file.path)
  requireValid(file.size <= inputLimit(ext) && file.size >= 0)
  return { key: file.path, title, kind, file, ext, originId, updated, bytes: file.size, detail: file.path }
}
function structured(raw: Uint8Array, index: Map<string, Header>) {
  const parsed = JSON.parse(decode(raw)) as Manifest
  requireValid(parsed?.format === 'lingyuan.outcomes' && parsed.version === 1)
  const { mode, items } = parsed
  requireValid(mode === 'delivery' || mode === 'migration')
  requireValid(Array.isArray(items) && items.length && items.length <= itemLimit)
  const used = new Set<string>(),
    origins = new Set<string>()
  const entries = items.flatMap((item): Incoming | Incoming[] => {
    requireValid(
      item && kinds.includes(item.kind) && typeof item.title === 'string' && item.title.length <= 10000,
    )
    requireValid(Array.isArray(item.files) && item.files.length === extensions(item.kind, mode).length)
    const expected = extensions(item.kind, mode)
    for (const [i, f] of item.files.entries()) {
      requireValid(f && typeof f.path === 'string' && index.has(f.path) && !used.has(f.path))
      requireValid(extension(f.path) === expected[i] && index.get(f.path)!.size === f.size)
      requireValid(typeof f.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(f.sha256))
      used.add(f.path)
    }
    if (mode === 'migration') {
      const key = item.kind + ':' + item.originId
      requireValid(
        typeof item.originId === 'string' &&
          item.originId.length > 0 &&
          item.originId.length <= 500 &&
          !origins.has(key),
      )
      origins.add(key)
    }
    // Delivered evidence is a pair of independent files, never an editable or trusted workset.
    if (mode === 'delivery' && item.kind === 'reading')
      return [
        incoming(item.files[0], 'document', item.title + ' · 研读文稿'),
        incoming(item.files[1], 'sheet', item.title + ' · 证据表'),
      ]
    // Delivery drawings have an SVG and a separate textual outline. Never import SVG as active content.
    const file = mode === 'delivery' && item.kind === 'board' ? item.files[1] : item.files[0]
    return incoming(
      file,
      item.kind,
      item.title,
      mode === 'migration' ? item.originId : undefined,
      typeof item.updated === 'number' && Number.isFinite(item.updated) ? item.updated : undefined,
    )
  })
  return { entries, mode, used }
}

export function workInfo(bytes: Uint8Array) {
  assertZip(bytes)
  const body = unzipSync(bytes, {
    filter: (file) => file.name === 'work.json' && file.originalSize <= 100 * MB,
  })['work.json']
  if (!body) throw new Error('未找到可编辑作品数据。')
  const raw = JSON.parse(decode(body))
  const kind = raw?.content?.kind as Kind
  requireValid(
    kinds.includes(kind) &&
      kind !== 'note' &&
      kind !== 'board' &&
      kind !== 'reading' &&
      typeof raw.id === 'string' &&
      typeof raw.title === 'string',
  )
  return { kind, id: raw.id as string, title: raw.title as string }
}

function legacyRow(file: Header, read: () => Uint8Array): Incoming | undefined {
  const ext = extension(file.path)
  if (!supported.test(file.path) || file.size > inputLimit(ext)) return
  const title = file.path
    .split(/[\\/]/)
    .at(-1)!
    .replace(/\.[^.]+$/, '')
  if (ext === 'lywork') {
    const info = workInfo(read())
    return incoming(file, info.kind, info.title, info.id)
  }
  if (ext === 'lyboard') return incoming(file, 'board', title)
  if (ext === 'lyreading') {
    const data = JSON.parse(decode(read()))
    requireValid(
      data?.format === 'lingyuan.reading' &&
        data.version === 1 &&
        typeof data.study?.title === 'string' &&
        data.study.title.length <= 90 &&
        typeof data.study.id === 'string' &&
        data.study.id.length > 0 &&
        data.study.id.length <= 500,
    )
    return incoming(file, 'reading', data.study.title, data.study.id)
  }
  if (ext === 'json') {
    const value = JSON.parse(decode(read()))
    if (value?.format === 'lingyuan.board') return incoming(file, 'board', title)
    if (value?.format === 'lingyuan.note') return incoming(file, 'note', title)
    const records = Array.isArray(value) ? value : [value]
    if (
      !records.length ||
      !records.every(
        (r) => r && typeof r.title === 'string' && ('type' in r || 'DOI' in r || 'author' in r),
      )
    )
      return
  }
  return incoming(file, kindFromName(file.path), title)
}

export function inspectArchive(name: string, bytes: Uint8Array): Archive {
  if (bytes.byteLength > 128 * MB) throw new Error('请选择不超过 128 MB 的文件。')
  if (/\.(?:lywork|lyboard|lyreading)$/i.test(name)) {
    const item = legacyRow({ path: name, size: bytes.length }, () => bytes)
    if (!item) throw new Error('作品文件过大或格式不支持。')
    return { name, bytes, mode: 'single', entries: [item], skipped: [] }
  }
  if (!/\.zip$/i.test(name)) throw new Error('请选择成果 ZIP、.lywork、.lyboard 或 .lyreading 文件。')
  const { index, skipped } = inspect(bytes)
  const header = index.get('manifest.json')
  if (header) {
    requireValid(header.size < 4 * MB)
    const { entries, mode, used } = structured(extract(bytes, header), index)
    for (const path of index.keys())
      if (!used.has(path) && path !== 'manifest.json' && path !== '00-阅读目录.md') skipped.push(path)
    return { name, bytes, mode, entries, skipped }
  }
  const entries: Incoming[] = []
  for (const file of index.values()) {
    let item: Incoming | undefined
    try {
      item = legacyRow(file, () => extract(bytes, file))
    } catch {
      item = undefined
    }
    if (item) entries.push(item)
    else skipped.push(file.path)
  }
  if (!entries.length) throw new Error('没有找到可恢复的办公文件、白板或题录。')
  if (entries.length > itemLimit) throw new Error('压缩包超过 ' + itemLimit + ' 项，请分批导入。')
  return { name, bytes, mode: 'legacy', entries, skipped }
}

export async function openArchive(file: File) {
  if (file.size > 128 * MB) throw new Error('请选择不超过 128 MB 的文件。')
  try {
    return inspectArchive(file.name, new Uint8Array(await file.arrayBuffer()))
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('无法读取文件中的清单或作品信息。')
    throw error
  }
}

export function entryBytes(bundle: Archive, item: Incoming) {
  return bundle.mode === 'single' ? bundle.bytes : extract(bundle.bytes, item.file)
}
export async function verifyEntry(bundle: Archive, item: Incoming) {
  const bytes = entryBytes(bundle, item)
  if (item.file.sha256 && (await digest(bytes)) !== item.file.sha256.toLowerCase())
    throw new Error(item.title + ' 校验失败，请重新复制完整成果包。')
  if (item.ext === 'lywork') {
    const work = workInfo(bytes)
    requireValid(work.kind === item.kind && work.id === item.originId)
  }
  if (item.ext === 'lyreading') {
    const { decodeStudy } = await import('../studio/reading/portable')
    const study = decodeStudy(bytes, item.originId)
    requireValid(item.kind === 'reading' && study.title === item.title)
  }
}
