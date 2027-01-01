import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, link, lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, parse, relative } from 'node:path'
import { deliveryExtension } from '../../src/code/delivery'
import { DOCUMENT_BYTES, projectDocument } from '../../src/code/project-documents'
import { imageLimit, projectImage, type ImageSnapshot } from '../../src/project-images/paths'
import { inspectImage } from '../../src/project-images/format'
import type { FileSnapshot, ProjectFile, ProjectTree, WorkspaceProject } from '../../src/code/contracts'
import {
  conflict,
  decodeFile,
  FILE_BYTES,
  MAX_FILES,
  relativeName,
  safeSegment,
} from '../../src/code/files'

export type Root = { base: string; node: string; project: WorkspaceProject }
export type DiskFile = { document: FileSnapshot; bytes: Buffer; mode: number; proof: string }
export const digest = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex')

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}

function info(path: string) {
  return lstat(path, { bigint: true }).catch((error) => {
    if (missing(error)) return null
    throw error
  })
}

export async function selectRoot(input: string, scope = 'guest'): Promise<Root> {
  if (!isAbsolute(input)) throw new Error('请选择本机项目目录。')
  const base = await realpath(input)
  const dir = await info(base)
  if (!dir?.isDirectory() || dir.isSymbolicLink() || base === parse(base).root || /^\\\\/.test(base)) {
    throw new Error('请选择具体的本机项目目录，不能使用磁盘根目录或网络共享。')
  }
  const node = `${dir.dev}:${dir.ino}`
  const project = {
    id: digest(JSON.stringify([scope, base, node])),
    name: basename(base),
    location: base,
    kind: 'desktop' as const,
    lease: randomUUID(),
  }
  return { base, node, project }
}

export async function verifyRoot(root: Root): Promise<void> {
  const stat = await info(root.base)
  if (
    !stat?.isDirectory() ||
    stat.isSymbolicLink() ||
    `${stat.dev}:${stat.ino}` !== root.node ||
    (await realpath(root.base)) !== root.base
  )
    throw new Error('项目目录已移动或被替换，请重新打开。')
}

export function inside(root: Root, path: string): boolean {
  const rel = relative(root.base, path)
  return !isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel)
}

// Resolve each existing segment. Refuse symlinks, junctions and linked files even when they look local.
async function directory(root: Root, parts: string[], create = false): Promise<string | null> {
  let dir = root.base
  for (const part of parts) {
    dir = join(dir, part)
    let item = await info(dir)
    if (!item && create) {
      await mkdir(dir, { mode: 0o755 })
      item = await info(dir)
    }
    if (!item) return null
    if (!item.isDirectory() || item.isSymbolicLink() || !inside(root, await realpath(dir))) {
      throw new Error(parts.join('/') + ' 包含符号链接或不可用目录。')
    }
  }
  return dir
}
async function targetPath(root: Root, path: string, create = false): Promise<string | null> {
  return resolveParts(root, relativeName(path).split('/'), create)
}
async function resolveParts(root: Root, parts: string[], create = false) {
  const file = parts.pop()!
  const dir = await directory(root, parts, create)
  if (!dir) return null
  const absolute = join(dir, file)
  if (!inside(root, absolute)) throw new Error('路径超出项目范围。')
  return absolute
}

export async function readDisk(root: Root, path: string): Promise<DiskFile | null> {
  const absolute = await targetPath(root, path)
  const file = await guardedRead(root, path, absolute, FILE_BYTES)
  if (!file) return null
  const { bytes, proof, mode, modified } = file
  return {
    bytes,
    proof,
    mode,
    document: { ...decodeFile(bytes), path, size: bytes.length, version: digest(bytes), modified },
  }
}

export async function readDocument(root: Root, path: string, verify?: string) {
  if (!projectDocument(path)) throw Error('请在项目内选择 PDF、Word、Excel 或 PPTX。')
  const absolute = await resolveParts(root, path.split('/'))
  const file = await guardedRead(root, path, absolute, DOCUMENT_BYTES)
  if (!file) throw Error('项目资料已移动或删除。请刷新列表。')
  const version = digest(file.bytes)
  if (verify !== undefined) {
    if (version !== verify) throw Error('文档已更新，请重新打开，核对最新内容。')
    return { version }
  }
  return { version, bytes: file.bytes }
}

