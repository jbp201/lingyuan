import { readData, writeData } from '../core/storage'
import type { BoardData, BoardProject, BoardSummary } from './contracts'
import { uid, verifySize } from './model'
import { parseBoard } from './parse'

export const boardEvent = 'lingyuan:board-change'
const queues = new Map<string, Promise<void>>()
const base = (scope: string) => 'boards/v1/' + encodeURIComponent(scope) + '/'
function key(scope: string, id: string) {
  if (!/^[a-zA-Z0-9_-]{1,90}$/.test(id)) throw new Error('白板编号无效。')
  return base(scope) + 'files/' + id
}

function exclusive<T>(scope: string, task: () => Promise<T>): Promise<T> {
  const start = queues.get(scope) || Promise.resolve()
  const job = start.then(task)
  const idle = job.then(
    () => {},
    () => {},
  )
  queues.set(scope, idle)
  void idle.then(() => {
    if (queues.get(scope) === idle) queues.delete(scope)
  })
  return job
}

const catalog = (scope: string) => readData<BoardSummary[]>(base(scope) + 'shelf', [])
export async function listBoards(scope: string): Promise<BoardSummary[]> {
  await queues.get(scope)
  return catalog(scope)
}

export async function loadBoard(scope: string, id: string): Promise<BoardProject> {
  await queues.get(scope)
  const item = await readData<BoardProject | null>(key(scope, id), null)
  if (!item || item.id !== id) throw new Error('找不到这张白板，请确认是否仍在当前空间。')
  return { ...item, data: parseBoard(item.data, true) }
}

function changed(scope: string, id: string) {
  if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent(boardEvent, { detail: { scope, id } }))
}

export function summary(item: BoardProject): BoardSummary {
  const { data } = item
  return {
    id: item.id,
    title: data.title,
    updated: item.revision,
    layout: data.layout,
    theme: data.theme,
    nodes: data.nodes.length,
    edges: data.edges.length,
  }
}

export function saveBoard(scope: string, item: BoardProject): Promise<BoardProject> {
  verifySize(item.data)
  return exclusive(scope, async () => {
    const where = key(scope, item.id)
    const shelf = await catalog(scope)
    const last = shelf.find((v) => v.id === item.id)
    if ((last?.updated || 0) !== item.revision)
      throw new Error('另一处已更新或删除这张白板，请导出文件或另存副本。')
    const project = { ...item, revision: Math.max(Date.now(), item.revision + 1) }
    await writeData(where, project)
    await writeData(base(scope) + 'shelf', [summary(project), ...shelf.filter((v) => v.id !== item.id)])
    changed(scope, item.id)
    return project
  })
}

export async function createBoard(scope: string, data: BoardData) {
  return saveBoard(scope, { id: uid(), revision: 0, data })
}

export function deleteBoard(scope: string, id: string) {
  return exclusive(scope, async () => {
    const shelf = await catalog(scope)
    await writeData(key(scope, id), null)
    await writeData(
      base(scope) + 'shelf',
      shelf.filter((v) => v.id !== id),
    )
    changed(scope, id)
  })
}
