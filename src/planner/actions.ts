import { useEffect, useState, useSyncExternalStore, type DragEvent } from 'react'
import { useData } from '../core/app'
import type { Project } from '../core/types'
import type { Task, TaskState, PlannerProps } from './contracts'
import { planner } from './store'
import { dateKey } from './dates'

export interface TaskActions {
  tasks: Task[]
  today: string
  now: number
  projects: Project[]
  inspect: (task: Task) => void
  add: (day?: string, state?: TaskState) => void
  state: (task: Task, value: TaskState) => void
  move: (task: Task, day?: string) => void
  options: (task: Task) => void
}
export type Links = Pick<PlannerProps, 'openNote' | 'openThread' | 'openProject'>
export function usePlanner(owner: string) {
  const [store] = useState(() => planner(owner))
  const view = useSyncExternalStore(store.subscribe, store.read)
  const projects = useData((state) => state.projects)
  useEffect(() => {
    void store.load().catch(() => undefined)
  }, [store])
  return { store, view, projects, today: dateKey(new Date(view.now)) }
}
const transfer = 'application/x-lingyuan-planner-task'
export function drag(task: Task) {
  return {
    draggable: true,
    onDragStart(event: DragEvent<HTMLElement>) {
      event.dataTransfer.setData(transfer, task.id)
      event.dataTransfer.effectAllowed = 'move'
    },
  }
}
export function drop(tasks: Task[], move: (task: Task) => void) {
  function reset(event: DragEvent<HTMLElement>) {
    delete event.currentTarget.dataset.dragging
  }
  return {
    onDragOver(event: DragEvent<HTMLElement>) {
      if (event.dataTransfer.types.includes(transfer)) {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        event.currentTarget.dataset.dragging = 'true'
      }
    },
    onDragLeave(event: DragEvent<HTMLElement>) {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
        reset(event)
    },
    onDrop(event: DragEvent<HTMLElement>) {
      reset(event)
      const id = event.dataTransfer.getData(transfer)
      const task = tasks.find((item) => item.id === id)
      if (task) {
        event.preventDefault()
        move(task)
      }
    },
  }
}
