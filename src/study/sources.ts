import { go, id, data, scope, openThread, openStudio } from '../core/app'
import { records, type Source } from '../materials/mentions/catalog'
import type { Origin, StudyClip } from './types'
import { shortText } from './core'

export async function sources(owner: string) {
  const { rows, extend } = records()
  const [works, speech] = await Promise.all([
    import('../studio/library').then((m) => m.listStudioItems(owner)),
    import('../listen/references').then((m) => m.mentions(owner)),
  ])
  if (owner !== scope()) throw Error('请返回原来的资料空间。')
  return [...rows.filter((t) => t.group !== '代码'), ...extend(works), ...speech]
}
const timeLabel = (ms: number) => {
  const sec = Math.floor(ms / 1000)
  return [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
export async function fromLocal(src: Source, owner: string): Promise<StudyClip[]> {
  if (scope() !== owner) throw Error('请返回原来的资料空间。')
  if (src.key.startsWith('transcript/')) {
    const { readRecord } = await import('../listen/library')
    const r = await readRecord(owner, src.key.slice(11))
    return r.cues
      .filter((c) => c.text.trim())
      .map((c) => ({
        source: shortText(r.title, 192) + ' · ' + timeLabel(c.start),
        text: c.text,
        origin: { key: src.key, cue: c.id },
      }))
  }
  const text = src.load ? await src.load() : src.content
  if (!text?.trim()) throw Error('这份材料没有可选文字。图像和扫描 PDF 可先做文字识别。')
  return paragraphs(src.key, src.name, text)
}
export const noteClips = (id: string, title: string, text: string) => paragraphs('note:' + id, title, text)
function paragraphs(key: string, title: string, text: string) {
  const name = shortText(title, 206)
  const clipped = shortText(text, 120000)
    .replace(/\p{Surrogate}/gu, '\uFFFD')
    .replace(/\r\n?/g, '\n')
  const parts = clipped
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  const list: StudyClip[] = []
  for (const [i, p] of parts.entries()) {
    for (let start = 0; start < p.length;) {
      const word = shortText(p.slice(start), 3200)
      if (!word) break
      list.push({
        text: word,
        source: parts.length === 1 ? name : name + ' · 段 ' + (i + 1),
        origin: { key },
      })
      start += word.length
    }
  }
  return list
}

export async function trace(origin: Origin) {
  const { key, cue } = origin
  const owner = scope()
  if (key.startsWith('transcript/')) {
    const { library } = await import('../listen/library')
    const record = key.slice(11)
    if ((await library(owner)).some((v) => v.id === record) && scope() === owner)
      return go('listen', { listenRequest: { id: id(), record, cue } })
  } else if (key.startsWith('note:')) {
    const n = data().notes.find((t) => !t.removed && 'note:' + t.id === key)
    if (n) return go('library', { noteId: n.id, project: n.project })
  } else if (key.startsWith('answer:')) {
    const ref = key.slice(7)
    const t = data().threads.find((t) => t.entries.some((e) => e.id === ref))
    if (t) return openThread(t.id, ref)
  } else {
    const { listStudioItems } = await import('../studio/library')
    const row = (await listStudioItems(owner)).find((it) => it.kind + ':' + it.id === key)
    if (row && scope() === owner) return openStudio({ kind: row.kind, itemId: row.id })
  }
  throw Error('原资料已删除、移动或当前无法打开。卡片中的原句仍然保留。')
}