export async function readImage(root: Root, path: string, verify?: string): Promise<ImageSnapshot> {
  if (!projectImage(path)) throw Error('请选择项目内的静态 PNG、JPEG 或 WebP。')
  const absolute = await resolveParts(root, path.split('/'))
  const file = await guardedRead(root, path, absolute, imageLimit)
  if (!file || !absolute) throw Error('项目图片已移动或删除，请刷新目录。')
  const metadata = inspectImage(path, file.bytes)
  const version = digest(JSON.stringify([file.proof, digest(file.bytes)]))
  const after = await resolveParts(root, path.split('/'))
  const item = after === absolute ? await info(absolute) : null
  if (
    !item?.isFile() ||
    item.isSymbolicLink() ||
    item.nlink !== 1n ||
    item.size !== BigInt(file.bytes.length) ||
    [item.dev, item.ino, item.mtimeNs, item.ctimeNs, item.mode].join('/') !== file.proof ||
    (verify !== undefined && verify !== version)
  )
    throw Error('图片已更新，请刷新目录并重新核对。')
  return {
    ...metadata,
    size: file.bytes.length,
    modified: file.modified,
    version,
    ...(verify === undefined ? { bytes: file.bytes } : {}),
  }
}

async function guardedRead(root: Root, path: string, absolute: string | null, limit: number) {
  if (!absolute) return null
  const current = await info(absolute)
  if (!current) return null
  if (
    !current.isFile() ||
    current.isSymbolicLink() ||
    current.nlink !== 1n ||
    !inside(root, await realpath(absolute))
  ) {
    throw new Error('不能打开目录、链接或特殊文件。')
  }
  if (limit === imageLimit && current.size > limit) throw Error('单张项目图片不能超过 8 MiB。')
  if (current.size > limit)
    throw new Error(limit === FILE_BYTES ? '单个文本文件不能超过 2 MiB。' : '单份项目资料不能超过 50 MiB。')
  const handle = await open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const opened = await handle.stat({ bigint: true })
    if (
      current.dev !== opened.dev ||
      current.ino !== opened.ino ||
      !opened.isFile() ||
      opened.nlink !== 1n ||
      opened.size !== current.size ||
      !inside(root, await realpath(absolute))
    )
      throw conflict(path)
    const bytes = Buffer.alloc(Number(opened.size))
    let offset = 0
    while (offset < bytes.length) {
      const part = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!part.bytesRead) throw conflict(path)
      offset += part.bytesRead
    }
    const end = await handle.stat({ bigint: true })
    if (opened.size !== end.size || opened.mtimeNs !== end.mtimeNs || end.nlink !== 1n) throw conflict(path)
    return {
      bytes,
      proof: [end.dev, end.ino, end.mtimeNs, end.ctimeNs, end.mode].join('/'),
      mode: Number(opened.mode & 0o777n),
      modified: Number(end.mtimeMs),
    }
  } finally {
    await handle.close()
  }
}

export async function enumerate(root: Root, includeDocuments = false): Promise<ProjectTree> {
  const files: ProjectFile[] = []
  const documents: ProjectFile[] = []
  const images: ProjectFile[] = []
  let imagesTruncated = false
  let documentsTruncated = false
  const result = (truncated: boolean) => ({
    files,
    truncated,
    ...(includeDocuments ? { documents, documentsTruncated, images, imagesTruncated } : {}),
  })
  const folders = ['']
  let visited = 0
  while (folders.length) {
    const dir = folders.pop()!
    const absolute = dir ? await directory(root, dir.split('/')) : root.base
    if (!absolute) continue
    const entries = await readdir(absolute, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const path = dir ? dir + '/' + entry.name : entry.name
      if (includeDocuments && entry.isFile() && projectImage(path)) {
        if (images.length >= MAX_FILES) {
          imagesTruncated = true
          continue
        }
        const meta = await info(join(root.base, path))
        if (
          meta?.isFile() &&
          !meta.isSymbolicLink() &&
          meta.nlink === 1n &&
          meta.size > 0 &&
          meta.size <= imageLimit
        )
          images.push({ path, size: Number(meta.size), modified: Number(meta.mtimeMs) })
        continue
      }
      if (includeDocuments && entry.isFile() && projectDocument(path)) {
        if (documents.length >= MAX_FILES) {
          documentsTruncated = true
          continue
        }
        const meta = await info(join(root.base, path))
        if (meta?.isFile() && !meta.isSymbolicLink() && meta.nlink === 1n && meta.size <= DOCUMENT_BYTES)
          documents.push({ path, size: Number(meta.size), modified: Number(meta.mtimeMs) })
        continue
      }
      if (!safeSegment(entry.name)) continue
      if (++visited > MAX_FILES * 2 || files.length >= MAX_FILES) return result(true)
      if (path.length > 600 || path.split('/').length > 32) continue
      if (entry.isDirectory()) {
        if (path.split('/').length < 32) folders.push(path)
      } else if (entry.isFile()) {
        const metadata = await info(join(root.base, path))
        if (metadata?.isFile() && metadata.nlink === 1n && metadata.size <= FILE_BYTES) {
          files.push({ path, size: Number(metadata.size), modified: Number(metadata.mtimeMs) })
        }
      }
    }
  }
  return result(false)
}

