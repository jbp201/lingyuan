import { create } from 'zustand'
import { unpackSignature } from './signed'
import { allSkills, builtin } from '../core/skills'
import { readPublic } from '../platform'
import { readData, writeData } from '../core/storage'
import { safeError, update, toast } from '../core/app'
import type { Skill } from '../core/types'
import { practiceOf, type Practice } from './practice'

const location = 'https://tonkenbyg.com/lingyuan/skills/catalog.json'
const cache = 'market/verified.v1'
export type Listing = Required<Skill>
type Catalog = { version: 1; revision: number; skills: Listing[]; practice: Map<string, Practice> }
type Panel = { catalog?: Catalog; busy: boolean; error?: string; lastFetched?: number }
export const useMarket = create<Panel>(() => ({ busy: false }))
const set = useMarket.setState
async function verify(raw: string): Promise<Catalog> {
  const { version, revision, skills } = await unpackSignature(raw)
  if (version !== 1 || !Number.isSafeInteger(revision) || !Array.isArray(skills) || skills.length > 500)
    throw new Error('请更新灵元后再获取此版本目录。')
  const ids = new Set(builtin.map((b) => b.id))
  const practice = new Map<string, Practice>()
  const list = skills.map((s: Listing & { practice?: unknown }) => {
    if (
      !s ||
      typeof s.id !== 'string' ||
      !/^[a-z][a-z0-9-]{1,60}$/.test(s.id) ||
      ids.has(s.id) ||
      !Number.isInteger(s.version) ||
      s.version <= 0 ||
      !Array.isArray(s.examples) ||
      !s.examples.every((v) => typeof v === 'string') ||
      ![s.name, s.description, s.group, s.system, s.accent, s.icon].every(
        (v) => typeof v === 'string' && v.length > 0,
      )
    )
      throw new Error('目录中有不兼容的技能。')
    ids.add(s.id)
    if (s.practice != null) practice.set(s.id, practiceOf(s, s.practice))
    return {
      id: s.id,
      version: s.version,
      source: 'catalog' as const,
      name: s.name,
      description: s.description,
      group: s.group,
      icon: s.icon,
      accent: s.accent,
      examples: s.examples.slice(0, 8),
      system: s.system,
    }
  })
  return { version, revision, skills: list, practice }
}
let packagedRead: Promise<void> | undefined
/** Slash search is local. Share the verification pass with the market without
 * turning every keystroke into an update check. */
export function localCatalog() {
  if (useMarket.getState().catalog) return Promise.resolve()
  if (!packagedRead) {
    packagedRead = (async () => {
      const saved = await readData<{ raw: string; at: number } | undefined>(cache, undefined).catch(
        () => undefined,
      )
      const previous = saved?.raw ? await verify(saved.raw).catch(() => undefined) : undefined
      const packaged = await import('../../site/skills/catalog.json?raw')
        .then((m) => verify(m.default))
        .catch(() => undefined)
      const useSaved = previous && (!packaged || previous.revision >= packaged.revision)
      const base = useSaved ? previous : packaged
      if (base && base.revision > (useMarket.getState().catalog?.revision ?? 0))
        set({ catalog: base, lastFetched: useSaved && saved ? saved.at : 0 })
    })().finally(() => {
      packagedRead = undefined
    })
  }
  return packagedRead
}

export async function loadCatalog(force = false) {
  const current = useMarket.getState()
  if (
    current.busy ||
    (!force && current.catalog && (!navigator.onLine || Date.now() - (current.lastFetched || 0) < 900000))
  )
    return
  set({ busy: true, error: undefined })
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 16000)
  try {
    if (!current.catalog) {
      await localCatalog()
      const ready = useMarket.getState()
      if (!force && ready.catalog && (Date.now() - (ready.lastFetched || 0) < 900000 || !navigator.onLine))
        return
    }
    const raw = await readPublic(location, ctrl.signal)
    const next = await verify(raw)
    if (next.revision < (useMarket.getState().catalog?.revision || 0))
      throw new Error('站点目录较旧，继续使用本机版本。')
    const at = Date.now()
    if (next.revision !== (useMarket.getState().catalog?.revision || 0) || force)
      await writeData(cache, { raw, at })
    set({ catalog: next, lastFetched: at })
  } catch (e) {
    if (!force && useMarket.getState().catalog) set({ lastFetched: Date.now() })
    else set({ error: ctrl.signal.aborted ? '获取技能目录超时。' : safeError(e) })
  } finally {
    clearTimeout(timer)
    set({ busy: false })
  }
}
export function install(item: Skill) {
  const fresh = useMarket
    .getState()
    .catalog?.skills.find((v) => v.id === item.id && v.version === item.version)
  if (!fresh) throw new Error('此技能已更新，请刷新后再安装。')
  const old = allSkills().find((s) => s.id === item.id)
  if (old && old.source !== 'catalog') throw new Error('本机已有同名指令，请先修改个人指令名称。')
  if (old && (old.version ?? 0) >= fresh.version) return old
  update((s) => ({ skills: [fresh, ...s.skills.filter((v) => v.id !== fresh.id)] }))
  toast((old ? '已更新 ' : '已安装 ') + fresh.name)
  return fresh
}
export function installBundle(items: Listing[]) {
  const known = new Map(allSkills().map((s) => [s.id, s]))
  const snapshot = useMarket.getState().catalog
  const add: Listing[] = []
  for (const item of items) {
    const listed = snapshot?.skills.find((s) => s.id === item.id && s.version === item.version)
    if (!listed) throw new Error('目录已经更新，请重新选择技能。')
    const old = known.get(item.id)
    if (old && old.source !== 'catalog')
      throw new Error('「' + listed.name + '」与已有指令冲突，请取消勾选或先更名。')
    if (!old || (old.version || 0) < listed.version) add.push(listed)
  }
  if (add.length) {
    const ids = new Set(add.map((s) => s.id))
    update((s) => ({ skills: [...add, ...s.skills.filter((s) => !ids.has(s.id))] }))
  }
  return add.length
}
