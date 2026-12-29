import { bytesOf, type ExampleSet } from '../catalog/samples'
import { data, go, id, saveLocal, scope, update } from '../core/app'
import type { Project } from '../core/types'
import { createLessonFiles } from '../studio/library'
import { requestContent } from '../studio/ingest'
import type { StudioContent } from '../studio/model'
import { practice, type Track } from './model'

export async function beginLesson(track: Track, pack: ExampleSet | undefined, owner: string) {
  const lesson = practice[track]
  const files: { title: string; content: StudioContent }[] = []
  const name = '练习 · ' + lesson.title
  const titles = new Set(data().projects.map((item) => item.title))
  let title = name,
    suffix = 1
  while (titles.has(title)) title = name + ' ' + ++suffix
  const contents = track === 'monthly' ? (await import('./monthly')).serviceLesson() : null
  for (const [i, meta] of lesson.files.entries()) {
    let content: StudioContent | undefined = contents?.[i]
    if (!content) {
      const file = pack?.items.find((v) => v.name === meta.name)
      if (!file) throw Error('练习材料尚未准备好。请刷新目录或重新打开练习材料。')
      content = await requestContent({
        kind: meta.kind,
        id: id(),
        file: { name: file.name, bytes: await bytesOf(file) },
      })
    }
    if (content.kind !== meta.kind) throw Error('文件格式与练习所需类型不同。请重新加载练习材料。')
    files.push({ title: (suffix === 1 ? '练习' : '练习 ' + suffix) + ' · ' + meta.label, content })
  }
  if (scope() !== owner) throw Error('已切换账号，请重新选择。')
  const works = await createLessonFiles(files, owner)
  if (scope() !== owner) return
  const linked = works.map((s) => s.kind + ':' + s.id)
  const now = Date.now()
  const project: Project = {
    id: id(),
    title,
    created: now,
    updated: now,
    color: track === 'campus' ? 'indigo' : 'teal',
    preset: track === 'campus' ? 'thesis' : 'office',
    goal: lesson.goal,
    linked,
    pinnedSources: linked.slice(0, 2),
    exercise: { track, items: works.map((s) => s.id), correct: [] },
  }
  update((s) => ({ projects: [project, ...s.projects] }))
  await saveLocal()
  if (scope() === owner) go('spaces', { project: project.id, projectTab: 'overview' })
}
