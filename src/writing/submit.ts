import { id, scope, threadById, ui } from '../core/app'
import { submit } from '../core/runner'
import type { Binding } from '../core/types'
import { selectConversation } from '../core/conversation-model'
import { usePlanJobs } from '../plans/actions'
import type { Paper, Work } from '../studio/model'
import type { Draft } from '../studio/session'
import { actions, guidance, selectionLimit, type Direction } from './contracts'
import { targetFor } from './changes'
import { changeTarget, useWriter } from './state'

export type Slice = { start: number; end: number; quote: string; revision: number }
export function activeDocument(thread: string, work: string, owner: string) {
  const view = useWriter.getState().target
  return (
    scope() === owner &&
    ui().page === 'thread' &&
    ui().thread === thread &&
    view?.thread === thread &&
    view.document === work &&
    !!threadById(thread)
  )
}
export async function askForEdit(
  tid: string,
  draft: Draft,
  selection: Slice,
  kind: Direction,
  goal: string,
  binding: Binding,
) {
  const first = draft.read().work
  const check = () => {
    if (!activeDocument(tid, first.id, draft.scope)) throw Error('文稿或对话已切换。')
    const work = draft.read().work
    if (
      work.kind !== 'document' ||
      work.content.kind !== 'document' ||
      work.revision !== selection.revision ||
      work.content.text.slice(selection.start, selection.end) !== selection.quote
    )
      throw Error('文稿已变化，请重新选取文字。')
    if (selection.quote.length > selectionLimit || !selection.quote.trim())
      throw Error('请选择 1 到 ' + selectionLimit + ' 个字符。')
    const current = threadById(tid)!
    if (usePlanJobs.getState().active[tid]) throw Error('任务计划正在执行。请暂停计划后再修改文稿。')
    const selected = selectConversation(current, current.project, undefined, true)
    if (
      !selected ||
      binding.id !== selected.id ||
      JSON.stringify(binding.route) !== JSON.stringify(selected.route)
    )
      throw Error('对话方案已变更，请重新核对。')
    return work as Work<Paper>
  }
  check()
  await draft.flush()
  const work = check()
  const instruction = [actions[kind] + '选段', guidance[kind], goal.trim()].filter(Boolean).join('\n')
  const request = id()
  const writing = targetFor(work, selection.start, selection.quote, kind)
  const file = {
    id: id(),
    kind: 'file' as const,
    name: '本次文稿选段',
    text: selection.quote,
    size: new Blob([selection.quote]).size,
    reuse: false,
  }
  await submit({
    refId: request,
    thread: tid,
    binding,
    files: [file],
    text: instruction,
    mode: 'chat',
    web: 'off',
    quiet: true,
    carryFiles: false,
    writing,
  })
  if (!activeDocument(tid, first.id, draft.scope)) return
  const entry = threadById(tid)?.entries.find((e) => e.writingResult?.request === request)
  if (entry) changeTarget({ result: entry.id, mobile: 'paper' })
}
