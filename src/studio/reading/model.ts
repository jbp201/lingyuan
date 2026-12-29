import type { CitationStyle, PageRect, Source } from '../model'

export type Side = 'a' | 'b'
export type Layer = 'pdf' | 'ocr'
export type Position = { file: string; page: number; view: 'image' | 'text' }
export interface RecordLink {
  library: string
  key: string
  source: Source
  /** Exact PDF bytes for which the reader confirmed this bibliographic record. */
  stamp: string
  confirmed: number
}
export interface Material {
  id: string
  title: string
  pages: number
  last: number
  /** A portable copy may lack its PDF. Its new local placeholder ID is never a lookup key. */
  missing?: boolean
  checksum?: string
  suggestion?: { library: string; key: string }
  record?: RecordLink
}
export const roles = {
  unassigned: '未分类',
  context: '背景',
  method: '方法',
  support: '支持',
  alternative: '不同结果',
  limit: '局限',
  question: '疑问',
}
export type Role = keyof typeof roles
export interface Topic {
  id: string
  title: string
  thought: string
}
export interface Excerpt {
  /** Exact substring with a zero-based UTF-16 offset, never a paraphrase. */
  text: string
  at: number
  layer: Layer
  pageStamp: string
  checked?: number
}
export interface Clip {
  id: string
  file: string
  title: string
  page: number
  printed: string
  stamp: string
  quote?: Excerpt
  /** Hand-entered text from an older PDF annotation which has no exact, unambiguous anchor. */
  unplaced?: string
  note: string
  role: Role
  topic: string
  region?: PageRect
  imported?: string
}
export interface Study {
  id: string
  title: string
  style: CitationStyle
  files: Material[]
  positions: Record<Side, Position>
  active: Side
  topics: Topic[]
  topic: string
  clips: Clip[]
}
export interface Summary {
  id: string
  title: string
  files: number
  clips: number
  updated: number
}
export const maxFiles = 60
export const maxClips = 1000
export const maxText = 6000
export const id = () => crypto.randomUUID()
export const opposite = (side: Side) => (side === 'a' ? 'b' : 'a')
export const emptyPosition = (): Position => ({ file: '', page: 1, view: 'image' })
export const newTopic = (title: string): Topic => ({ id: id(), title, thought: '' })
export const location = (clip: Clip) =>
  `PDF 第 ${clip.page} 页` + (clip.printed.trim() ? ` · 印刷页码 ${clip.printed.trim()}` : '')
export const newStudy = (title = '我的研读'): Study => {
  const topic = newTopic('未分组')
  return {
    id: id(),
    title,
    style: 'gb',
    files: [],
    positions: { a: emptyPosition(), b: emptyPosition() },
    active: 'a',
    topics: [topic],
    topic: topic.id,
    clips: [],
  }
}
export const summarize = (study: Study): Summary => ({
  id: study.id,
  title: study.title,
  files: study.files.length,
  clips: study.clips.length,
  updated: Date.now(),
})

export function position(study: Study, side: Side, next: Position): Study {
  const current = study.positions[side]
  if (
    current.file === next.file &&
    current.page === next.page &&
    current.view === next.view &&
    study.active === side
  )
    return study
  const files = study.files.map((f) =>
    f.id === next.file && f.last !== next.page ? { ...f, last: next.page } : f,
  )
  return { ...study, active: side, files, positions: { ...study.positions, [side]: next } }
}

export function navigate(study: Study, side: Side, page: number, linked: boolean) {
  const here = study.positions[side]
  const target = study.files.find((f) => f.id === here.file)
  if (!target || !Number.isInteger(page) || page < 1 || page > target.pages)
    throw new Error('请输入这份 PDF 内的有效页码。')
  const there = opposite(side)
  const other = study.positions[there]
  const peer = study.files.find((f) => f.id === other.file)
  if (linked && peer) {
    const next = other.page + page - here.page
    if (next < 1 || next > peer.pages) throw new Error('另一窗已到边界。可关闭联动后单独翻页。')
    study = position(study, there, { ...other, page: next })
  }
  return position(study, side, { ...here, page })
}

export function addMaterials(study: Study, files: Material[], target?: Side) {
  const known = new Set(study.files.map((f) => f.id))
  const extra = files.filter((file) => {
    if (known.has(file.id)) return false
    known.add(file.id)
    return true
  })
  if (study.files.length + extra.length > maxFiles)
    throw new Error(`一个工作集最多 ${maxFiles} 份 PDF，请分组添加。`)
  const suggestions = new Map(files.filter((f) => f.suggestion).map((f) => [f.id, f.suggestion]))
  const retained = study.files.map((file) =>
    !file.record && suggestions.has(file.id) ? { ...file, suggestion: suggestions.get(file.id) } : file,
  )
  let next = { ...study, files: [...retained, ...extra] }
  const side = target ?? (!study.positions.a.file ? 'a' : !study.positions.b.file ? 'b' : study.active)
  const show = (s: Side, file: Material) => {
    next = position(next, s, { file: file.id, page: file.last, view: 'image' })
  }
  const second = opposite(side)
  if (files[1] && !next.positions[second].file) show(second, files[1])
  if (files[0]) show(side, files[0])
  return next
}

