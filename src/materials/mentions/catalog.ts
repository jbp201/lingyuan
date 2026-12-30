import { data, scope } from '../../core/app'
import type { Attachment, Project } from '../../core/types'
import type { StudioSummary } from '../../studio/contract'
import type { FileChoice } from './project'
import { localThread, turns, type Origin } from './history'
import { snapshotText, textLimit } from '../text'

export const kinds = ['全部', '本项目', '对话', '笔记', '作品', '回复', '代码', '文字稿'] as const
export type Group = (typeof kinds)[number]
export type Source = {
  key: string
  group: Exclude<Group, '全部' | '本项目'>
  label: string
  name: string
  tags?: string
  time: number
  content: string
  project?: boolean
  pinned?: boolean
  load?: () => Promise<string>
  file?: FileChoice
  origin?: Origin
}
const workNames = { document: '文稿', sheet: '工作簿', slides: '演示', research: '题录', pdf: 'PDF' }
export function records(project?: Project) {
  const owner = scope()
  const { notes, threads } = data()
  const pin = new Set(project?.pinnedSources)
  const linked = new Set(project?.linked)
  const gone = new Set(project?.hiddenResults)
  const include = (key: string, inside = false) =>
    !gone.has(key) && (pin.has(key) || linked.has(key) || inside)
  const rows: Source[] = []
  for (const n of notes) {
    if (n.removed || !n.content.trim()) continue
    const key = 'note:' + n.id
    rows.push({
      key,
      group: '笔记',
      label: '笔记',
      name: n.title || '无标题笔记',
      tags: n.tags.join(' '),
      time: n.updated,
      content: n.content,
      project: include(key, !!project && n.project === project.id),
      pinned: (!gone.has(key) && pin.has(key)) || n.pinned,
    })
  }
  if (project)
    for (const t of threads) {
      if (t.project !== project.id || !localThread(t)) continue
      for (const { a } of turns(t))
        for (const artifact of a.artifacts || []) linked.add(artifact.kind + ':' + artifact.id)
    }
  const extend = (works: StudioSummary[]) =>
    works.map<Source>((it) => {
      const key = it.kind + ':' + it.id
      return {
        key,
        label: workNames[it.kind],
        name: it.title,
        content: it.preview,
        time: it.updatedAt,
        group: '作品',
        pinned: pin.has(key) && !gone.has(key),
        project: include(key),
        load: async () => {
          if (scope() !== owner) throw Error('请在原资料空间中重新选择。')
          const { readStudioText } = await import('../../studio/library')
          return readStudioText(it.id, owner, textLimit + 1)
        },
      }
    })
  return { rows, extend, owner }
}
const normal = (word: string) => word.normalize('NFKC').toLocaleLowerCase()
export function suggestions(all: Source[], terms: string, group: Group) {
  const keys = normal(terms).trim().split(/\s+/).filter(Boolean)
  const ranked: Array<{ item: Source; weight: number }> = []
  for (const item of all) {
    if (group === '本项目' ? !item.project : group !== '全部' && group !== item.group) continue
    let weight = Number(!!item.project) * 14 + Number(!!item.pinned) * 10
    if (item.origin?.score !== undefined) weight += item.origin.score
    else if (keys.length) {
      const name = normal(item.name)
      let tags: string | undefined, body: string | undefined
      for (const word of keys) {
        if (name === word) weight += 90
        else if (name.startsWith(word)) weight += 65
        else if (name.includes(word)) weight += 44
        else if ((tags ??= normal(item.label + ' ' + (item.tags || ''))).includes(word)) weight += 24
        else if ((body ??= normal(item.content.slice(0, 10000))).includes(word)) weight += 8
        else {
          weight = -1
          break
        }
      }
    }
    if (weight >= 0) ranked.push({ item, weight })
  }
  return ranked.sort((a, b) => b.weight - a.weight || b.item.time - a.item.time).map((r) => r.item)
}
export async function textOf(item: Source): Promise<Attachment> {
  if (item.group === '对话') throw Error('请先选择所需的问答或段落。')
  if (item.file) throw Error('请在原项目中选择代码范围。')
  const raw = item.load ? await item.load() : item.content
  const text = raw.replace(/\r\n?/g, '\n')
  const value = snapshotText({
    id: item.key,
    kind: item.group === '笔记' ? 'note' : item.group === '作品' ? 'studio' : 'file',
    size: 0,
    text,
    name: item.name.slice(0, 180),
  })
  return { ...value, reuse: false }
}
