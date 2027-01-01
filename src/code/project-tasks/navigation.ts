import { scope, threadById, ui, useData, useStoreStatus, useUI } from '../../core/app'
import { useCode } from '../../core/workspace'
import { projectReady, useProjectChat } from '../../core/project-chat'
import { isDesktop } from '../../platform'
import { displayStep } from '../../activity/labels'
import { repeatedCheck } from './recheck'
import { available, savedVersion } from './versions'
import { taskPosition, type TaskRecordProps } from './origin'
import { preview, verifySaved, type Review } from './preview'

const outside = () => Error('请在原电脑打开此对话关联的项目，再核对任务位置。')
const moved = () => Error('位置、对话或保存版已变化，请重新核对。')

/** Only called by a trusted location click. This session never selects a
 * directory, resolves a bookmark, creates a grant or runs a test. */
export function reviewSession(source: TaskRecordProps, index: number) {
  const { thread, entry, step } = source
  const { result, reference, taskFiles } = step
  const owner = scope()
  const incarnation = useStoreStatus.getState()
  const start = ui()
  const binding = useCode.getState()
  const work = binding.workspace
  const project = work?.project
  const issue = taskPosition(source, index)
  if (
    !isDesktop ||
    !work?.desktop ||
    !project ||
    project.kind !== 'desktop' ||
    binding.owner !== owner ||
    thread.workspace?.id !== project.id ||
    !issue
  )
    throw outside()
  const { lease } = project
  let stopped = false
  const live = () => {
    const screen = ui()
    const t = threadById(thread.id)
    const answer = t?.entries.find((s) => s.id === entry.id)
    return (
      !stopped &&
      !document.hidden &&
      useStoreStatus.getState() === incarnation &&
      incarnation.ready &&
      scope() === owner &&
      screen.page === start.page &&
      screen.thread === start.thread &&
      !screen.activeDialog &&
      (screen.page === 'thread'
        ? screen.thread === thread.id
        : screen.page === 'code' &&
          projectReady(project) &&
          useProjectChat.getState().session?.active === thread.id) &&
      useCode.getState().workspace === work &&
      useCode.getState().owner === owner &&
      work.project?.lease === lease &&
      work.project?.id === project.id &&
      !work.getState().opening &&
      t?.workspace?.id === project.id &&
      !!answer &&
      step.result === result &&
      step.reference === reference &&
      step.taskFiles === taskFiles &&
      !!answer.steps?.includes(step) &&
      taskPosition({ thread: t, entry: answer, step }, index)?.path === issue.path
    )
  }
  if (!live()) throw outside()
  const check = (expected?: string) => {
    if (!live()) throw outside()
    const refused = available(work, issue.path, expected)
    if (refused) throw Error(refused)
  }

  const read = async () => {
    check()
    const observed = await savedVersion(step, project.id, entry.id, index).catch(() => {
      throw moved()
    })
    check()
    await work.checkFolder().catch(() => {
      throw outside()
    })
    check()
    const file = await work.read(issue.path, lease).catch(() => {
      throw Error('不能读取当前文本。请核对目录、文件类型与访问权限。')
    })
    check(file.version)
    return preview(file, issue, step, observed)
  }

  const open = async (value: Review) => {
    const { spot } = value
    check(spot.version)
    if (spot.path !== issue.path || spot.line !== issue.line || spot.column !== issue.column) throw moved()
    const [{ jump }, { remember }] = await Promise.all([
      import('../lookup/jump'),
      import('../reply-links/Return'),
    ])
    check(spot.version)
    let opened = false
    try {
      await jump(thread, entry.id, spot, {
        workspace: work,
        current: () => live() && !available(work, issue.path, spot.version),
        verify: (file) => verifySaved(file, spot, step),
        opened: () => {
          opened = true
          remember({
            owner,
            project: project.id,
            lease,
            path: issue.path,
            thread: thread.id,
            entry: entry.id,
            task: { id: step.id, reference: step.reference, index, line: issue.line, column: issue.column },
          })
        },
      })
    } catch {
      throw moved()
    }
    if (!opened) throw moved()
  }

  // A leave-and-return while an async read is pending also revokes it.
  const watch = (dismiss: () => void) => {
    const leave = () => {
      if (stopped) return
      stopped = true
      dismiss()
    }
    const verify = () => {
      if (!live() || work.getState().writing || work.getState().running) leave()
    }
    const off = [
      useUI.subscribe(verify),
      useData.subscribe(verify),
      useCode.subscribe(verify),
      useStoreStatus.subscribe(verify),
      work.subscribe(verify),
    ]

    if (start.page === 'code') off.push(useProjectChat.subscribe(verify))
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    document.addEventListener('visibilitychange', verify)
    return () => {
      stopped = true
      for (const remove of off) remove()
      document.removeEventListener('visibilitychange', verify)
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }
  // Reuse the action trace's strict retest verdict. Equal task names alone
  // never establish that the same check was run again.
  const failed = step.status === 'error'
  const retry =
    failed && entry.steps ? repeatedCheck(entry.steps.filter((s) => displayStep(s, false))) : undefined
  return {
    read,
    open,
    watch,
    live,
    issue,
    project: project.name,
    legacy: step.taskFiles === undefined,
    task: step.summary,
    failed,
    retry,
  }
}
export type Session = ReturnType<typeof reviewSession>
