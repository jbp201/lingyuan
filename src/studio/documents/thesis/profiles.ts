import { readData, writeData } from '../../../core/storage'
import { validFormat, type Format } from './schema'

export interface Profile {
  id: string
  name: string
  updated: number
  format: Format
}
const root = (scope: string) => 'thesis-profiles/v1/' + encodeURIComponent(scope)
export async function profiles(scope: string): Promise<Profile[]> {
  const rows = await readData<Profile[]>(root(scope), [])
  if (
    !Array.isArray(rows) ||
    rows.some(
      (p) =>
        !p ||
        typeof p.id !== 'string' ||
        typeof p.name !== 'string' ||
        !Number.isFinite(p.updated) ||
        !validFormat(p.format),
    )
  )
    throw new Error('本机方案暂时无法读取，原记录未覆盖。仍可设置当前文稿的格式。')
  return rows
}
async function change(scope: string, edit: (items: Profile[]) => Profile[]) {
  const task = async () => {
    const fresh = edit(await profiles(scope))
    await writeData(root(scope), fresh)
    return fresh
  }
  return window.navigator?.locks ? window.navigator.locks.request(root(scope), task) : task()
}
export function addProfile(scope: string, name: string, format: Format) {
  const label = name.trim()
  if (!label || label.length > 60) throw new Error('请填写 60 字以内的方案名称。')
  if (!validFormat(format)) throw new Error('请先检查格式值。')
  return change(scope, (rows) => {
    if (rows.some((p) => p.name === label))
      throw new Error('该方案名已存在。请改用其他名称，原方案不会被覆盖。')
    return [{ id: crypto.randomUUID(), name: label, updated: Date.now(), format }, ...rows]
  })
}
export function deleteProfile(scope: string, id: string) {
  return change(scope, (rows) => rows.filter((p) => p.id !== id))
}
