import { lstat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path'
import { deliveryExtension } from '../../src/code/delivery'
import { createDelivery, inside, type Root } from './disk'

async function suggestion(root: Root, name: string) {
  const ext = extname(name)
  const prefix = name.slice(0, -ext.length)
  for (let i = 1; i <= 999; i++) {
    const target = join(root.base, i === 1 ? name : prefix + ' (' + i + ')' + ext)
    const exists = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (!exists) return target
  }
  throw new Error('该文件名的副本过多，请修改交付文件名。')
}

function validateContent(extension: string, bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > 512 * 1024 * 1024)
    throw new Error('交付文件为空或超过 512 MB。')
  const prefix = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(1024, bytes.byteLength))
  const signature = prefix.toString('latin1', 0, 6)
  const valid =
    extension === 'pdf'
      ? signature.startsWith('%PDF-')
      : ['zip', 'docx', 'xlsx', 'pptx'].includes(extension)
        ? /^PK(?:\x03\x04|\x05\x06|\x07\x08)/.test(signature)
        : !prefix.includes(0) && !signature.startsWith('MZ')
  if (!valid) throw new Error('交付文件的内容与格式不符，请重新生成。')
}

export async function saveDelivery(
  root: Root,
  name: string,
  bytes: Uint8Array,
  choose: (suggested: string) => Promise<string | null>,
  assertLease: () => void,
  remember?: (path: string) => Promise<string | undefined>,
) {
  const extension = deliveryExtension(name)
  validateContent(extension, bytes)
  try {
    const suggested = await suggestion(root, name)
    assertLease()
    const selected = await choose(suggested)
    if (!selected) return null
    assertLease()
    if (!isAbsolute(selected) || !inside(root, selected) || selected.split(/[\\/]/).includes('..'))
      throw new Error('请选择当前项目文件夹内的位置，或使用普通另存为。')
    const final = basename(selected)
    if (deliveryExtension(final) !== extension) throw new Error('请保留原始交付文件格式。')
    const local = relative(root.base, dirname(selected))
    const parts = local ? local.split(/[\\/]/) : []
    await createDelivery(root, [...parts, final].join('/'), bytes, assertLease)
    // Saving has already succeeded. A project switch may only suppress
    // the optional location, never turn a completed write into a failure.
    if (remember)
      try {
        assertLease()
        const receipt = await remember(selected)
        if (receipt) return { name: final, receipt }
      } catch {
        /* file saved without a shortcut */
      }
    return { name: final }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'EEXIST') throw new Error('所选文件已存在，未覆盖。请使用另一个名称。')
    if (code === 'ENOSPC') throw new Error('磁盘空间不足，未能另存项目文件。')
    if (code) throw new Error('无法在所选项目位置保存，请检查目录权限。')
    throw error
  }
}