async function installExclusive(from: string, to: string) {
  try {
    await link(from, to)
  } catch (error) {
    if (!['ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? ''))
      throw error
    await copyFile(from, to, constants.COPYFILE_EXCL)
  }
}

/** Publish generated bytes without replacing a file or following a new parent link. */
export async function createDelivery(root: Root, path: string, bytes: Uint8Array, assertLease: () => void) {
  await verifyRoot(root)
  const parts = path.split('/')
  const name = parts.pop()!
  deliveryExtension(name)
  if (parts.length > 31 || parts.some((part) => !safeSegment(part) || part.startsWith('.')))
    throw new Error('请选择项目内的普通子目录。')
  const folder = await directory(root, parts)
  if (!folder) throw new Error('所选目录已不存在，请重新选择。')
  const destination = join(folder, name)
  if (!inside(root, destination)) throw new Error('文件位置超出项目范围。')
  if (await info(destination)) throw new Error('此文件已存在，未覆盖。请使用另一个名称。')
  const parent = await info(folder)
  if (!parent?.isDirectory() || parent.isSymbolicLink()) throw new Error('所选目录不可用。')
  const temp = join(folder, '.ly-write-' + randomUUID())
  assertLease()
  const file = await open(temp, 'wx', 0o600)
  let original: { dev: bigint; ino: bigint } | undefined
  try {
    original = await file.stat({ bigint: true })
    try {
      await file.writeFile(bytes)
      await file.sync()
    } finally {
      await file.close()
    }
    await verifyRoot(root)
    if ((await directory(root, parts)) !== folder) throw new Error('所选目录已更改。')
    const after = await info(folder)
    const stored = await info(temp)
    if (
      after?.dev !== parent.dev ||
      after.ino !== parent.ino ||
      stored?.dev !== original.dev ||
      stored.ino !== original.ino ||
      stored.nlink !== 1n ||
      stored.size !== BigInt(bytes.byteLength)
    )
      throw new Error('交付时文件夹已变化，未写入目标文件。')
    assertLease()
    await installExclusive(temp, destination)
  } finally {
    await file.close().catch(() => undefined)
    const after = await info(folder).catch(() => null)
    if (original && after?.dev === parent.dev && after.ino === parent.ino) {
      const current = await info(temp).catch(() => null)
      if (current?.dev === original.dev && current.ino === original.ino)
        await unlink(temp).catch(() => undefined)
    }
  }
}

export async function replaceDisk(
  root: Root,
  path: string,
  expected: string | null,
  next: Uint8Array | null,
  mode: number,
  expectedProof?: string,
  valid?: () => void,
): Promise<void> {
  await verifyRoot(root)
  valid?.()
  const destination = await targetPath(root, path, next !== null)
  if (!destination) throw conflict(path)
  const temp = join(dirname(destination), '.ly-write-' + randomUUID())
  const original = temp + '.before'
  let ownsTemp = false
  let moved = false
  let published = false
  try {
    if (next !== null) {
      const file = await open(temp, 'wx', mode)
      ownsTemp = true
      try {
        await file.writeFile(next)
        await file.sync()
      } finally {
        await file.close()
      }
    }
    const prior = await readDisk(root, path)
    if ((prior?.document.version ?? null) !== expected) throw conflict(path)
    if (expectedProof !== undefined && prior?.proof !== expectedProof) throw conflict(path)
    valid?.()
    if (prior) {
      await rename(destination, original)
      moved = true
      const captured = await info(original)
      if (
        !captured?.isFile() ||
        captured.isSymbolicLink() ||
        captured.nlink !== 1n ||
        !prior.proof.startsWith(captured.dev + '/' + captured.ino + '/') ||
        captured.size !== BigInt(prior.bytes.length)
      )
        throw conflict(path)
      const handle = await open(original, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      try {
        if (digest(await handle.readFile()) !== expected) throw conflict(path)
      } finally {
        await handle.close()
      }
    }
    valid?.()
    if (next !== null) await installExclusive(temp, destination)
    published = true
  } finally {
    if (ownsTemp) await unlink(temp).catch(() => undefined)
    if (moved) {
      if (!published) {
        try {
          await installExclusive(original, destination)
        } catch {
          throw new Error(`${path} 已被外部程序改动，未覆盖。原文件保留在同目录 ${basename(original)}。`)
        }
      }
      await unlink(original).catch(() => undefined)
    }
  }
}