export function removeMaterial(study: Study, file: string): Study {
  const clear = (s: Side) => (study.positions[s].file === file ? emptyPosition() : study.positions[s])
  const positions = { a: clear('a'), b: clear('b') }
  return {
    ...study,
    files: study.files.filter((f) => f.id !== file),
    positions,
    active: positions[study.active].file
      ? study.active
      : positions.a.file
        ? 'a'
        : positions.b.file
          ? 'b'
          : 'a',
  }
}

export type Original = Pick<Clip, 'file' | 'page' | 'title' | 'stamp'>
export const sameOriginal = (a: Original, b: Original) => a.file === b.file && a.stamp === b.stamp
export function originOf(study: Study, file: Material): Original | undefined {
  const clip = study.clips.find((c) => c.file === file.id && (!file.checksum || c.stamp === file.checksum))
  if (clip) return clip
  const stamp = file.checksum || file.record?.stamp
  return stamp ? { file: file.id, title: file.title, page: file.last, stamp } : undefined
}

/** A reimport gets a different Studio id. Never resolve it by name alone, and never
 * move a note across PDF versions or carry its human review to a changed source link. */
export function restoreOriginal(study: Study, previous: Original, file: Material, stamp: string): Study {
  if (!previous.stamp || previous.stamp !== stamp) throw new Error('内容与摘录时的原件不一致，关联未修改。')
  const old = study.files.find((f) => f.id === previous.file)
  const replace = !study.clips.some((c) => c.file === previous.file && c.stamp !== previous.stamp)
  const material = study.files.find((f) => f.id === file.id)
  const suggestion = old?.record?.library
    ? { library: old.record.library, key: old.record.key }
    : old?.suggestion
  const next: Material = {
    ...file,
    last: previous.page,
    suggestion: material?.suggestion ?? suggestion,
    record:
      material?.record?.stamp === stamp
        ? material.record
        : old?.record?.stamp === stamp
          ? { ...old.record, confirmed: 0 }
          : undefined,
    checksum: stamp,
    missing: undefined,
  }
  const files = study.files.filter((f) => f.id !== file.id && (!replace || f.id !== previous.file))
  if (files.length >= maxFiles) throw new Error('请先移出不用的资料，腾出工作集容量。')
  const move = (p: Position) => (p.file === previous.file && replace ? { ...p, file: file.id } : p)
  const clips = study.clips.map((item) =>
    sameOriginal(item, previous)
      ? {
          ...item,
          file: file.id,
          title: file.title,
          quote: item.quote && { ...item.quote, checked: undefined },
        }
      : item,
  )
  return position(
    {
      ...study,
      files: [...files, next],
      clips,
      positions: { a: move(study.positions.a), b: move(study.positions.b) },
    },
    study.active,
    { file: file.id, page: previous.page, view: 'image' },
  )
}

export function editClip(study: Study, clip: Clip): Study {
  const exists = study.clips.some((c) => c.id === clip.id)
  if (!exists && study.clips.length >= maxClips) throw new Error(`每个工作集最多 ${maxClips} 条笔记。`)
  return {
    ...study,
    topic: clip.topic,
    clips: exists ? study.clips.map((c) => (c.id === clip.id ? clip : c)) : [...study.clips, clip],
  }
}

/** Only the editorial grouping changes. A batch action can never confirm an excerpt. */
export function arrangeClips(study: Study, ids: Set<string>, topic?: Topic, role?: Role): Study {
  if (!ids.size || (!topic && !role)) return study
  const topics =
    topic && !study.topics.some((t) => t.id === topic.id) ? [...study.topics, topic] : study.topics
  const clips = study.clips.map((item) =>
    ids.has(item.id) ? { ...item, topic: topic?.id ?? item.topic, role: role ?? item.role } : item,
  )
  return { ...study, topics, topic: topic?.id ?? study.topic, clips }
}

/** Move only within a topic. Filtered and unfiltered views always produce the same writing order. */
export function reorderClip(study: Study, clip: Clip, by: -1 | 1): Study {
  const clips = [...study.clips]
  const current = clips.indexOf(clip)
  if (current < 0) return study
  for (let i = current + by; i >= 0 && i < clips.length; i += by) {
    if (clips[i].topic === clip.topic) {
      clips[current] = clips[i]
      clips[i] = clip
      return { ...study, clips }
    }
  }
  return study
}
export const grouped = (study: Study, selected?: Set<string>) =>
  study.topics.map((topic) => ({
    topic,
    clips: study.clips.filter((c) => c.topic === topic.id && (!selected?.size || selected.has(c.id))),
  }))
export function removeTopic(study: Study, id: string) {
  const topics = study.topics.filter((t) => t.id !== id)
  if (!topics.length) return study
  return {
    ...study,
    topics,
    topic: study.topic === id ? topics[0].id : study.topic,
    clips: study.clips.map((c) => (c.topic === id ? { ...c, topic: topics[0].id } : c)),
  }
}
