import { constants } from 'node:fs'
import { copyFile, link, lstat, open, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

type Mark = { path: string; identity: string; time: number; project: boolean }
const lifetime = 30 * 60 * 1000
const invalid = () => Error('文件已移动、更新，或本次定位记录已过期。请在保存目录中核对。')
const problem = (e: unknown) => (e as NodeJS.ErrnoException)?.code
async function identity(path: string) {
  try {
    const s = await lstat(path, { bigint: true })
    if (!s.isFile()) throw Error('请选择普通文件，或换一个名称。')
    return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/')
  } catch (e) {
    if (problem(e) !== 'ENOENT') throw e
  }
}

// For Save As, let the shell see a finished copy. Keep the previous file
// until the data have been flushed. New destinations must not clobber a
// file created by another app while the export was being written.
export async function publishCopy(path: string, bytes: Uint8Array, current: () => boolean) {
  const prior = await identity(path)
  const staged = join(dirname(path), '.lingyuan-' + randomUUID() + '.tmp')
  if (!current()) throw Error('资料空间已切换，已取消保存。')
  const output = await open(staged, 'wx', 0o600)
  let owns = true
  try {
    try {
      await output.writeFile(bytes)
      await output.sync()
      if ((await output.stat()).size !== bytes.byteLength) throw Error('文件没有写完整，请重新保存。')
    } finally {
      await output.close()
    }
    if (prior && (await identity(path)) !== prior) throw Error('目标在保存期间已变化，请重新选择位置。')
    if (!current()) throw Error('资料空间已切换，已取消保存。')
    if (prior) {
      await rename(staged, path)
      owns = false
    } else {
      try {
        await link(staged, path)
      } catch (e) {
        if (
          !['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EACCES', 'ENOSYS', 'EXDEV', 'EINVAL'].includes(
            problem(e) || '',
          )
        )
          throw e
        if (!current()) throw Error('资料空间已切换，已取消保存。')
        // Certain removable volumes cannot create links. Keep no-overwrite semantics there.
        await copyFile(staged, path, constants.COPYFILE_EXCL)
      }
    }
  } finally {
    if (owns) await unlink(staged).catch(() => {})
  }
}

/** Absolute destinations never cross IPC. Only Save As and the validated
 * workspace delivery path can supply a receipt. No launch or path input. */
export function createLocations(show: (path: string) => void) {
  const recent = new Map<string, Mark>()
  let generation = 0,
    desk = 0
  const clock = () => Date.now()
  const expire = () => {
    const now = clock()
    for (const [key, mark] of recent) if (now < mark.time || now - mark.time >= lifetime) recent.delete(key)
  }
  async function mark(path: string, project = false) {
    const owner = generation,
      session = desk
    expire()
    const stamp = await identity(path).catch(() => undefined)
    if (!stamp || owner !== generation || (project && session !== desk)) return
    const id = randomUUID()
    if (recent.size >= 48) recent.delete(recent.keys().next().value!)
    recent.set(id, { path, identity: stamp, time: clock(), project })
    return id
  }
  return {
    clear() {
      generation++
      desk++
      recent.clear()
    },
    closeProject() {
      desk++
      for (const [key, v] of recent) if (v.project) recent.delete(key)
    },
    rememberProject: (path: string) => mark(path, true),
    async save(bytes: Uint8Array, choose: () => Promise<string | undefined>) {
      if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.byteLength > 512 * 1024 * 1024)
        throw Error('文件为空或过大。')
      const owner = generation
      const path = await choose()
      if (!path) return null
      try {
        await publishCopy(path, bytes, () => generation === owner)
      } catch (e) {
        const code = problem(e)
        if (code === 'EEXIST') throw Error('所选文件已变化，请确认后再保存。')
        if (code === 'ENOSPC') throw Error('磁盘空间不足，请换一个保存位置。')
        if (code) throw Error('未能保存。请关闭占用文件的程序，或选择其他目录。')
        throw e
      }
      if (generation !== owner) return null
      const receipt = await mark(path)
      return generation === owner ? { name: basename(path), receipt } : null
    },
    async reveal(id: string) {
      expire()
      const saved = recent.get(id)
      if (!saved) throw invalid()
      const now = await identity(saved.path).catch(() => undefined)
      expire()
      if (now !== saved.identity || recent.get(id) !== saved) {
        recent.delete(id)
        throw invalid()
      }
      show(saved.path)
    },
  }
}
