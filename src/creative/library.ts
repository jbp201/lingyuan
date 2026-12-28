import { readData, writeData } from '../core/storage'
import { parseScene } from './parse'
import { MAX_SOURCE, type SceneData } from './scene'

export interface SceneCard {
  id: string
  title: string
  updated: number
  count: number
  actions?: number
  cover?: string
}
export interface Project {
  id: string
  scene: SceneData
  revision: number
}

const queues = new Map<string, Promise<void>>()
function prefix(scope: string) {
  return 'creative/v1/' + encodeURIComponent(scope) + '/'
}
function projectPath(scope: string, id: string) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('场景编号无效。')
  return prefix(scope) + 'project/' + id
}
function enqueue<T>(scope: string, action: () => Promise<T>) {
  const prior = queues.get(scope) ?? Promise.resolve()
  const job = prior.then(action)
  const done = job.then(
    () => undefined,
    () => undefined,
  )
  queues.set(scope, done)
  void done.then(() => {
    if (queues.get(scope) === done) queues.delete(scope)
  })
  return job
}
export function newScene(scene: SceneData): Project {
  return { id: crypto.randomUUID(), scene, revision: 0 }
}
export async function listScenes(scope: string): Promise<SceneCard[]> {
  return readData<SceneCard[]>(prefix(scope) + 'list', [])
}
export async function loadScene(scope: string, id: string): Promise<Project> {
  await queues.get(scope)
  const stored = await readData<Project | null>(projectPath(scope, id), null)
  if (!stored || stored.id !== id) throw new Error('找不到本机项目，可能已被移除。')
  return { id, revision: stored.revision, scene: parseScene(stored.scene, true) }
}
export async function lastScene(scope: string): Promise<Project | null> {
  const id = await readData<string | null>(prefix(scope) + 'current', null)
  if (!id) return null
  const stored = await readData<Project | null>(projectPath(scope, id), null)
  return stored ? { id, revision: stored.revision, scene: parseScene(stored.scene, true) } : null
}
export function rememberScene(scope: string, id: string) {
  return writeData(prefix(scope) + 'current', id)
}

export function saveScene(scope: string, project: Project, cover?: string): Promise<SceneCard> {
  const scene = project.scene
  return enqueue(scope, async () => {
    const location = projectPath(scope, project.id)
    const list = await listScenes(scope)
    const previous = list.find((item) => item.id === project.id)
    if (previous && previous.updated > project.revision)
      throw new Error('此项目已在另一个窗口更新，请保存副本。')
    if (JSON.stringify(scene).length > MAX_SOURCE)
      throw new Error('项目文件超过容量限制，请删除部分内嵌模型后保存。')
    const revision = Math.max(Date.now(), project.revision + 1)
    const card: SceneCard = {
      id: project.id,
      title: scene.title,
      updated: revision,
      count: scene.parts.length,
      actions: scene.animations?.filter((c) => c.tracks.length).length,
      cover: cover ?? previous?.cover,
    }
    await writeData(location, { id: project.id, scene, revision })
    await writeData(prefix(scope) + 'list', [card, ...list.filter((item) => item.id !== project.id)])
    return card
  })
}
export function removeScene(scope: string, id: string) {
  return enqueue(scope, async () => {
    const list = await listScenes(scope)
    await writeData(projectPath(scope, id), null)
    await writeData(
      prefix(scope) + 'list',
      list.filter((item) => item.id !== id),
    )
    if ((await readData(prefix(scope) + 'current', '')) === id)
      await writeData(prefix(scope) + 'current', null)
  })
}
